import { test } from "node:test";
import assert from "node:assert/strict";
import { createInitialState } from "../raceStateStore.js";
import {
  computeSessionAnalysis,
  formatLapTime,
  updateSessionAnalysis,
} from "../sessionAnalysis.js";

function sample(lap, overrides = {}) {
  return {
    lap,
    stintId: 0,
    lapTimeSeconds: 90 + lap * 0.1,
    sectorTimes: [30, 30, 30],
    compound: "Soft",
    tyreAgeLaps: lap,
    wear: { LF: lap * 2, RF: lap * 2, LR: lap * 3, RR: lap * 2 },
    surfaceTempC: { LF: 92, RF: 92, LR: 92, RR: 92 },
    fuelKg: 50 - lap * 1.8,
    fuelRemainingLaps: 20 - lap,
    ersStorageJ: 2_000_000,
    ersDeployedThisLapJ: 1_000_000,
    ...overrides,
  };
}

test("wear deviation, projection, pace and fuel are computed from samples", () => {
  const state = createInitialState();
  state.totalLaps = 20;
  const samples = [1, 2, 3, 4, 5].map((lap) => sample(lap));
  const a = computeSessionAnalysis(state, samples);
  assert.equal(a.available, true);
  const lr = a.currentStint.corners.find((c) => c.key === "LR");
  assert.equal(lr.wearRatePerLap, 3);
  // mean rate 2.25, LR 3 -> +33%
  assert.equal(lr.deviationFromMeanPercent, 33);
  assert.equal(lr.projectionAssumed, false);
  assert.ok(
    a.conclusions.some(
      (c) => c.kind === "tyre-wear-deviation" && c.corner === "LR"
    )
  );
  assert.equal(a.currentStint.pace.degradationSecondsPerLap, 0.1);
  assert.equal(a.currentStint.fuel.kgPerLap, 1.8);
});

test("missing data stays null and conclusions stay honest", () => {
  const state = createInitialState();
  const a = computeSessionAnalysis(state, []);
  assert.equal(a.available, false);
  assert.equal(a.currentStint, null);
  assert.equal(a.conclusions[0].kind, "insufficient-data");
  assert.deepEqual(a.grid, []);
  assert.equal(a.setup.available, false);
});

test("practice projection horizon is labelled as assumed", () => {
  const state = createInitialState();
  state.totalLaps = 0;
  const a = computeSessionAnalysis(state, [sample(1), sample(2), sample(3)]);
  const lf = a.currentStint.corners.find((c) => c.key === "LF");
  assert.equal(lf.projectionAssumed, true);
  assert.equal(lf.projectionHorizonLaps, 10);
});

function driveLap(state, lap, wearLR) {
  state.currentLap = lap;
  state.lastLapTime = 90;
  state.lapTimeHistory.push(90);
  state.tireWearLF = lap * 2;
  state.tireWearRF = lap * 2;
  state.tireWearLR = wearLR;
  state.tireWearRR = lap * 2;
  state.tyreSurfaceTempLF = 92;
  state.tyreSurfaceTempRF = 92;
  state.tyreSurfaceTempLR = 92;
  state.tyreSurfaceTempRR = 92;
  state.visualTyreCompound = "Soft";
  state.tireAgeLaps = lap;
  state.fuelInTankKg = 50 - lap * 1.8;
  updateSessionAnalysis(state);
}

test("collector samples completed laps and splits stints on pit visit", () => {
  const state = createInitialState();
  driveLap(state, 2, 3);
  driveLap(state, 3, 6);
  assert.equal(state.sessionAnalysis.sampleCount, 2);
  state.pitStatusCode = 2;
  updateSessionAnalysis(state);
  state.pitStatusCode = 0;
  driveLap(state, 4, 1);
  assert.equal(state.sessionAnalysis.stints.length, 2);
});

test("flashback drops samples from the rewound timeline", () => {
  const state = createInitialState();
  driveLap(state, 2, 3);
  driveLap(state, 3, 6);
  driveLap(state, 4, 9);
  assert.equal(state.sessionAnalysis.sampleCount, 3);
  state.flashbackCount = 1;
  state.currentLap = 3;
  updateSessionAnalysis(state);
  assert.ok(state.sessionAnalysis.sampleCount < 3);
  assert.ok(
    state.sessionAnalysis.currentStint.lapsData.every((l) => l.lap < 3)
  );
});

