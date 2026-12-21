import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sessionProfileForTypeId, computeQualiCut } from "../sessionProfile.js";
import { createTriggerEngine, detectTriggerEdges } from "../aiTriggers.js";
import { processPacket } from "../telemetryService.js";
import { createInitialState } from "../raceStateStore.js";
import { createSessionPacket, createPacketHeader } from "./fixtures/packets.js";
import { F1_25_CONSTANTS } from "../udpAppendices.js";
import { suggestAiAdvice } from "../strategyAI.js";

describe("sessionProfileForTypeId", () => {
  it("maps all 18 session type ids to families", () => {
    const expected = [
      "unknown",
      "practice",
      "practice",
      "practice",
      "practice",
      "qualifying",
      "qualifying",
      "qualifying",
      "qualifying",
      "qualifying",
      "qualifying",
      "qualifying",
      "qualifying",
      "qualifying",
      "qualifying",
      "race",
      "race",
      "race",
      "time-trial",
    ];
    expected.forEach((family, id) => {
      assert.equal(sessionProfileForTypeId(id).family, family, `id ${id}`);
    });
    assert.equal(sessionProfileForTypeId(99).family, "unknown");
    assert.equal(sessionProfileForTypeId(undefined).family, "unknown");
  });

  it("capabilities: only race has pit stops/fuel strategy; TT/practice no AI", () => {
    const race = sessionProfileForTypeId(15);
    assert.equal(race.hasPitStops, true);
    assert.equal(race.hasFuelStrategy, true);
    assert.equal(race.aiMode, "race");
    const quali = sessionProfileForTypeId(5);
    assert.equal(quali.aiMode, "quali");
    assert.equal(quali.isTimedSession, true);
    assert.equal(quali.cutPosition, 15);
    assert.equal(sessionProfileForTypeId(7).cutPosition, null);
    assert.equal(sessionProfileForTypeId(18).aiMode, "none");
    assert.equal(sessionProfileForTypeId(1).aiMode, "none");
  });

  it("session packet fills profile, clock and latest pit lap", () => {
    const state = createInitialState();
    processPacket(
      state,
      createSessionPacket({
        m_sessionType: 5,
        m_sessionTimeLeft: 612,
        m_sessionDuration: 1080,
        m_pitStopWindowLatestLap: 24,
      })
    );
    assert.equal(state.sessionProfile.family, "qualifying");
    assert.equal(state.sessionTimeLeft, 612);
    assert.equal(state.sessionDuration, 1080);
    assert.equal(state.pitStopWindowLatestLap, 24);
  });
});

describe("session history packet", () => {
  const historyPacket = (carIdx, laps) => ({
    m_header: createPacketHeader({
      m_packetId: F1_25_CONSTANTS.PACKET_IDS.SESSION_HISTORY,
    }),
    m_carIdx: carIdx,
    m_numLaps: laps.length,
    m_numTyreStints: 1,
    m_bestLapTimeLapNum: 1,
    m_bestSector1LapNum: 1,
    m_bestSector2LapNum: 1,
    m_bestSector3LapNum: 1,
    m_lapHistoryData: laps,
    m_tyreStintsHistoryData: [],
  });
  const lap = (ms, s1, s2, s3, flags = 0x0f) => ({
    m_lapTimeInMS: ms,
    m_sector1TimeMSPart: s1 % 60000,
    m_sector1TimeMinutesPart: Math.floor(s1 / 60000),
    m_sector2TimeMSPart: s2 % 60000,
    m_sector2TimeMinutesPart: Math.floor(s2 / 60000),
    m_sector3TimeMSPart: s3 % 60000,
    m_sector3TimeMinutesPart: Math.floor(s3 / 60000),
    m_lapValidBitFlags: flags,
  });

  it("records grid best laps and player sectors, ignoring invalid laps", () => {
    const state = createInitialState();
    processPacket(state, createSessionPacket({ m_sessionType: 5 }));
    processPacket(
      state,
      historyPacket(0, [
        lap(92000, 30000, 32000, 30000),
        lap(91000, 29500, 31500, 30000),
        lap(80000, 20000, 20000, 20000, 0x00), // invalid: must not count
      ])
    );
    processPacket(state, historyPacket(1, [lap(90500, 29000, 31500, 30000)]));
    assert.equal(state.gridBestLapTimes[0], 91);
    assert.equal(state.gridBestLapTimes[1], 90.5);
    assert.deepEqual(state.bestSectorTimes, [29.5, 31.5, 30]);
    assert.deepEqual(state.lastSectorTimes, [29.5, 31.5, 30]);
  });

  it("computeQualiCut needs enough times and reports margin honestly", () => {
    const state = createInitialState();
    processPacket(state, createSessionPacket({ m_sessionType: 5 }));
    state.bestLapTime = 91;
    state.gridBestLapTimes = Array.from({ length: 14 }, (_, i) => 90 + i * 0.1);
    assert.equal(computeQualiCut(state), null); // cut P15 not filled yet
    state.gridBestLapTimes.push(92);
    const cut = computeQualiCut(state);
    assert.equal(cut.cutPosition, 15);
    assert.equal(cut.cutTime, 92);
    assert.equal(cut.insideCut, true);
    assert.equal(cut.marginSeconds, 1);
  });
});

