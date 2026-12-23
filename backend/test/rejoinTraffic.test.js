// Rejoin-traffic projection scenarios. Deterministic maths, so every
// expectation is exact: driver gap-to-leader + assumed 22s pit loss is
// the rejoin slot, cars inside that gap come out ahead.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeRejoinProjection,
  formatRejoinSummary,
} from "../rejoinTraffic.js";
import { createInitialState } from "../raceStateStore.js";
import { processPacket } from "../telemetryService.js";
import { buildGroqRequest } from "../strategyAI.js";
import {
  createSessionPacket,
  createLapDataPacket,
  createCarStatusPacket,
} from "./fixtures/packets.js";

let nextIndex = 0;
function car(position, gapToLeaderSeconds, overrides = {}) {
  return {
    carIndex: nextIndex++,
    isPlayer: false,
    position,
    gapToLeaderSeconds,
    currentLap: 14,
    pitStatusCode: 0,
    numPitStops: 1,
    resultStatus: 2,
    lastLapTime: 90,
    visualCompound: "Hard",
    actualCompound: "Hard",
    tyreAgeLaps: 12,
    ...overrides,
  };
}

function raceState(fieldCars, overrides = {}) {
  nextIndex = 0;
  return {
    ...createInitialState(),
    sessionType: "Race",
    sessionProfile: { family: "race", aiMode: "race" },
    trackName: "Silverstone",
    currentLap: 14,
    totalLaps: 52,
    playerPosition: fieldCars.find((c) => c.isPlayer)?.position ?? 0,
    lapTimeHistory: [90, 90.1, 89.9],
    lastLapTime: 90,
    bestLapTime: 89.5,
    visualTyreCompound: "Medium",
    tireAgeLaps: 14,
    fieldCars,
    ...overrides,
  };
}

