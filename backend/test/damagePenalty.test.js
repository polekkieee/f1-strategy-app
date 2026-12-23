import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parseDamageEntries,
  deriveDamageAdvice,
  derivePenaltyAdvice,
  formatDamagePenaltyContext,
} from "../damagePenalty.js";
import { buildGroqRequest, suggestAiRaceStrategy } from "../strategyAI.js";

const state = (over = {}) => ({
  sessionProfile: { family: "race" },
  sessionType: "Race",
  trackName: "Silverstone",
  currentLap: 5,
  totalLaps: 30,
  playerPosition: 7,
  visualTyreCompound: "Medium",
  tireAgeLaps: 5,
  tireWearLF: 20,
  tireWearRF: 22,
  tireWearLR: 18,
  tireWearRR: 19,
  fuelRemainingLaps: 1,
  numPitStopsTaken: 0,
  pitStopWindowIdealLap: 14,
  carDamage: [],
  totalPenaltySeconds: 0,
  playerPenalties: [],
  weather: "Clear",
  weatherForecast: [],
  safetyCarStatus: "No Safety Car",
  availableTires: [
    { visualCompound: "Hard", actualCompound: "C2", wear: 0, usableLife: 25 },
    { visualCompound: "Medium", actualCompound: "C3", wear: 0, usableLife: 18 },
  ],
  lapTimeHistory: [90.0, 90.1, 90.2],
  bestLapTime: 90.0,
  lastLapTime: 90.2,
  gapAhead: 2,
  gapBehind: 3,
  ...over,
});

describe("damage quantification", () => {
  it("parses component percentages and faults", () => {
    assert.deepEqual(
      parseDamageEntries(["Front Left Wing: 40", "(Irreparable) DRS fault"]),
      [
        { component: "Front Left Wing", percent: 40 },
        { component: "(Irreparable) DRS fault", percent: null },
      ]
    );
  });

  it("heavy wing damage early: repair folds into the owed mandatory stop", () => {
    // 80% front wing, no measured pace drop yet -> assumption table.
    // Carrying it costs ~24s to the flag; a separate repair stop costs
    // ~30s incl. wing change, but folding the repair into the still
    // owed mandatory stop only costs the ~8s repair time.
    const advice = deriveDamageAdvice(
      state({
        carDamage: ["Front Left Wing: 80", "Front Right Wing: 80"],
        lapTimeHistory: [90.0],
        pitStopWindowIdealLap: 0,
      })
    );
    assert.equal(advice.lossSource, "assumption");
    assert.ok(advice.lossSecondsPerLap > 0.9);
    assert.ok(advice.costToFinishSeconds < advice.assumedPitLossSeconds);
    assert.ok(advice.costToFinishSeconds > advice.repairStop.extraSeconds);
    assert.equal(advice.recommendation, "stay-out-until-window");
  });

  it("light damage late: stay out, stopping cannot be earned back", () => {
    const advice = deriveDamageAdvice(
      state({
        currentLap: 27,
        carDamage: ["Front Right Wing: 15"],
        lapTimeHistory: [90.0],
      })
    );
    assert.equal(advice.recommendation, "stay-out");
  });

  it("measured pace drop beats the assumption table", () => {
    const advice = deriveDamageAdvice(
      state({
        carDamage: ["Front Left Wing: 10"],
        lapTimeHistory: [90.0, 91.0, 91.2, 91.1],
        bestLapTime: 90.0,
      })
    );
    assert.equal(advice.lossSource, "measured pace drop");
    assert.ok(advice.lossSecondsPerLap > 1);
  });

  it("irreparable fault alone never justifies a stop", () => {
    const advice = deriveDamageAdvice(
      state({ carDamage: ["(Irreparable) DRS fault"], lapTimeHistory: [90.0] })
    );
    assert.equal(advice.irreparableOnly, true);
    assert.equal(advice.recommendation, "stay-out");
  });

  it("moderate damage with a mandatory window close: fold into that stop", () => {
    const advice = deriveDamageAdvice(
      state({
        currentLap: 11,
        pitStopWindowIdealLap: 14,
        carDamage: ["Front Left Wing: 50", "Front Right Wing: 50"],
        lapTimeHistory: [90.0],
      })
    );
    assert.equal(advice.recommendation, "stay-out-until-window");
  });

  it("no damage, no advice", () => {
    assert.equal(deriveDamageAdvice(state()), null);
    assert.equal(formatDamagePenaltyContext(state()), null);
  });
});