describe("AI trigger engine", () => {
  const raceState = (overrides = {}) => ({
    ...createInitialState(),
    sessionUID: "uid-1",
    trackName: "Silverstone",
    sessionType: "Race",
    sessionProfile: sessionProfileForTypeId(15),
    currentLap: 1,
    racePhase: "racing",
    totalLaps: 30,
    ...overrides,
  });

  it("fires session start once when telemetry is stable", () => {
    const engine = createTriggerEngine();
    const t0 = 1_000_000;
    assert.equal(
      engine.observe(raceState({ trackName: "", currentLap: 0 }), {
        now: t0,
        lastTelemetryAt: t0,
      }),
      null
    );
    const fired = engine.observe(raceState(), {
      now: t0 + 1000,
      lastTelemetryAt: t0 + 1000,
    });
    assert.equal(fired.key, "sessionStart");
    assert.equal(
      engine.observe(raceState(), {
        now: t0 + 120_000,
        lastTelemetryAt: t0 + 120_000,
      }),
      null
    );
  });

  it("edge-triggers safety car, respects cooldown and budget", () => {
    const engine = createTriggerEngine({ minIntervalMs: 0 });
    const t0 = 2_000_000;
    engine.observe(raceState(), { now: t0, lastTelemetryAt: t0 });
    const sc = raceState({ safetyCarStatus: "Full Safety Car", currentLap: 5 });
    assert.equal(
      engine.observe(sc, { now: t0 + 1000, lastTelemetryAt: t0 + 1000 })?.key,
      "safetyCar"
    );
    // still under SC: no repeat (edge, not level)
    assert.equal(
      engine.observe(sc, { now: t0 + 2000, lastTelemetryAt: t0 + 2000 }),
      null
    );
    // SC ends and returns inside cooldown: suppressed
    engine.observe(raceState({ currentLap: 6 }), {
      now: t0 + 3000,
      lastTelemetryAt: t0 + 3000,
    });
    assert.equal(
      engine.observe(sc, { now: t0 + 4000, lastTelemetryAt: t0 + 4000 }),
      null
    );
  });

  it("never fires on stale data, manual busy, or in TT/practice", () => {
    const engine = createTriggerEngine({ minIntervalMs: 0 });
    const t0 = 3_000_000;
    assert.equal(
      engine.observe(raceState(), { now: t0, lastTelemetryAt: t0 - 10_000 }),
      null
    );
    assert.equal(
      engine.observe(raceState(), {
        now: t0 + 1000,
        lastTelemetryAt: t0 + 1000,
        manualBusy: true,
      }),
      null
    );
    const tt = raceState({
      sessionUID: "uid-tt",
      sessionProfile: sessionProfileForTypeId(18),
    });
    assert.equal(
      engine.observe(tt, { now: t0 + 2000, lastTelemetryAt: t0 + 2000 }),
      null
    );
  });

  it("disabled triggers do not fire; budget caps calls per session", () => {
    const engine = createTriggerEngine({
      minIntervalMs: 0,
      maxCallsPerSession: 1,
      settings: { sessionStart: false },
    });
    const t0 = 4_000_000;
    assert.equal(
      engine.observe(raceState(), { now: t0, lastTelemetryAt: t0 }),
      null
    );
    const sc = raceState({
      safetyCarStatus: "Virtual Safety Car",
      currentLap: 4,
    });
    assert.equal(
      engine.observe(sc, { now: t0 + 1000, lastTelemetryAt: t0 + 1000 })?.key,
      "safetyCar"
    );
    const penalty = raceState({
      safetyCarStatus: "Virtual Safety Car",
      currentLap: 5,
      totalPenaltySeconds: 5,
    });
    assert.equal(
      engine.observe(penalty, { now: t0 + 2000, lastTelemetryAt: t0 + 2000 }),
      null // budget exhausted
    );
  });

  it("detectTriggerEdges covers pit window, cliff, final laps, quali clock", () => {
    const base = {
      sessionUID: "u",
      family: "race",
      aiMode: "race",
      trackName: "X",
      currentLap: 10,
      totalLaps: 30,
      sessionTimeLeft: 0,
      safetyCar: false,
      pitStatus: "none",
      pitWindowIdealLap: 12,
      worstWear: 50,
      gapAhead: 5,
      penaltyCount: 0,
      totalPenaltySeconds: 0,
      damageCount: 0,
      rainSoon: false,
      insideCut: null,
      sessionStatus: "active",
    };
    const keys = (prev, next) =>
      detectTriggerEdges(prev, next).map((e) => e.key);
    assert.ok(keys(base, { ...base, currentLap: 12 }).includes("pitWindow"));
    assert.ok(keys(base, { ...base, worstWear: 65 }).includes("tyreCliff"));
    assert.ok(
      keys({ ...base, currentLap: 24 }, { ...base, currentLap: 25 }).includes(
        "finalLaps"
      )
    );
    assert.ok(
      keys(
        { ...base, family: "qualifying", sessionTimeLeft: 400 },
        { ...base, family: "qualifying", sessionTimeLeft: 299 }
      ).includes("qualiClock")
    );
    assert.ok(
      keys(
        { ...base, family: "qualifying", insideCut: true },
        { ...base, family: "qualifying", insideCut: false }
      ).includes("qualiCut")
    );
  });
});

