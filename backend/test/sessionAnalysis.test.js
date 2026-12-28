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

test("axle wear, threshold countdown, pace and fuel are computed from samples", () => {
  const state = createInitialState();
  state.totalLaps = 20;
  const samples = [1, 2, 3, 4, 5].map((lap) => sample(lap));
  const a = computeSessionAnalysis(state, samples);
  assert.equal(a.available, true);
  const lr = a.currentStint.corners.find((c) => c.key === "LR");
  assert.equal(lr.wearRatePerLap, 3);
  // mean rate 2.25, LR 3 -> +33%
  assert.equal(lr.deviationFromMeanPercent, 33);
  // LR 3%/lap from 15% reaches the 70% threshold in ~18.3 laps.
  assert.equal(lr.lapsToWearThreshold, 18.3);
  // Rear axle (2.5) vs front axle (2) is only 1.25x: no axle callout,
  // but LR vs its mate RR (3 vs 2) is a true single-corner outlier.
  assert.ok(
    a.conclusions.some(
      (c) => c.kind === "tyre-wear-corner-outlier" && c.corner === "LR"
    )
  );
  assert.ok(!a.conclusions.some((c) => c.kind === "tyre-wear-axle"));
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

test("temp window follows compound family, Inter window labelled assumed", () => {
  const state = createInitialState();
  const inter = computeSessionAnalysis(
    state,
    [1, 2, 3].map((lap) => sample(lap, { compound: "Inter" }))
  );
  assert.equal(inter.currentStint.tempWindowC.family, "inter");
  assert.equal(inter.currentStint.tempWindowC.assumed, true);
  const slick = computeSessionAnalysis(state, [sample(1), sample(2), sample(3)]);
  assert.deepEqual(
    [slick.currentStint.tempWindowC.min, slick.currentStint.tempWindowC.max],
    [85, 100]
  );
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

test("threshold countdown is zero once past the wear threshold", () => {
  const state = createInitialState();
  const samples = [1, 2, 3].map((lap) =>
    sample(lap, { wear: { LF: 80, RF: 80, LR: 80 + lap, RR: 80 } })
  );
  const a = computeSessionAnalysis(state, samples);
  const lr = a.currentStint.corners.find((c) => c.key === "LR");
  assert.equal(lr.lapsToWearThreshold, 0);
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

test("Sam's Inter stint 2026-12-28: axle story, no slick-window warning, pace outliers out", () => {
  // Rig screenshots: Inter, laps 1-9, fronts 17/15% at 1.70/1.55%/lap
  // avg 67/59C, rears 46/44% at 4.80/4.57%/lap avg 98/91C, best
  // 1:28.541, slow opening laps (1:32.998) skewing degradation.
  const state = createInitialState();
  state.bestSectorTimes = [29.0, 30.0, 29.541];
  state.lastSectorTimes = [29.0, 30.712, 30.028];
  const lapTimes = [91.5, 92.998, 89.9, 90.3, 89.2, 88.9, 89.8, 88.541, 89.1];
  const samples = lapTimes.map((t, i) => {
    const lap = i + 1;
    return sample(lap, {
      compound: "Inter",
      lapTimeSeconds: t,
      wear: {
        LF: 17 - (9 - lap) * 1.7,
        RF: 15 - (9 - lap) * 1.55,
        LR: 46 - (9 - lap) * 4.8,
        RR: 44 - (9 - lap) * 4.57,
      },
      surfaceTempC: { LF: 67, RF: 59, LR: 98, RR: 91 },
      ersDeployedThisLapJ: 1_923_121,
      ersHarvestedThisLapJ: 2_100_000,
    });
  });
  const a = computeSessionAnalysis(state, samples);
  const axle = a.conclusions.find((c) => c.kind === "tyre-wear-axle");
  assert.ok(axle, "axle conclusion present");
  assert.match(axle.text, /Rear tyres wear 2\.8/);
  assert.ok(!a.conclusions.some((c) => c.kind === "tyre-wear-corner-outlier"));
  assert.ok(!a.conclusions.some((c) => /average corner/.test(c.text)));
  // Fronts at 59-67C are normal on Inters: no temp warning.
  assert.ok(!a.conclusions.some((c) => c.kind === "tyre-temp-window"));
  assert.match(a.verdict, /Rear tyres are the limit/);
  // Opening slow laps excluded from degradation/consistency.
  assert.ok(a.currentStint.pace.lapsExcluded >= 2);
  assert.ok(Math.abs(a.currentStint.pace.degradationSecondsPerLap) < 0.372);
  // ERS balance in facts, theoretical best from best sectors.
  assert.equal(a.currentStint.ers.netPerLapJ, 176879);
  assert.equal(a.theoreticalBestSeconds, 88.541);
  assert.equal(a.sectorLossSeconds[0], 0);
  // Rear threshold countdown: (70-46)/4.8 = 5 laps.
  const lr = a.currentStint.corners.find((c) => c.key === "LR");
  assert.equal(lr.lapsToWearThreshold, 5);
  assert.match(a.setup.balanceProxy.text, /rear axle is doing the work/);
});

test("grid rows carry gap to leader", () => {
  const state = createInitialState();
  state.fieldCars = [
    { carIndex: 1, position: 1, name: "Leclerc", visualCompound: "Inter", tyreAgeLaps: 1, isPlayer: false },
    { carIndex: 0, position: 6, name: "Sam", visualCompound: "Inter", tyreAgeLaps: 9, isPlayer: true },
  ];
  state.gridBestLapTimes = [88.541, 87.344];
  const a = computeSessionAnalysis(state, [sample(1), sample(2)]);
  assert.equal(a.grid[0].gapToLeaderSeconds, 0);
  assert.equal(a.grid[1].gapToLeaderSeconds, 1.197);
});

test("analysis payload always emits the fields the sheet reads (empty and single lap)", () => {
  const state = createInitialState();
  const empty = computeSessionAnalysis(state, []);
  for (const key of [
    "available", "sampleCount", "stints", "currentStint", "conclusions",
    "verdict", "sectorLossSeconds", "bestSectorTimes",
    "theoreticalBestSeconds", "grid", "setup",
  ]) assert.ok(key in empty, key);
  assert.ok("known" in empty.setup && "balanceProxy" in empty.setup && "note" in empty.setup);

  const single = computeSessionAnalysis(state, [sample(1)]);
  const stint = single.currentStint;
  assert.ok(stint.tempWindowC.min < stint.tempWindowC.max);
  for (const corner of stint.corners) {
    assert.ok(corner.tempWindowC.min < corner.tempWindowC.max);
    assert.ok("lapsToWearThreshold" in corner);
    assert.ok("wearThresholdPercent" in corner);
  }
  for (const key of ["pace", "fuel", "ers", "axleWear", "lapsData"]) {
    assert.ok(key in stint, key);
  }
  assert.ok("avgHarvestedPerLapJ" in stint.ers && "netPerLapJ" in stint.ers);
  assert.ok("lapsUsed" in stint.pace && "lapsExcluded" in stint.pace);
});