describe("computeRejoinProjection", () => {
  it("clean air: boxing now rejoins with nobody close ahead", () => {
    // Driver P3 at +10s; +22s pit loss = +32s slot. Next car +20s
    // (12s ahead of the slot), car behind at +38s.
    const state = raceState([
      car(1, 0),
      car(2, 5),
      car(3, 10, { isPlayer: true, numPitStops: 0 }),
      car(4, 20),
      car(5, 38, { visualCompound: "Medium", tyreAgeLaps: 3 }),
    ]);
    const projection = computeRejoinProjection(state);
    const now = projection.scenarios[0];
    assert.equal(now.rejoinPosition, 4);
    assert.equal(now.traffic, "clean-air");
    assert.equal(now.ahead.position, 4);
    assert.equal(now.ahead.gapSeconds, 12);
    assert.equal(now.behind.position, 5);
    assert.equal(now.behind.gapSeconds, 6);
    assert.equal(projection.assumedPitLossSeconds, 22);
  });

  it("train: boxing now lands behind a chain of cars on old hards", () => {
    // Driver P2 at +4s; slot +26s. Cars at +24.6/+23.4/+22.2 chain with
    // 1.2s gaps: rejoin 1.4s behind the last of a 3-car train.
    const state = raceState([
      car(1, 0),
      car(2, 4, { isPlayer: true, numPitStops: 0 }),
      car(3, 22.2, { tyreAgeLaps: 20 }),
      car(4, 23.4, { tyreAgeLaps: 19 }),
      car(5, 24.6, { tyreAgeLaps: 18 }),
      car(6, 40),
    ]);
    const now = computeRejoinProjection(state).scenarios[0];
    assert.equal(now.rejoinPosition, 5);
    assert.equal(now.traffic, "train");
    assert.equal(now.trainSize, 3);
    assert.equal(now.ahead.position, 5);
    assert.equal(now.ahead.compound, "Hard");
    assert.equal(now.ahead.tyreAgeLaps, 18);
  });

  it("waiting laps changes the slot when pace differs", () => {
    // Train cars are 1.5s/lap slower than the driver: in 3 laps they have
    // drifted 4.5s back, past the slot, so waiting rejoins ahead of them.
    const slow = { lastLapTime: 91.5, tyreAgeLaps: 20 };
    const state = raceState([
      car(1, 0),
      car(2, 4, { isPlayer: true, numPitStops: 0 }),
      car(3, 22.2, slow),
      car(4, 23.4, slow),
      car(5, 24.6, slow),
      car(6, 40),
    ]);
    const projection = computeRejoinProjection(state);
    assert.equal(projection.scenarios[0].traffic, "train");
    const inThree = projection.scenarios[3];
    assert.equal(inThree.lapsFromNow, 3);
    assert.equal(inThree.rejoinPosition, 2);
    assert.equal(inThree.traffic, "clean-air");
    assert.equal(projection.paceAssumed, false);
  });

  it("undercut window: close behind a car that still has to stop", () => {
    const state = raceState([
      car(1, 0),
      car(2, 8, { numPitStops: 0 }),
      car(3, 9.5, { isPlayer: true, numPitStops: 0 }),
      car(4, 30),
    ]);
    const projection = computeRejoinProjection(state);
    assert.equal(projection.undercutOpportunity, true);
    assert.equal(projection.gapAheadSeconds, 1.5);
    // Same gap, but the car ahead already stopped: no undercut.
    const stopped = raceState([
      car(1, 0),
      car(2, 8, { numPitStops: 1 }),
      car(3, 9.5, { isPlayer: true, numPitStops: 0 }),
      car(4, 30),
    ]);
    assert.equal(computeRejoinProjection(stopped).undercutOpportunity, false);
  });

  it("flags cars ahead of the slot that still owe a stop", () => {
    const state = raceState([
      car(1, 0, { numPitStops: 0 }),
      car(2, 6, { isPlayer: true, numPitStops: 0 }),
      car(3, 15, { numPitStops: 0 }),
      car(4, 20, { numPitStops: 1 }),
      car(5, 45),
    ]);
    const now = computeRejoinProjection(state).scenarios[0];
    assert.equal(now.rejoinPosition, 4);
    assert.equal(now.carsAheadYetToStop, 2);
    assert.equal(now.ahead.yetToStop, false);
  });

  it("retired cars are not traffic and missing field means no projection", () => {
    const state = raceState([
      car(1, 0),
      car(2, 10, { isPlayer: true, numPitStops: 0 }),
      car(3, 31, { resultStatus: 7 }),
      car(4, 40),
    ]);
    const now = computeRejoinProjection(state).scenarios[0];
    assert.equal(now.rejoinPosition, 2);
    assert.equal(now.behind.position, 4);
    assert.equal(computeRejoinProjection(raceState([])), null);
    assert.equal(
      computeRejoinProjection({ ...state, fieldCars: undefined }),
      null
    );
  });

  it("summary names train, undercut and the pit-loss assumption", () => {
    const state = raceState(
      [
        car(1, 0),
        car(2, 8, { numPitStops: 0 }),
        car(3, 9.5, { isPlayer: true, numPitStops: 0 }),
        car(4, 30.2, { tyreAgeLaps: 20 }),
        car(5, 31.4, { tyreAgeLaps: 19 }),
        car(6, 50),
      ],
      { gamePitStopRejoinPosition: 6 }
    );
    const summary = formatRejoinSummary(computeRejoinProjection(state));
    assert.match(summary, /Box now: rejoin P5 in a train of 2 cars/);
    assert.match(summary, /Undercut window/);
    assert.match(summary, /Game's own predicted rejoin position: P6/);
    assert.match(summary, /assumes ~22s pit loss \(assumption/);
    assert.equal(formatRejoinSummary(null), null);
  });
});

describe("rejoin projection ingestion + prompt", () => {
  it("LapData + CarStatus build the field and the projection", () => {
    const state = createInitialState();
    processPacket(state, createSessionPacket({ m_pitStopRejoinPosition: 4 }));
    assert.equal(state.gamePitStopRejoinPosition, 4);

    const lapCar = (position, gapLeaderMs, overrides = {}) => ({
      m_carPosition: position,
      m_deltaToRaceLeaderMSPart: gapLeaderMs,
      m_deltaToRaceLeaderMinutesPart: 0,
      m_currentLapNum: 14,
      m_numPitStops: 1,
      m_lastLapTimeInMS: 90000,
      ...overrides,
    });
    processPacket(
      state,
      createLapDataPacket({
        carOverrides: {
          0: lapCar(3, 10000, { m_numPitStops: 0 }),
          1: lapCar(1, 0),
          2: lapCar(2, 5000),
          3: lapCar(4, 20000),
          4: lapCar(5, 38000),
        },
      })
    );
    assert.equal(state.fieldCars.length, 5);
    assert.equal(state.fieldCars[2].isPlayer, true);
    assert.ok(state.rejoinProjection);
    assert.equal(state.rejoinProjection.scenarios[0].rejoinPosition, 4);
    assert.equal(state.rejoinProjection.scenarios[0].traffic, "clean-air");

    processPacket(
      state,
      createCarStatusPacket({
        carOverrides: {
          3: { m_visualTyreCompound: 18, m_tyresAgeLaps: 16 },
        },
      })
    );
    const ahead = state.rejoinProjection.scenarios[0].ahead;
    assert.equal(ahead.position, 4);
    assert.equal(ahead.tyreAgeLaps, 16);
  });

  it("race prompt carries the rejoin summary for the AI to weigh", () => {
    const state = raceState([
      car(1, 0),
      car(2, 4, { isPlayer: true, numPitStops: 0 }),
      car(3, 22.2, { tyreAgeLaps: 20 }),
      car(4, 23.4, { tyreAgeLaps: 19 }),
      car(5, 24.6, { tyreAgeLaps: 18 }),
      car(6, 40),
    ]);
    const request = buildGroqRequest(state);
    const prompt = request.messages[1].content;
    assert.match(prompt, /Rejoin traffic if you stop/);
    assert.match(prompt, /Box now: rejoin P5 in a train of 3 cars/);
    assert.match(request.messages[0].content, /Weigh rejoin traffic/);
  });
});

describe("repair stop rejoin (rig 2026-12-23)", () => {
  // Same undercut geometry as the window test above (1.5s behind a car
  // that still has to stop), but with front-wing damage the stop also
  // replaces the wing: longer pit loss, deeper rejoin, no undercut.
  const field = () => [
    car(1, 0),
    car(2, 8, { numPitStops: 0 }),
    car(3, 9.5, { isPlayer: true, numPitStops: 0 }),
    car(4, 30),
    car(5, 36),
  ];

  it("wing damage: rejoin uses repair pit loss, undercut closed", () => {
    const state = raceState(field(), {
      carDamage: ["Front Left Wing: 60", "Front Right Wing: 45"],
    });
    const projection = computeRejoinProjection(state);
    assert.equal(projection.repairStop.needed, true);
    assert.equal(projection.assumedPitLossSeconds, 30);
    assert.equal(projection.basePitLossSeconds, 22);
    assert.equal(projection.undercutOpportunity, false);
    // Slot = 9.5 + 30 = 39.5s: behind the 36s car too (plain 22s
    // would rejoin P4 ahead of it), so P5.
    assert.equal(projection.scenarios[0].rejoinPosition, 5);
    const summary = formatRejoinSummary(projection);
    assert.match(summary, /Repair stop: front-wing change adds ~8s/);
    assert.match(summary, /no undercut on this stop/);
    assert.doesNotMatch(summary, /Undercut window/);
    assert.match(summary, /assumes ~30s pit loss/);
  });

  it("counterexample: same field without damage keeps the undercut", () => {
    const projection = computeRejoinProjection(raceState(field()));
    assert.equal(projection.repairStop.needed, false);
    assert.equal(projection.assumedPitLossSeconds, 22);
    assert.equal(projection.undercutOpportunity, true);
    assert.equal(projection.scenarios[0].rejoinPosition, 4);
  });

  it("light damage below threshold: standard pit loss, undercut open", () => {
    const state = raceState(field(), {
      carDamage: ["Front Left Wing: 5"],
    });
    const projection = computeRejoinProjection(state);
    assert.equal(projection.repairStop.needed, false);
    assert.equal(projection.assumedPitLossSeconds, 22);
    assert.equal(projection.undercutOpportunity, true);
  });
});
