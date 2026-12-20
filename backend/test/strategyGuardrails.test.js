import { test } from "node:test";
import assert from "node:assert/strict";
import {
  deriveRaceContext,
  validateQualiAdvice,
  validateRacePlan,
} from "../strategyGuardrails.js";
import { buildGroqRequest, suggestAiRaceStrategy } from "../strategyAI.js";
import { sessionProfileForTypeId } from "../sessionProfile.js";

// Base: a normal long race where a stop can be legitimate.
const baseState = {
  sessionType: "Race",
  sessionProfile: sessionProfileForTypeId(15),
  trackName: "Silverstone",
  currentLap: 10,
  totalLaps: 30,
  playerPosition: 5,
  pitStatus: "none",
  numPitStopsTaken: 0,
  pitStopWindowIdealLap: 18,
  gapAhead: 2.4,
  gapBehind: 1.1,
  lastLapTime: 91.2,
  bestLapTime: 90.8,
  lapTimeHistory: [91.5, 91.4, 91.2],
  visualTyreCompound: "Medium",
  actualTyreCompound: "C3",
  tireAgeLaps: 10,
  tireWearLF: 30,
  tireWearRF: 28,
  tireWearLR: 25,
  tireWearRR: 24,
  availableTires: [
    { visualCompound: "Hard", actualCompound: "C2", wear: 0, usableLife: 25 },
    {
      visualCompound: "Inter",
      actualCompound: "Inter",
      wear: 0,
      usableLife: 20,
    },
  ],
  fuelRemainingLaps: 0.5,
  ersStorage: 2_000_000,
  carDamage: [],
  weather: "Clear",
  weatherForecast: [],
  safetyCarStatus: "No Safety Car",
  totalPenaltySeconds: 0,
  playerPenalties: [],
};

// Sam's screenshot, 2026-12-20: sprint lap 2/6, softs 1 lap old at 5-8%
// wear, 22% rain chance in 5 minutes. The AI said BOX THIS LAP for Medium.
const sprintScreenshotState = {
  ...baseState,
  currentLap: 2,
  totalLaps: 6,
  playerPosition: 15,
  visualTyreCompound: "Soft",
  actualTyreCompound: "C4",
  tireAgeLaps: 1,
  tireWearLF: 5,
  tireWearRF: 6,
  tireWearLR: 7,
  tireWearRR: 8,
  lapTimeHistory: [92.1],
  lastLapTime: 92.1,
  bestLapTime: 92.1,
  availableTires: [
    { visualCompound: "Medium", actualCompound: "C3", wear: 0, usableLife: 20 },
    {
      visualCompound: "Inter",
      actualCompound: "Inter",
      wear: 0,
      usableLife: 20,
    },
  ],
  weatherForecast: [
    { TimeOffsetMinutes: 5, Weather: "Light Rain", RainPercentage: 22 },
    { TimeOffsetMinutes: 10, Weather: "Light Rain", RainPercentage: 22 },
  ],
};

test("context: sprint heuristic, remaining time, forecast alignment", () => {
  const context = deriveRaceContext(sprintScreenshotState);
  assert.equal(context.isShortRace, true);
  assert.equal(context.lapsRemaining, 4);
  // 4 laps at ~92s is ~6.1 minutes: the +5 sample is before the finish,
  // the +10 sample is after it, and 22% is not a crossover.
  assert.ok(context.estimatedMinutesRemaining > 5);
  assert.ok(context.estimatedMinutesRemaining < 10);
  assert.equal(context.forecast[0].beforeFinish, true);
  assert.equal(context.forecast[1].beforeFinish, false);
  assert.equal(context.maxRainChanceBeforeFinish, 22);
  assert.equal(context.rainCrossoverLikely, false);
  assert.equal(context.tyresFresh, true);
});

test("regression: screenshot advice is rejected, stay-out fallback shown", () => {
  const { plan, violations } = validateRacePlan(
    {
      lapToBox: 2,
      newTires: "Medium",
      explanation: "rain soon, switch compounds",
      confidence: "high",
    },
    sprintScreenshotState
  );
  assert.ok(violations.includes("stop-in-short-race"));
  assert.ok(violations.includes("stop-on-fresh-tyres"));
  assert.ok(violations.includes("slick-as-rain-answer"));
  assert.equal(plan.lapToBox, 0);
});

test("regression end-to-end: model says box in sprint, driver sees stay out", async () => {
  const client = {
    chat: {
      completions: {
        create: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  lapToBox: 2,
                  newTires: "Medium",
                  explanation: "rain expected within 10 min",
                  confidence: "high",
                }),
              },
            },
          ],
        }),
      },
    },
  };
  const result = await suggestAiRaceStrategy(sprintScreenshotState, {
    provider: "groq",
    client,
    env: {},
  });
  assert.equal(result.lapToBox, 0);
});