test("projection horizon is never 0 laps", () => {
  const state = createInitialState();
  state.totalLaps = 5; // already reached by the last sample
  const samples = [1, 2, 3, 4, 5].map((lap) => sample(lap));
  const a = computeSessionAnalysis(state, samples);
  for (const c of a.currentStint.corners) {
    assert.ok(c.projectionHorizonLaps > 0, c.key);
    assert.equal(c.projectionAssumed, true);
  }
});

test("conclusions are capped at three with temps summarised once", () => {
  const state = createInitialState();
  state.totalLaps = 0;
  const cold = { LF: 60, RF: 60, LR: 60, RR: 60 };
  const samples = [1, 2, 3, 4, 5].map((lap) =>
    sample(lap, { surfaceTempC: cold })
  );
  const a = computeSessionAnalysis(state, samples);
  assert.ok(a.conclusions.length <= 3);
  assert.equal(
    a.conclusions.filter((c) => c.kind === "tyre-temp-window").length,
    1
  );
  const pace = a.conclusions.find((c) => c.kind === "pace-degradation");
  assert.match(pace.text, /best 1:30\.100/);
});

test("grid best lap refreshes when SessionHistory arrives after the last lap sample", () => {
  // Sam's quali: rivals finished first, so their last runs were
  // already in the grid; he finished last and his improved best lap
  // arrived via SessionHistory after his final lap sample. The grid
  // must not keep showing his old time as final.
  const state = createInitialState();
  state.fieldCars = [
    {
      carIndex: 1,
      position: 1,
      name: "Hamilton",
      visualCompound: "Soft",
      tyreAgeLaps: 4,
      isPlayer: false,
    },
    {
      carIndex: 2,
      position: 2,
      name: "Norris",
      visualCompound: "Soft",
      tyreAgeLaps: 4,
      isPlayer: false,
    },
    {
      carIndex: 0,
      position: 3,
      name: "Sam",
      visualCompound: "Soft",
      tyreAgeLaps: 4,
      isPlayer: true,
    },
  ];
  state.gridBestLapTimes = [82.0, 79.998, 80.5];
  driveLap(state, 2, 3);
  driveLap(state, 3, 6);
  let player = state.sessionAnalysis.grid.find((car) => car.isPlayer);
  assert.equal(player.bestLapSeconds, 82);
  assert.equal(player.position, 3);

  // SessionHistory for the player lands; no new lap is driven.
  state.gridBestLapTimes[0] = 79.5;
  updateSessionAnalysis(state);
  player = state.sessionAnalysis.grid.find((car) => car.isPlayer);
  assert.equal(player.bestLapSeconds, 79.5);
  // Rivals untouched.
  const rivals = state.sessionAnalysis.grid.filter((car) => !car.isPlayer);
  assert.deepEqual(
    rivals.map((car) => car.bestLapSeconds),
    [79.998, 80.5]
  );

  // Classification catches up in LapData: player to P1.
  state.fieldCars = [
    { ...state.fieldCars[2], position: 1 },
    { ...state.fieldCars[0], position: 2 },
    { ...state.fieldCars[1], position: 3 },
  ];
  updateSessionAnalysis(state);
  assert.equal(state.sessionAnalysis.grid[0].isPlayer, true);
  assert.equal(state.sessionAnalysis.grid[0].bestLapSeconds, 79.5);

  // Unchanged grid forces no recompute: same snapshot object back.
  const before = state.sessionAnalysis;
  updateSessionAnalysis(state);
  assert.equal(state.sessionAnalysis, before);
});

test("formatLapTime is always m:ss.mmm", () => {
  assert.equal(formatLapTime(79.998), "1:19.998");
  assert.equal(formatLapTime(79.9996), "1:20.000");
  assert.equal(formatLapTime(90), "1:30.000");
  assert.equal(formatLapTime(null), "—");
  assert.equal(formatLapTime(0), "—");
});
