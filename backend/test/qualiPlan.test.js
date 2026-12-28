import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeQualiPlan, formatSessionClock } from "../qualiPlan.js";
import { sessionProfileForTypeId } from "../sessionProfile.js";

// Design 2026-12-28: engineer proposes the quali plan at session
// start, user decides, plan recomputes on red flag / rain / missed
// run. Deterministic: runs counted back from the flag, banker first
// on the worst usable set, final run latest on the best set.
const state = (over = {}) => ({
  sessionProfile: sessionProfileForTypeId(5), // Q1, cut P15
  sessionTimeLeft: 18 * 60,
  trackName: "Silverstone",
  trackLength: 5891,
  bestLapTime: 88,
  lastLapTime: 89,
  driverStatus: 0, // garage
  availableTires: [
    { visualCompound: "Soft", wear: 0, lapDeltaTimeMs: -600 },
    { visualCompound: "Soft", wear: 10, lapDeltaTimeMs: -200 },
    { visualCompound: "Soft", wear: 35, lapDeltaTimeMs: 300 },
    { visualCompound: "Medium", wear: 0, lapDeltaTimeMs: 900 },
  ],
  gridBestLapTimes: [],
  weatherForecast: [],
  redFlagActive: false,
  chequeredFlag: false,
  ...over,
});