test("prompt context carries sprint, finish estimate and aligned forecast", () => {
  const req = buildGroqRequest(sprintScreenshotState);
  const prompt = req.messages[1].content;
  assert.match(prompt, /short race \/ sprint/);
  assert.match(prompt, /no mandatory stop/);
  assert.match(prompt, /estimated .* minutes to the finish/);
  assert.match(prompt, /AFTER estimated finish/);
  assert.match(prompt, /Rain crossover likely before finish: no/);
  assert.match(prompt, /Assumed pit loss: ~22s \(assumption/);
  assert.match(req.messages[0].content, /probabilities, not certainties/);
});

test("counterexample: long race, 80% rain before finish -> Inter allowed", () => {
  const state = {
    ...baseState,
    weatherForecast: [
      { TimeOffsetMinutes: 5, Weather: "Light Rain", RainPercentage: 80 },
    ],
  };
  const { plan, violations } = validateRacePlan(
    {
      lapToBox: 11,
      newTires: "Inter",
      explanation: "rain in 5 min",
      confidence: "high",
    },
    state
  );
  assert.deepEqual(violations, []);
  assert.equal(plan.lapToBox, 11);
  assert.equal(plan.newTires, "Inter");
});

test("counterexample: damage in a sprint -> stop allowed", () => {
  const state = {
    ...sprintScreenshotState,
    carDamage: ["Front Left Wing: 40"],
  };
  const { plan, violations } = validateRacePlan(
    {
      lapToBox: 2,
      newTires: "Medium",
      explanation: "box for wing damage",
      confidence: "high",
    },
    state
  );
  assert.deepEqual(violations, []);
  assert.equal(plan.lapToBox, 2);
});

test("wet tyre for rain after the finish is rejected", () => {
  const state = {
    ...baseState,
    currentLap: 28,
    weatherForecast: [
      { TimeOffsetMinutes: 15, Weather: "Heavy Rain", RainPercentage: 90 },
    ],
  };
  const { plan, violations } = validateRacePlan(
    {
      lapToBox: 28,
      newTires: "Inter",
      explanation: "rain coming",
      confidence: "medium",
    },
    state
  );
  assert.ok(violations.includes("wet-tyre-without-rain-before-finish"));
  assert.equal(plan.lapToBox, 0);
});

test("compound not in available sets is rejected", () => {
  const { plan, violations } = validateRacePlan(
    {
      lapToBox: 18,
      newTires: "Soft",
      explanation: "undercut ahead",
      confidence: "medium",
    },
    baseState
  );
  assert.ok(violations.includes("compound-not-available"));
  assert.equal(plan.lapToBox, 0);
});

test("planned future stop on fresh tyres stays allowed in a long race", () => {
  const state = {
    ...baseState,
    currentLap: 2,
    tireAgeLaps: 2,
    tireWearLF: 6,
    tireWearRF: 6,
    tireWearLR: 5,
    tireWearRR: 5,
  };
  const { plan, violations } = validateRacePlan(
    {
      lapToBox: 18,
      newTires: "Hard",
      explanation: "one stop, hard to end",
      confidence: "medium",
    },
    state
  );
  assert.deepEqual(violations, []);
  assert.equal(plan.lapToBox, 18);
});

test("lapToBox is clamped inside the race, stay-out passes through", () => {
  const clamped = validateRacePlan(
    {
      lapToBox: 99,
      newTires: "Hard",
      explanation: "late stop",
      confidence: "low",
    },
    baseState
  );
  assert.equal(clamped.plan.lapToBox, 30);
  const stayOut = validateRacePlan(
    {
      lapToBox: 0,
      newTires: "Medium",
      explanation: "no stop needed",
      confidence: "high",
    },
    sprintScreenshotState
  );
  assert.deepEqual(stayOut.violations, []);
  assert.equal(stayOut.plan.lapToBox, 0);
});

test("quali: unavailable compound falls back to stay-in", () => {
  const { advice, violations } = validateQualiAdvice(
    {
      action: "OUT_NOW",
      inMinutes: 0,
      compound: "Hard",
      explanation: "track clear",
      confidence: "high",
    },
    {
      ...baseState,
      availableTires: [
        {
          visualCompound: "Soft",
          actualCompound: "C5",
          wear: 0,
          usableLife: 5,
        },
      ],
    }
  );
  assert.ok(violations.includes("compound-not-available"));
  assert.equal(advice.action, "STAY_IN");
  assert.equal(advice.compound, "Current");
});
