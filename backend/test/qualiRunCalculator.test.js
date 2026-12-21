import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeQualiRun } from "../qualiRunCalculator.js";
import { createCircuitConstantLearner } from "../circuitConstants.js";
import { sessionProfileForTypeId } from "../sessionProfile.js";

// Sam's scenario: quali, on track, "do I have time to pit for tyres/
// fuel and still start a flying lap before the flag?"
const state = (over = {}) => ({
  sessionProfile: sessionProfileForTypeId(6), // Q2, cut P10
  sessionTimeLeft: 420,
  trackName: "Silverstone",
  trackLength: 5891,
  lapDistance: 3000,
  bestLapTime: 88,
  lastLapTime: 89,
  driverStatus: 2, // in lap
  pitStatusCode: 0,
  pitLaneTimeInLaneMs: null,
  fuelRemainingLaps: 4,
  availableTires: [
    { visualCompound: "Soft", wear: 0, lapDeltaTimeMs: -600 },
    { visualCompound: "Soft", wear: 40, lapDeltaTimeMs: 200 },
  ],
  gridBestLapTimes: [],
  redFlagActive: false,
  chequeredFlag: false,
  ...over,
});

describe("quali run calculator", () => {
  it("plenty of time: green, box now, slack named", () => {
    const run = computeQualiRun(state());
    assert.equal(run.available, true);
    assert.equal(run.zone, "green");
    assert.ok(run.slackSeconds > 15);
    assert.match(run.banner, /RUN OK — \d+s slack, box now/);
    assert.equal(run.recommendation, "box-for-run");
    assert.equal(run.freshSetsLeft, 1);
    assert.equal(run.bestSetDeltaMs, -600);
    // Nothing measured yet: provenance must say so.
    assert.equal(run.weakestProvenance, "assumed");
  });

  it("tight: amber, box this lap or lose it", () => {
    const green = computeQualiRun(state());
    const tight = computeQualiRun(
      state({ sessionTimeLeft: Math.round(green.neededSeconds + 5) })
    );
    assert.equal(tight.zone, "amber");
    assert.match(tight.banner, /TIGHT — \d+s slack, box this lap/);
  });

  it("impossible: red, alternative cool lap + push computed", () => {
    const run = computeQualiRun(state({ sessionTimeLeft: 165 }));
    assert.equal(run.zone, "red");
    assert.equal(run.alternative.feasible, true);
    assert.equal(run.recommendation, "stay-out");
    assert.match(
      run.banner,
      /TOO TIGHT — miss by \d+s\. Cool lap, push next\./
    );
  });

  it("impossible and no fuel for the alternative: honest no-run", () => {
    const run = computeQualiRun(
      state({ sessionTimeLeft: 120, fuelRemainingLaps: 1 })
    );
    assert.equal(run.zone, "red");
    assert.equal(run.alternative.feasible, false);
    assert.equal(run.recommendation, "no-run");
    assert.match(run.banner, /No run left/);
  });

  it("already safe inside the cut: amber becomes save-the-set", () => {
    const gridBestLapTimes = Array.from({ length: 12 }, (_, i) => 88 + i * 0.5);
    const green = computeQualiRun(state({ gridBestLapTimes, bestLapTime: 88 }));
    const run = computeQualiRun(
      state({
        gridBestLapTimes,
        bestLapTime: 88, // cut (P10) = 92.5, margin 4.5s
        sessionTimeLeft: Math.round(green.neededSeconds + 5),
      })
    );
    assert.equal(run.safeInsideCut, true);
    assert.equal(run.recommendation, "save-set");
    assert.match(run.banner, /Safe inside cut/);
  });

  it("no fresh sets left is reported, run on current set still timed", () => {
    const run = computeQualiRun(
      state({
        availableTires: [
          { visualCompound: "Soft", wear: 60, lapDeltaTimeMs: 900 },
        ],
      })
    );
    assert.equal(run.freshSetsLeft, 0);
    assert.equal(run.available, true);
  });

  it("in the garage: latest departure instead of rest-of-in-lap", () => {
    const run = computeQualiRun(state({ driverStatus: 0, lapDistance: null }));
    assert.equal(run.available, true);
    assert.equal(run.breakdown.restInLapSeconds, 0);
    assert.ok(run.latestDepartureInSeconds > 0);
    assert.match(run.banner, /Leave within \d+s/);
  });

  it("already in the pit lane credits measured in-lane time", () => {
    const onTrack = computeQualiRun(state());
    const inLane = computeQualiRun(
      state({ pitStatusCode: 1, pitLaneTimeInLaneMs: 15000 })
    );
    assert.ok(inLane.neededSeconds < onTrack.neededSeconds);
  });

  it("stale/missing data answers honestly instead of inventing", () => {
    assert.equal(
      computeQualiRun(state({ bestLapTime: 0, lastLapTime: 0 })).available,
      false
    );
    assert.match(
      computeQualiRun(state({ lapDistance: null })).banner,
      /No track position/
    );
    assert.match(
      computeQualiRun(state({ redFlagActive: true })).banner,
      /Red flag/
    );
    assert.match(
      computeQualiRun(state({ sessionTimeLeft: 0 })).banner,
      /Flag's fallen/
    );
    assert.equal(
      computeQualiRun(state({ sessionProfile: sessionProfileForTypeId(15) }))
        .available,
      false
    );
  });

  it("measured constants raise provenance and change the sum", () => {
    const constants = {
      pitEntryDistance: { value: 5600, provenance: "measured", samples: 3 },
      pitExitDistance: { value: 300, provenance: "measured", samples: 3 },
      pitLaneInSeconds: { value: 9, provenance: "measured", samples: 3 },
      garageSeconds: { value: 6, provenance: "measured", samples: 2 },
      pitLaneOutSeconds: { value: 9, provenance: "measured", samples: 3 },
      inLapFactor: { value: 1.05, provenance: "measured", samples: 5 },
      outLapFactor: { value: 1.05, provenance: "measured", samples: 5 },
    };
    const run = computeQualiRun(state(), constants);
    assert.equal(run.weakestProvenance, "measured");
    assert.ok(run.slackSeconds > computeQualiRun(state()).slackSeconds);
  });

  it("banner stays radio-short in every zone", () => {
    for (const timeLeft of [600, 180, 165, 120]) {
      const run = computeQualiRun(state({ sessionTimeLeft: timeLeft }));
      assert.ok(
        run.banner.split(/\s+/).length <= 12,
        `${timeLeft}: ${run.banner}`
      );
    }
  });
});