describe("quali plan", () => {
  it("Q1 full session: 3 runs, banker first on worst set, final latest on best", () => {
    const plan = computeQualiPlan(state());
    assert.equal(plan.available, true);
    assert.equal(plan.runCount, 3);
    assert.deepEqual(
      plan.runs.map((r) => r.role),
      ["banker", "middle", "final"]
    );
    // Worst usable soft first, best soft last.
    assert.equal(plan.runs[0].setLapDeltaMs, 300);
    assert.equal(plan.runs[2].setLapDeltaMs, -600);
    // Departures count down toward the flag; final departure leaves
    // out-lap + margin before it.
    assert.ok(plan.runs[0].departAtTimeLeftSeconds > plan.runs[1].departAtTimeLeftSeconds);
    assert.ok(plan.runs[1].departAtTimeLeftSeconds > plan.runs[2].departAtTimeLeftSeconds);
    assert.ok(plan.runs[2].departAtTimeLeftSeconds < 150);
    assert.match(plan.summary, /3 runs: banker \d+:\d\d on soft/);
    assert.equal(plan.weakestProvenance, "assumed");
  });

  it("session start without a timed lap: assumed pace, labelled", () => {
    const plan = computeQualiPlan(state({ bestLapTime: 0, lastLapTime: 0 }));
    assert.equal(plan.available, true);
    assert.equal(plan.provenance.pace, "assumed");
    assert.ok(plan.paceLapSeconds > 60 && plan.paceLapSeconds < 140);
  });

  it("short quali / shootout: fewer runs fit the clock", () => {
    const plan = computeQualiPlan(
      state({
        sessionProfile: sessionProfileForTypeId(10), // Sprint Shootout 1
        sessionTimeLeft: 12 * 60,
      })
    );
    assert.equal(plan.available, true);
    assert.ok(plan.runCount >= 1 && plan.runCount <= 3);
    assert.equal(plan.cutPosition, 15);
  });

  it("late in the session: one final run, then honest too-late", () => {
    const one = computeQualiPlan(state({ sessionTimeLeft: 240 }));
    assert.equal(one.available, true);
    assert.equal(one.runCount, 1);
    assert.equal(one.runs[0].role, "only");
    assert.equal(one.runs[0].setLapDeltaMs, -600); // best set

    const late = computeQualiPlan(state({ sessionTimeLeft: 60 }));
    assert.equal(late.available, false);
    assert.equal(late.reason, "too-late");
  });

  it("missed run recomputes: clock shrinks, plan drops the banker", () => {
    const early = computeQualiPlan(state());
    const later = computeQualiPlan(state({ sessionTimeLeft: 9 * 60 }));
    assert.ok(later.runCount < early.runCount);
    // Remaining runs still end on the best set.
    assert.equal(later.runs[later.runs.length - 1].setLapDeltaMs, -600);
  });

  it("one-shot quali and shootout get no plan", () => {
    for (const id of [9, 14]) {
      const plan = computeQualiPlan(
        state({ sessionProfile: sessionProfileForTypeId(id) })
      );
      assert.equal(plan.available, false);
      assert.equal(plan.reason, "one-shot");
      assert.deepEqual(plan.runs, []);
    }
  });

  it("red flag pauses the plan instead of scheduling through it", () => {
    const plan = computeQualiPlan(state({ redFlagActive: true }));
    assert.equal(plan.available, false);
    assert.equal(plan.reason, "red-flag");
    assert.match(plan.summary, /paused/);
  });

  it("rain inside the session pulls the final run forward", () => {
    const dry = computeQualiPlan(state());
    const wet = computeQualiPlan(
      state({
        weatherForecast: [{ RainPercentage: 80, TimeOffsetMinutes: 10 }],
      })
    );
    assert.equal(wet.available, true);
    assert.ok(
      wet.runs[wet.runs.length - 1].departAtTimeLeftSeconds >
        dry.runs[dry.runs.length - 1].departAtTimeLeftSeconds
    );
    assert.match(wet.rainNote, /pulled forward/);
  });

  it("cut context: safe inside says final run only if needed", () => {
    const gridBestLapTimes = Array.from({ length: 18 }, (_, i) => 88 + i * 0.4);
    const plan = computeQualiPlan(state({ gridBestLapTimes }));
    // Cut P15 = 93.6, player best 88: safely inside.
    assert.match(plan.cutNote, /Inside cut by 5\.6s/);
  });

  it("no usable sets and missing data answer honestly", () => {
    const noSets = computeQualiPlan(
      state({ availableTires: [{ visualCompound: "Soft", wear: 90 }] })
    );
    assert.equal(noSets.available, false);
    assert.equal(noSets.reason, "no-sets");

    assert.equal(computeQualiPlan(state({ trackLength: null })).reason, "no-track");
    assert.equal(
      computeQualiPlan(state({ sessionProfile: sessionProfileForTypeId(15) }))
        .reason,
      "not-qualifying"
    );
    assert.equal(
      computeQualiPlan(state({ chequeredFlag: true })).reason,
      "flag-fallen"
    );
  });

  it("measured constants raise provenance", () => {
    const measured = (value) => ({ value, provenance: "measured", samples: 3 });
    const plan = computeQualiPlan(state(), {
      pitEntryDistance: measured(5400),
      pitExitDistance: measured(300),
      pitLaneInSeconds: measured(12),
      garageSeconds: measured(6),
      pitLaneOutSeconds: measured(12),
      inLapFactor: measured(1.1),
      outLapFactor: measured(1.08),
    });
    assert.equal(plan.weakestProvenance, "measured");
  });

  it("formatSessionClock renders m:ss", () => {
    assert.equal(formatSessionClock(754), "12:34");
    assert.equal(formatSessionClock(65), "1:05");
    assert.equal(formatSessionClock(-1), "—");
  });
});

import {
  applyQualiPlanDecision,
  createQualiPlanMemory,
  updateQualiPlanMemory,
  qualiPlanSignature,
} from "../qualiPlan.js";

describe("quali plan engineer memory", () => {
  const key = "uid-1:5";
  it("approve is remembered with snapshot and signature", () => {
    const plan = computeQualiPlan(state());
    const mem = applyQualiPlanDecision(null, { decision: "approved", sessionKey: key, plan });
    assert.equal(mem.decision, "approved");
    assert.equal(mem.approvedSignature, qualiPlanSignature(plan));
    assert.equal(mem.approvedPlan.runs.length, 3);
    // Survives packet updates in the same session (reconnect snapshot).
    const after = updateQualiPlanMemory(mem, { sessionKey: key, driverStatus: 0, sessionTimeLeft: 900 });
    assert.equal(after.decision, "approved");
  });

  it("ignore is remembered for the session, new session re-proposes", () => {
    const mem = applyQualiPlanDecision(null, { decision: "ignored", sessionKey: key, plan: null });
    assert.equal(updateQualiPlanMemory(mem, { sessionKey: key, driverStatus: 0, sessionTimeLeft: 900 }).decision, "ignored");
    const next = updateQualiPlanMemory(mem, { sessionKey: "uid-2:5", driverStatus: 0, sessionTimeLeft: 1080 });
    assert.equal(next.decision, "proposed");
    assert.equal(next.approvedPlan, null);
  });

  it("run the driver went out for is marked completed; missed run is not", () => {
    const plan = computeQualiPlan(state());
    const mem = applyQualiPlanDecision(null, { decision: "approved", sessionKey: key, plan });
    const bankerDepart = plan.runs[0].departAtTimeLeftSeconds;
    const went = updateQualiPlanMemory(mem, {
      sessionKey: key, driverStatus: 3, sessionTimeLeft: bankerDepart - 30,
    });
    assert.deepEqual(went.completedRuns.map((r) => r.role), ["banker"]);
    const missed = updateQualiPlanMemory(mem, {
      sessionKey: key, driverStatus: 0, sessionTimeLeft: bankerDepart - 30,
    });
    assert.deepEqual(missed.completedRuns, []);
  });
});

