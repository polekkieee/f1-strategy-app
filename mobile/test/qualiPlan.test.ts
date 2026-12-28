import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildQuali, qualiPlanSignature, type DashRaceInput } from "../utils/dashData";
import { initialRaceState, type QualiPlan } from "../store/useRaceStore";
import { profileForFamily } from "../utils/sessionProfile";
import { decisionForSession } from "../store/useQualiPlanStore";

const plan: QualiPlan = {
  available: true,
  reason: null,
  runCount: 3,
  summary: "3 runs: banker 12:34 on soft, middle 7:10 on soft, final 1:55 on soft.",
  runs: [
    { index: 1, role: "banker", departAtTimeLeftSeconds: 754, departClock: "12:34", departInSeconds: 326, pushStartClock: "11:00", compound: "Soft", setWearPercent: 35, setLapDeltaMs: 300 },
    { index: 2, role: "middle", departAtTimeLeftSeconds: 430, departClock: "7:10", departInSeconds: 650, pushStartClock: "5:36", compound: "Soft", setWearPercent: 10, setLapDeltaMs: -200 },
    { index: 3, role: "final", departAtTimeLeftSeconds: 115, departClock: "1:55", departInSeconds: 965, pushStartClock: "0:21", compound: "Soft", setWearPercent: 0, setLapDeltaMs: -600 },
  ],
};

function race(overrides: Partial<DashRaceInput> = {}): DashRaceInput {
  return {
    ...initialRaceState,
    sessionProfile: profileForFamily("qualifying"),
    sessionTimeLeft: 1080,
    driverStatus: 0, // garage
    bestLapTime: 88,
    playerPosition: 5,
    qualiPlan: plan,
    isConnected: true,
    lastUpdateMs: 1,
    ...overrides,
  };
}

describe("quali plan dash line", () => {
  it("proposal in the garage shows runs and one-tap approve", () => {
    const quali = buildQuali(race(), true);
    assert.equal(quali.planText, "PLAN 3 RUNS · OUT 12:34 / 7:10 / 1:55");
    assert.equal(quali.planShowApprove, true);
    assert.ok(quali.planSignature);
  });

  it("proposal on track does not offer approve mid-lap", () => {
    const quali = buildQuali(race({ driverStatus: 4 }), true);
    assert.equal(quali.planShowApprove, false);
    assert.match(quali.planText ?? "", /^PLAN 3 RUNS/);
  });

  it("approved plan counts down to the next run", () => {
    const quali = buildQuali(race(), true, {
      decision: "approved",
      approvedSignature: qualiPlanSignature(plan),
    });
    assert.equal(quali.planText, "NEXT BANKER OUT IN 5:26 · SOFT");
    assert.equal(quali.planShowApprove, false);
  });

  it("approved plan reshaped by rain/red flag says PLAN UPDATED", () => {
    const quali = buildQuali(race(), true, {
      decision: "approved",
      approvedSignature: "banker@13:00:Soft|final@1:55:Soft",
    });
    assert.match(quali.planText ?? "", /^PLAN UPDATED · NEXT BANKER/);
  });

  it("ignored plan goes quiet, no blockade", () => {
    const quali = buildQuali(race(), true, {
      decision: "ignored",
      approvedSignature: null,
    });
    assert.equal(quali.planText, null);
    assert.equal(quali.planShowApprove, false);
  });

  it("one-shot never shows a plan", () => {
    const quali = buildQuali(
      race({
        sessionProfile: profileForFamily("qualifying", {
          sessionTypeId: 9,
          isOneShot: true,
          aiMode: "none",
        }),
      }),
      true
    );
    assert.equal(quali.planText, null);
  });

  it("red flag pause surfaces honestly", () => {
    const quali = buildQuali(
      race({
        qualiPlan: {
          available: false,
          reason: "red-flag",
          runs: [],
          summary: "Red flag — plan paused, recomputes at restart.",
        },
      }),
      true,
      { decision: "approved", approvedSignature: qualiPlanSignature(plan) }
    );
    assert.match(quali.planText ?? "", /RED FLAG — PLAN PAUSED/);
  });

  it("new session re-proposes after a decision", () => {
    const store = { sessionKey: "uid-1:5", decision: "ignored" as const };
    assert.equal(decisionForSession(store, "uid-1:5"), "ignored");
    assert.equal(decisionForSession(store, "uid-2:5"), "proposed");
  });
});