describe("circuit constant learner", () => {
  const snap = (over = {}) => ({
    trackName: "Silverstone",
    pitStatusCode: 0,
    driverStatus: 4,
    lapDistance: 3000,
    pitLaneTimeInLaneMs: null,
    flashbackCount: 0,
    currentLap: 5,
    fuelInTankKg: 40,
    ...over,
  });

  it("learns pit entry/exit and pit-lane time from a real stop", () => {
    const learner = createCircuitConstantLearner();
    learner.observe(snap());
    learner.observe(snap({ pitStatusCode: 1, lapDistance: 5600 }));
    learner.observe(
      snap({ pitStatusCode: 2, lapDistance: 5750, pitLaneTimeInLaneMs: 18000 })
    );
    learner.observe(snap({ pitStatusCode: 0, lapDistance: 300 }));
    const constants = learner.constantsFor("Silverstone");
    assert.equal(constants.pitEntryDistance.value, 5600);
    assert.equal(constants.pitEntryDistance.provenance, "measured");
    assert.equal(constants.pitExitDistance.value, 300);
    assert.equal(constants.pitLaneInSeconds.value, 9);
    assert.equal(constants.pitLaneOutSeconds.value, 9);
  });

  it("a flashback-rewound stop teaches nothing", () => {
    const learner = createCircuitConstantLearner();
    learner.observe(snap());
    learner.observe(snap({ pitStatusCode: 1, lapDistance: 5600 }));
    learner.observe(
      snap({ pitStatusCode: 1, lapDistance: 5600, flashbackCount: 1 })
    );
    learner.observe(
      snap({ pitStatusCode: 0, lapDistance: 300, flashbackCount: 1 })
    );
    assert.deepEqual(learner.constantsFor("Silverstone"), {});
  });

  it("garage overhead is the fastest turnaround, fuel burn per lap", () => {
    const learner = createCircuitConstantLearner();
    learner.observe(snap({ driverStatus: 2 }), 0);
    learner.observe(snap({ driverStatus: 0 }), 1000);
    learner.observe(snap({ driverStatus: 3 }), 9000); // 8s turnaround
    learner.observe(snap({ driverStatus: 0 }), 20000);
    learner.observe(snap({ driverStatus: 3 }), 80000); // sat thinking 60s
    learner.observe(snap({ currentLap: 6, fuelInTankKg: 38.4 }));
    const constants = learner.constantsFor("Silverstone");
    assert.equal(constants.garageSeconds.value, 8);
    assert.ok(Math.abs(constants.fuelBurnKgPerLap.value - 1.6) < 1e-9);
  });

  it("unmeasured circuit returns no constants, serialize round-trips", () => {
    const learner = createCircuitConstantLearner();
    assert.deepEqual(learner.constantsFor("Monaco"), {});
    learner.observe(snap());
    learner.observe(snap({ pitStatusCode: 1, lapDistance: 5600 }));
    const restored = createCircuitConstantLearner(
      JSON.parse(JSON.stringify(learner.serialize()))
    );
    assert.equal(
      restored.constantsFor("Silverstone").pitEntryDistance.value,
      5600
    );
  });
});