describe("quali plan compound logic (Sam rig 2026-12-28)", () => {
  it("dry quali never plans inter/medium ahead of soft: 1 soft, 7 sets, 10% rain", () => {
    const plan = computeQualiPlan(
      state({
        sessionTimeLeft: 17 * 60,
        weather: "Overcast",
        weatherForecast: [{ RainPercentage: 10, TimeOffsetMinutes: 5 }],
        availableTires: [
          { visualCompound: "Soft", wear: 0, lapDeltaTimeMs: -600 },
          { visualCompound: "Medium", wear: 0, lapDeltaTimeMs: 900 },
          { visualCompound: "Medium", wear: 5, lapDeltaTimeMs: 1000 },
          { visualCompound: "Inter", wear: 0, lapDeltaTimeMs: 4000 },
          { visualCompound: "Inter", wear: 0, lapDeltaTimeMs: 4100 },
          { visualCompound: "Wet", wear: 0, lapDeltaTimeMs: 8000 },
          { visualCompound: "Hard", wear: 0, lapDeltaTimeMs: 1800 },
        ],
      })
    );
    assert.equal(plan.available, true);
    const compounds = plan.runs.map((r) => r.compound);
    assert.ok(!compounds.includes("Inter"), compounds.join(","));
    assert.ok(!compounds.includes("Wet"), compounds.join(","));
    assert.equal(compounds[compounds.length - 1], "Soft");
    assert.match(plan.compoundNote, /1 soft set — saved for final/);
    assert.ok(plan.compoundNote.length <= 55, plan.compoundNote);
  });

  it("banker uses a used soft when softs exist for every run", () => {
    const plan = computeQualiPlan(state());
    assert.ok(plan.runs.every((r) => r.compound === "Soft"));
    assert.equal(plan.compoundNote, null);
  });

  it("actually wet now: inter sets enter the plan, slicks do not", () => {
    const plan = computeQualiPlan(
      state({
        weather: "Light Rain",
        availableTires: [
          { visualCompound: "Soft", wear: 0, lapDeltaTimeMs: -600 },
          { visualCompound: "Inter", wear: 0, lapDeltaTimeMs: 0 },
          { visualCompound: "Inter", wear: 10, lapDeltaTimeMs: 300 },
          { visualCompound: "Wet", wear: 0, lapDeltaTimeMs: 900 },
        ],
      })
    );
    assert.equal(plan.available, true);
    assert.ok(plan.runs.every((r) => r.compound !== "Soft"));
    assert.equal(plan.runs[plan.runs.length - 1].compound, "Inter");
  });

  it("short quali, 2 softs (1 fitted): both runs on soft (Sam rig)", () => {
    const plan = computeQualiPlan(
      state({
        sessionProfile: sessionProfileForTypeId(8), // short quali
        sessionTimeLeft: 17 * 60 + 48,
        weather: "Overcast",
        weatherForecast: [{ RainPercentage: 10, TimeOffsetMinutes: 5 }],
        carsOnFlyingLap: 0,
        availableTires: [
          { visualCompound: "Soft", wear: 0, lapDeltaTimeMs: 0, fitted: true },
          { visualCompound: "Soft", wear: 0, lapDeltaTimeMs: -100 },
          { visualCompound: "Medium", wear: 0, lapDeltaTimeMs: 900 },
          { visualCompound: "Medium", wear: 0, lapDeltaTimeMs: 950 },
          { visualCompound: "Hard", wear: 0, lapDeltaTimeMs: 1800 },
          { visualCompound: "Inter", wear: 0, lapDeltaTimeMs: 4000 },
          { visualCompound: "Wet", wear: 0, lapDeltaTimeMs: 8000 },
        ],
      })
    );
    assert.equal(plan.available, true);
    assert.ok(plan.runs.length >= 2);
    assert.ok(plan.runs.every((r) => r.compound === "Soft"), JSON.stringify(plan.runs));
    assert.equal(plan.compoundNote, null);
    assert.ok(plan.runs.some((r) => r.setFitted));
  });

  it("empty track pulls the banker forward, final run unchanged", () => {
    const busy = computeQualiPlan(state({ sessionTimeLeft: 17 * 60, carsOnFlyingLap: 6 }));
    const empty = computeQualiPlan(state({ sessionTimeLeft: 17 * 60, carsOnFlyingLap: 0 }));
    assert.ok(empty.runs[0].departInSeconds <= 60, String(empty.runs[0].departInSeconds));
    assert.ok(empty.runs[0].departInSeconds < busy.runs[0].departInSeconds);
    assert.equal(
      empty.runs[empty.runs.length - 1].departAtTimeLeftSeconds,
      busy.runs[busy.runs.length - 1].departAtTimeLeftSeconds
    );
    assert.match(empty.trafficNote, /Track empty/);
    assert.equal(busy.trafficNote, null);
  });
});