describe("penalty planning", () => {
  it("serves the penalty at a coming mandatory stop", () => {
    const advice = derivePenaltyAdvice(state({ totalPenaltySeconds: 5 }));
    assert.equal(advice.serveAtStop, true);
    assert.equal(advice.recommendation, "serve-at-stop");
  });

  it("after the stop, the gap behind must cover it", () => {
    const covered = derivePenaltyAdvice(
      state({ totalPenaltySeconds: 5, numPitStopsTaken: 1, gapBehind: 8 })
    );
    assert.equal(covered.recommendation, "covered-by-gap");
    const short = derivePenaltyAdvice(
      state({ totalPenaltySeconds: 5, numPitStopsTaken: 1, gapBehind: 2 })
    );
    assert.equal(short.recommendation, "build-gap");
    assert.equal(short.secondsToFind, 3);
  });

  it("context lines carry the numbers into the prompt", () => {
    const s = state({
      carDamage: ["Front Left Wing: 80", "Front Right Wing: 80"],
      lapTimeHistory: [90.0],
      totalPenaltySeconds: 5,
    });
    const text = formatDamagePenaltyContext(s);
    assert.match(text, /Damage cost:/);
    assert.match(text, /s\/lap \(assumption\)/);
    assert.match(text, /Penalty plan: \+5s/);
    const prompt = buildGroqRequest(s).messages[1].content;
    assert.match(prompt, /Damage cost:/);
    assert.match(prompt, /Penalty plan:/);
  });
});

describe("damage override in sanitize", () => {
  it("a no-stop plan is overridden when damage maths says box now", async () => {
    const s = state({
      currentLap: 5,
      // Long enough that carrying 90% wing damage (~1.08s/lap) costs
      // more than the ~30s repair stop incl. wing change.
      totalLaps: 40,
      numPitStopsTaken: 1, // mandatory stop already served
      pitStopWindowIdealLap: 0,
      carDamage: ["Front Left Wing: 90", "Front Right Wing: 90"],
      lapTimeHistory: [90.0],
    });
    const client = {
      chat: {
        completions: {
          create: async () => ({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    lapToBox: 0,
                    newTires: "Medium",
                    explanation: "no stop needed",
                    confidence: "high",
                  }),
                },
              },
            ],
          }),
        },
      },
    };
    const plan = await suggestAiRaceStrategy(s, {
      provider: "groq",
      client,
      env: { GROQ_API_KEY: "test" },
    });
    assert.equal(plan.lapToBox, 5);
    assert.match(plan.explanation, /damage .*s\/lap, box now/);
  });
});

describe("repair stop pit loss (rig 2026-12-23)", () => {
  it("wing damage: break-even uses repair pit loss, context says no undercut", () => {
    const s = state({
      carDamage: ["Front Left Wing: 60", "Front Right Wing: 45"],
    });
    const advice = deriveDamageAdvice(s);
    assert.equal(advice.repairStop.needed, true);
    assert.equal(advice.assumedPitLossSeconds, 30);
    assert.equal(advice.basePitLossSeconds, 22);
    const context = formatDamagePenaltyContext(s);
    assert.match(
      context,
      /~30s assumed pit loss \(incl\. ~8s front-wing repair/
    );
    assert.match(context, /never an undercut/);
  });

  it("light damage below threshold: standard pit loss, no repair note", () => {
    const s = state({ carDamage: ["Front Left Wing: 5"] });
    const advice = deriveDamageAdvice(s);
    assert.equal(advice.repairStop.needed, false);
    assert.equal(advice.assumedPitLossSeconds, 22);
    assert.doesNotMatch(formatDamagePenaltyContext(s), /never an undercut/);
  });
});
