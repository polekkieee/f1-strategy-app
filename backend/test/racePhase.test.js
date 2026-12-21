import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  processPacket,
  recordPacketDiagnostics,
  getTelemetryDiagnostics,
  resetTelemetryDiagnostics,
} from "../telemetryService.js";
import { createInitialState } from "../raceStateStore.js";
import { createTriggerEngine } from "../aiTriggers.js";
import {
  createSessionPacket,
  createLapDataPacket,
  createEventPacket,
} from "./fixtures/packets.js";

function raceState() {
  const state = createInitialState();
  processPacket(state, createSessionPacket({ m_sessionType: 15 }));
  return state;
}

function lapPacket(overrides) {
  return createLapDataPacket({
    carOverrides: { 0: { m_carPosition: 7, m_gridPosition: 7, ...overrides } },
  });
}

describe("racePhase pre-start detection", () => {
  it("session packet alone (strategy menu) already reads as grid, lap 0", () => {
    const state = raceState();
    assert.equal(state.currentLap, 0);
    assert.equal(state.racePhase, "grid");
    assert.equal(state.trackTemperature, 32);
  });

  it("inactive result on the grid keeps grid phase even at lap 1", () => {
    const state = raceState();
    processPacket(state, lapPacket({ m_currentLapNum: 1, m_resultStatus: 1 }));
    assert.equal(state.racePhase, "grid");
    assert.equal(state.gridPosition, 7);
  });

  it("safetyCarStatus 3 is the formation lap", () => {
    const state = raceState();
    processPacket(
      state,
      createSessionPacket({ m_sessionType: 15, m_safetyCarStatus: 3 })
    );
    assert.equal(state.racePhase, "formation");
    assert.equal(state.safetyCarStatusCode, 3);
  });

  it("STLG shows lights, LGOT starts racing", () => {
    const state = raceState();
    processPacket(
      state,
      createEventPacket({
        m_eventStringCode: "STLG",
        m_eventDetails: { numLights: 4 },
      })
    );
    assert.equal(state.racePhase, "lights");
    assert.equal(state.startLights, 4);
    processPacket(
      state,
      createEventPacket({ m_eventStringCode: "LGOT", m_eventDetails: {} })
    );
    assert.equal(state.racePhase, "racing");
    assert.equal(state.lightsOut, true);
    assert.equal(state.startLights, 0);
  });

  it("joining mid-race without LGOT still reads as racing", () => {
    const state = raceState();
    processPacket(state, lapPacket({ m_currentLapNum: 12, m_resultStatus: 2 }));
    assert.equal(state.racePhase, "racing");
  });

  it("packetCount proves flow while the session clock is frozen", () => {
    const state = createInitialState();
    const frozen = createSessionPacket({ m_sessionType: 15 });
    frozen.m_header.m_sessionTime = 0;
    processPacket(state, frozen);
    const first = state.packetCount;
    processPacket(state, frozen);
    assert.equal(state.timestamp, 0);
    assert.equal(state.packetCount, first + 1);
  });

  it("non-race sessions have no race phase", () => {
    const state = createInitialState();
    processPacket(state, createSessionPacket({ m_sessionType: 5 }));
    assert.equal(state.racePhase, "none");
  });

  it("session-start trigger waits for lights out, not the grid", () => {
    const engine = createTriggerEngine();
    const grid = raceState();
    grid.sessionUID = "uid-grid";
    assert.equal(engine.observe(grid, { now: 1_000_000 }), null);
    const formation = {
      ...grid,
      racePhase: "formation",
      safetyCarStatusCode: 3,
    };
    assert.equal(engine.observe(formation, { now: 1_001_000 }), null);
    const racing = { ...grid, racePhase: "racing", currentLap: 1 };
    const trigger = engine.observe(racing, { now: 1_002_000 });
    assert.equal(trigger?.key, "sessionStart");
  });

  it("grid burst before any Session packet: unknown family still reads grid", () => {
    // Rig 2026-12-20: strategy menu sends bursts; LapData arrives while
    // the family is still unknown. That must not read as NO SESSION.
    const state = createInitialState();
    processPacket(state, lapPacket({ m_currentLapNum: 0, m_resultStatus: 1 }));
    assert.equal(state.sessionProfile.family, "unknown");
    assert.equal(state.racePhase, "grid");
    assert.equal(state.gridPosition, 7);
  });

  it("new sessionUID resets an uncompleted old session on any packet", () => {
    const state = raceState();
    processPacket(state, lapPacket({ m_currentLapNum: 12, m_resultStatus: 2 }));
    assert.equal(state.currentLap, 12);
    const next = lapPacket({ m_currentLapNum: 0, m_resultStatus: 1 });
    next.m_header.m_sessionUID = 987654321n;
    processPacket(state, next);
    assert.equal(state.currentLap, 0);
    assert.equal(state.trackName, "");
    assert.equal(state.racePhase, "grid");
  });

  it("qualifying garage never reads as a race grid", () => {
    const state = createInitialState();
    processPacket(state, createSessionPacket({ m_sessionType: 5 }));
    processPacket(state, lapPacket({ m_currentLapNum: 0, m_resultStatus: 1 }));
    assert.equal(state.racePhase, "none");
  });

  it("BUTN button events do not count as fresh session data", () => {
    // Rig 2026-12-21: pressing pause on the grid flashed LIVE on an
    // empty session. BUTN proves a button press, not data flow.
    const state = createInitialState();
    processPacket(
      state,
      createEventPacket({
        m_eventStringCode: "BUTN",
        m_eventDetails: { buttonStatus: 1 },
      })
    );
    assert.equal(state.packetCount, 0);
    assert.equal(state.sessionProfile.family, "unknown");
  });

  it("SSTA after the init burst keeps session identity", () => {
    const state = raceState();
    processPacket(state, lapPacket({ m_currentLapNum: 0, m_resultStatus: 1 }));
    const track = state.trackName;
    processPacket(
      state,
      createEventPacket({ m_eventStringCode: "SSTA", m_eventDetails: {} })
    );
    assert.equal(state.trackName, track);
    assert.equal(state.sessionProfile.family, "race");
    assert.equal(state.gridPosition, 7);
    assert.equal(state.racePhase, "grid");
  });

  it("gamePaused comes from the Session packet body", () => {
    const state = createInitialState();
    processPacket(
      state,
      createSessionPacket({ m_sessionType: 15, m_gamePaused: 1 })
    );
    assert.equal(state.gamePaused, true);
  });

  it("diagnostics count every packet type and event code", () => {
    resetTelemetryDiagnostics();
    recordPacketDiagnostics(createSessionPacket({ m_sessionType: 15 }), 1000);
    recordPacketDiagnostics(
      createEventPacket({
        m_eventStringCode: "BUTN",
        m_eventDetails: { buttonStatus: 1 },
      }),
      2000
    );
    const motion = createSessionPacket({});
    motion.m_header = { ...motion.m_header, m_packetId: 0 };
    recordPacketDiagnostics(motion, 3000);
    const d = getTelemetryDiagnostics();
    assert.equal(d.totalPackets, 3);
    assert.equal(d.packetsById.SESSION, 1);
    assert.equal(d.packetsById.EVENT, 1);
    assert.equal(d.packetsById.MOTION, 1);
    assert.equal(d.eventCodes.BUTN, 1);
    assert.equal(d.lastEventCode, "BUTN");
    assert.ok(d.lastSessionPacketAt);
    assert.equal(d.lastLapDataAt, null);
  });
});