describe("quali plan rain urgency (Sam rig 2026-12-28)", () => {
  it("35% rain in 5 min, no time set: out now, not OUT 1:53", () => {
    const plan = computeQualiPlan(
      state({
        sessionTimeLeft: 9 * 60 + 42,
        bestLapTime: 0,
        lastLapTime: 0,
        weather: "Overcast",
        weatherForecast: [{ RainPercentage: 35, TimeOffsetMinutes: 5 }],
        carsOnFlyingLap: 0,
        availableTires: [
          { visualCompound: "Medium", wear: 0, lapDeltaTimeMs: 900, fitted: true },
          { visualCompound: "Medium", wear: 80, lapDeltaTimeMs: 1500 },
          { visualCompound: "Hard", wear: 75, lapDeltaTimeMs: 2200 },
          { visualCompound: "Inter", wear: 0, lapDeltaTimeMs: 4000 },
          { visualCompound: "Inter", wear: 0, lapDeltaTimeMs: 4100 },
          { visualCompound: "Wet", wear: 0, lapDeltaTimeMs: 8000 },
        ],
      })
    );
    assert.equal(plan.available, true);
    assert.ok(plan.runs[0].departInSeconds <= 60, String(plan.runs[0].departInSeconds));
    assert.equal(plan.runs[0].departClock, "9:42");
    assert.match(plan.rainNote, /Rain 35% in 5 min — out now, no time set/);
    assert.equal(plan.compoundNote, "No softs — harder slicks only.");
    assert.match(plan.constraintNote, /Only 1 usable slick set — 1 run/);
  });

  it("rain urgency front-loads multiple runs when sets allow", () => {
    const plan = computeQualiPlan(
      state({
        sessionTimeLeft: 9 * 60 + 42,
        bestLapTime: 0,
        lastLapTime: 0,
        weatherForecast: [{ RainPercentage: 38, TimeOffsetMinutes: 5 }],
      })
    );
    assert.equal(plan.available, true);
    assert.ok(plan.runCount >= 2, String(plan.runCount));
    assert.equal(plan.runs[0].role, "banker");
    assert.ok(plan.runs[0].departInSeconds <= 60);
    assert.ok(plan.runs[1].departInSeconds > plan.runs[0].departInSeconds);
  });

  it("meaningful rain with a safe time set pulls final forward, no panic", () => {
    const plan = computeQualiPlan(
      state({
        weatherForecast: [{ RainPercentage: 35, TimeOffsetMinutes: 10 }],
      })
    );
    assert.equal(plan.available, true);
    assert.match(plan.rainNote, /final run pulled forward/);
  });
});
