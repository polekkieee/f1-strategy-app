import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildCenterPlan,
  buildDashData,
  qualiPlanSignature,
  type DashRaceInput,
  type StrategyInput,
} from "../utils/dashData";
import { initialRaceState, type QualiPlan } from "../store/useRaceStore";
import { profileForFamily } from "../utils/sessionProfile";
import { decisionForSession } from "../store/useQualiPlanStore";

const plan: QualiPlan = {
  available: true,
  reason: null,
  runCount: 3,
  summary: "3 runs: banker 12:34 on soft, middle 7:10 on soft, final 1:55 on soft.",
  cutNote: "Inside cut by 0.4s — final run only if needed.",
  runs: [
    { index: 1, role: "banker", departAtTimeLeftSeconds: 754, departClock: "12:34", departInSeconds: 326, pushStartClock: "11:00", compound: "Soft", setWearPercent: 35, setLapDeltaMs: 300 },
    { index: 2, role: "middle", departAtTimeLeftSeconds: 430, departClock: "7:10", departInSeconds: 650, pushStartClock: "5:36", compound: "Soft", setWearPercent: 10, setLapDeltaMs: -200 },
    { index: 3, role: "final", departAtTimeLeftSeconds: 115, departClock: "1:55", departInSeconds: 965, pushStartClock: "0:21", compound: "Soft", setWearPercent: 0, setLapDeltaMs: -600 },
  ],
};

const strategy: StrategyInput = {
  plan: null,
  qualiAdvice: {
    action: "OUT_NOW",
    compound: "Soft",
    inMinutes: 0,
    explanation: "plenty time, clear track",
  } as StrategyInput["qualiAdvice"],
  status: "idle",
  error: null,
  cooldownUntil: 0,
};

function race(overrides: Partial<DashRaceInput> = {}): DashRaceInput {
  return {
    ...initialRaceState,
    sessionProfile: profileForFamily("qualifying"),
    sessionTimeLeft: 1080,
    driverStatus: 0,
    bestLapTime: 88,
    playerPosition: 5,
    qualiPlan: plan,
    isConnected: true,
    lastUpdateMs: 1,
    ...overrides,
  };
}

describe("quali plan in the centre panel", () => {
  it("proposal owns the centre: full runs, approve, no OUT LAP NOW, no generate", () => {
    const data = buildDashData(race(), strategy, false, 1);
    assert.equal(data.verdict.headline, "PLAN READY");
    assert.equal(data.verdict.showGenerate, false);
    assert.equal(data.verdict.plan?.state, "proposed");
    assert.equal(data.verdict.plan?.showApprove, true);
    assert.deepEqual(
      data.verdict.plan?.runs.map((r) => `${r.label} OUT ${r.departClock} ${r.compound}`),
      ["BANKER OUT 12:34 SOFT", "MIDDLE OUT 7:10 SOFT", "FINAL OUT 1:55 SOFT"]
    );
    assert.match(data.verdict.explanation ?? "", /Inside cut/);
  });

  it("left panel carries no plan text anymore", () => {
    const data = buildDashData(race(), strategy, false, 1);
    assert.equal("planText" in data.quali, false);
    assert.match(data.quali.setsText, /SETS LEFT|NO SETS/);
  });

  it("approved plan counts down in the centre and persists across updates", () => {
    const decision = {
      decision: "approved" as const,
      approvedSignature: qualiPlanSignature(plan),
      completedRoles: [] as string[],
      approvedPlan: plan,
    };
    const first = buildDashData(race(), strategy, false, 1, decision);
    assert.equal(first.verdict.headline, "NEXT BANKER OUT IN 5:26");
    assert.equal(first.verdict.plan?.state, "approved");
    // Later packet / reconnect snapshot with same backend memory:
    const later = buildDashData(
      race({ sessionTimeLeft: 900, driverStatus: 0 }),
      strategy, false, 2, decision
    );
    assert.match(later.verdict.headline, /^NEXT BANKER OUT IN/);
    assert.equal(later.verdict.plan?.runs.length, 3);
  });

  it("completed banker is marked done, countdown moves to middle", () => {
    const center = buildCenterPlan(race(), true, {
      decision: "approved",
      approvedSignature: qualiPlanSignature(plan),
      completedRoles: ["banker"],
      approvedPlan: plan,
    });
    assert.equal(center?.plan.runs[0].status, "done");
    assert.equal(center?.headline, "NEXT MIDDLE OUT IN 10:50");
  });

  it("reshaped plan after missed run says PLAN UPDATED", () => {
    const center = buildCenterPlan(race(), true, {
      decision: "approved",
      approvedSignature: "banker@13:00:Soft|final@1:55:Soft",
      approvedPlan: plan,
    });
    assert.equal(center?.reason, "PLAN UPDATED");
    assert.equal(center?.plan.updated, true);
  });

  it("ignored plan: normal verdict and generate return, no centre plan", () => {
    const data = buildDashData(race(), strategy, false, 1, {
      decision: "ignored",
      approvedSignature: null,
    });
    assert.equal(data.verdict.plan ?? null, null);
    assert.equal(data.verdict.headline, "OUT LAP NOW");
    assert.equal(data.verdict.showGenerate, true);
  });

  it("one-shot never shows a plan", () => {
    const data = buildDashData(
      race({
        sessionProfile: profileForFamily("qualifying", {
          sessionTypeId: 9,
          isOneShot: true,
          aiMode: "none",
        }),
      }),
      strategy, false, 1
    );
    assert.equal(data.verdict.plan ?? null, null);
    assert.equal(data.verdict.headline, "ONE-SHOT");
  });

  it("red flag pauses but remembers approved runs", () => {
    const center = buildCenterPlan(
      race({
        qualiPlan: {
          available: false,
          reason: "red-flag",
          runs: [],
          summary: "Red flag — plan paused, recomputes at restart.",
        },
      }),
      true,
      {
        decision: "approved",
        approvedSignature: qualiPlanSignature(plan),
        completedRoles: ["banker"],
        approvedPlan: plan,
      }
    );
    assert.equal(center?.headline, "PLAN PAUSED");
    assert.equal(center?.plan.runs.length, 3);
    assert.equal(center?.plan.runs[0].status, "done");
  });

  it("new session re-proposes after a decision", () => {
    const store = { sessionKey: "uid-1:5", decision: "ignored" as const };
    assert.equal(decisionForSession(store, "uid-1:5"), "ignored");
    assert.equal(decisionForSession(store, "uid-2:5"), "proposed");
  });
});