describe("one-shot qualifying (Sam's rig finding, 2026-12-21)", () => {
  it("ids 9 and 14 are one-shot: qualifying family, aiMode none", () => {
    for (const id of [9, 14]) {
      const profile = sessionProfileForTypeId(id);
      assert.equal(profile.family, "qualifying", `id ${id}`);
      assert.equal(profile.isOneShot, true, `id ${id}`);
      assert.equal(profile.aiMode, "none", `id ${id}`);
      assert.equal(profile.isTimedSession, false, `id ${id}`);
      assert.equal(profile.cutPosition, null, `id ${id}`);
    }
    // Normal quali formats unchanged.
    for (const id of [5, 6, 7, 8, 10, 11, 12, 13]) {
      const profile = sessionProfileForTypeId(id);
      assert.equal(profile.isOneShot, false, `id ${id}`);
      assert.equal(profile.aiMode, "quali", `id ${id}`);
    }
  });

  it("one-shot session packet: no qualiRun, no triggers, advice 409", async () => {
    const state = createInitialState();
    processPacket(
      state,
      createSessionPacket({ m_sessionType: 9, m_sessionTimeLeft: 300 })
    );
    state.trackName = "Silverstone";
    state.currentLap = 1;
    assert.equal(state.sessionProfile.isOneShot, true);
    assert.equal(state.qualiRun, null);

    const engine = createTriggerEngine({ minIntervalMs: 0 });
    const t0 = 4_000_000;
    assert.equal(
      engine.observe(state, { now: t0, lastTelemetryAt: t0 }),
      null
    );
    assert.equal(
      engine.observe(
        { ...state, sessionTimeLeft: 60 },
        { now: t0 + 1000, lastTelemetryAt: t0 + 1000 }
      ),
      null
    );

    await assert.rejects(
      () => suggestAiAdvice(state, { env: {} }),
      (error) => error.status === 409
    );
  });
});