describe("flying lap final minute (Sam rig 2026-12-28)", () => {
  it("0:26 left on flying lap: PUSH, never ABORT, no generate", () => {
    const abortStrategy: StrategyInput = {
      ...strategy,
      qualiAdvice: {
        action: "ABORT_RUN",
        compound: "Current",
        inMinutes: 0,
        explanation: "insufficient time for out+lap",
      } as StrategyInput["qualiAdvice"],
    };
    const data = buildDashData(
      race({
        sessionTimeLeft: 26,
        driverStatus: 1,
        playerPosition: 4,
        bestLapTime: 78.18,
        carsOnFlyingLap: 13,
        qualiPlan: {
          available: false,
          reason: "too-late",
          runs: [],
          summary: "Too late to leave for a run — push on the current set.",
        },
      }),
      abortStrategy, false, 1,
      { decision: "ignored", approvedSignature: null }
    );
    assert.equal(data.verdict.headline, "PUSH");
    assert.match(data.verdict.explanation ?? "", /Finish the lap/);
    assert.equal(data.verdict.showGenerate, false);
  });
});

describe("quali rain urgency + in-lap (Sam rig 2026-12-28)", () => {
  it("rain plan due now reads urgent, rain note first, full text", () => {
    const rainPlan: QualiPlan = {
      available: true,
      reason: null,
      runCount: 1,
      summary: "1 run: out 9:42 on medium.",
      rainNote: "Rain 35% in 5 min — out now, no time set.",
      compoundNote: "No softs — harder slicks only.",
      constraintNote: "Only 1 usable slick set — 1 run.",
      runs: [
        { index: 1, role: "only", departAtTimeLeftSeconds: 582, departClock: "9:42", departInSeconds: 0, pushStartClock: "8:00", compound: "Medium", setWearPercent: 0, setLapDeltaMs: 900 },
      ],
    };
    const data = buildDashData(
      race({ qualiPlan: rainPlan, sessionTimeLeft: 582, bestLapTime: 0 }),
      strategy, false, 1
    );
    assert.equal(data.verdict.urgent, true);
    assert.match(data.verdict.explanation ?? "", /^Rain 35% in 5 min/);
    assert.match(data.verdict.explanation ?? "", /Only 1 usable slick set/);
    assert.equal(data.verdict.showGenerate, false);
  });

  it("in-lap in worsening rain: BOX headline, no GENERATE", () => {
    const boxStrategy: StrategyInput = {
      ...strategy,
      qualiAdvice: {
        action: "BOX_THIS_LAP",
        compound: "Current",
        inMinutes: 0,
        explanation: "in lap — P3 safe inside the cut, rain worsening, no more dry runs",
      } as StrategyInput["qualiAdvice"],
    };
    const data = buildDashData(
      race({
        qualiPlan: null,
        sessionTimeLeft: 262,
        driverStatus: 2,
        playerPosition: 3,
        bestLapTime: 89.625,
        weatherForecast: [{ TimeOffsetMinutes: 5, Weather: "Light Rain", RainPercentage: 73 }],
      }),
      boxStrategy, false, 1, { decision: "ignored", approvedSignature: null }
    );
    assert.equal(data.verdict.headline, "BOX THIS LAP");
    assert.equal(data.verdict.showGenerate, false);
  });
});
