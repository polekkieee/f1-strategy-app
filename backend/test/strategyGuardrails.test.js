import { test } from "node:test";
import assert from "node:assert/strict";
import {
  deriveQualiContext,
  deriveRaceContext,
  validateQualiAdvice,
  validateRacePlan,
} from "../strategyGuardrails.js";
import {
  buildGroqRequest,
  suggestAiAdvice,
  suggestAiRaceStrategy,
} from "../strategyAI.js";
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
  // Fallback is not "no more stops": the mandatory stop is still owed.
  assert.ok(plan.lapToBox > 28);
  assert.notEqual(plan.newTires, "Inter");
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
  assert.ok(plan.lapToBox > 10);
  assert.equal(plan.newTires, "Hard");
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

test("quali: unavailable compound in garage falls back to stay-in", () => {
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
      driverStatus: 0, // in garage: STAY_IN is a truthful fallback here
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

// Sam's Q2 test, 2026-12-20: already on track starting a lap, AI said
// STAY IN. The schema only knew garage actions and the validator only
// checked the compound, so nothing stopped the nonsense.
const q2OnTrackState = {
  ...baseState,
  sessionType: "Qualifying 2",
  sessionProfile: sessionProfileForTypeId(6),
  sessionTimeLeft: 360,
  playerPosition: 8,
  bestLapTime: 91.2,
  gridBestLapTimes: Array.from({ length: 12 }, (_, i) => 90 + i * 0.2),
  driverStatus: 3, // out lap
  pitStatus: "none",
  pitStatusCode: 0,
  currentLapInvalid: false,
  sector: 0,
  carsOnFlyingLap: 2,
  visualTyreCompound: "Soft",
  actualTyreCompound: "C5",
  tireAgeLaps: 1,
  availableTires: [
    { visualCompound: "Soft", actualCompound: "C5", wear: 0, usableLife: 5 },
  ],
};

test("quali context: location, lap type, validity, allowed actions", () => {
  const onTrack = deriveQualiContext(q2OnTrackState);
  assert.equal(onTrack.location, "track");
  assert.equal(onTrack.lapType, "out");
  assert.equal(onTrack.currentLapValid, true);
  assert.equal(onTrack.sector, 1);
  assert.ok(!onTrack.allowedActions.includes("STAY_IN"));
  assert.ok(onTrack.allowedActions.includes("PUSH"));

  const garage = deriveQualiContext({ ...q2OnTrackState, driverStatus: 0 });
  assert.equal(garage.location, "garage");
  assert.ok(garage.allowedActions.includes("STAY_IN"));
  assert.ok(!garage.allowedActions.includes("PUSH"));

  const unknown = deriveQualiContext({ ...q2OnTrackState, driverStatus: -1 });
  assert.equal(unknown.location, "unknown");
  assert.equal(unknown.currentLapValid, true);
});

test("regression: STAY IN on track is rejected, state-fitting fallback", () => {
  const { advice, violations } = validateQualiAdvice(
    {
      action: "STAY_IN",
      inMinutes: 0,
      compound: "Current",
      explanation: "no more runs needed",
      confidence: "high",
    },
    q2OnTrackState
  );
  assert.ok(violations.includes("garage-advice-while-on-track"));
  assert.equal(advice.action, "PREP"); // out lap: prepare the run
});

test("regression end-to-end: model says STAY IN in Q2 on track, driver sees PREP", async () => {
  let prompt = "";
  const client = {
    chat: {
      completions: {
        create: async (req) => {
          prompt = req.messages[1].content;
          return {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    action: "STAY_IN",
                    inMinutes: 0,
                    compound: "Current",
                    explanation: "cut is safe",
                    confidence: "high",
                  }),
                },
              },
            ],
          };
        },
      },
    },
  };
  const result = await suggestAiAdvice(q2OnTrackState, {
    provider: "groq",
    client,
    env: {},
  });
  assert.equal(result.kind, "quali");
  assert.notEqual(result.advice.action, "STAY_IN");
  assert.equal(result.advice.action, "PREP");
  // The prompt itself now carries the state and the allowed actions.
  assert.match(prompt, /Driver location: track; lap type: out/);
  assert.match(prompt, /current lap: valid; sector 1/);
  assert.match(prompt, /Allowed actions here: PUSH, PREP, COOL_TYRES/);
  assert.doesNotMatch(prompt, /Allowed actions here:.*STAY_IN/);
});

test("quali: STAY IN in the garage stays allowed", () => {
  const { advice, violations } = validateQualiAdvice(
    {
      action: "STAY_IN",
      inMinutes: 0,
      compound: "Current",
      explanation: "cut is safe",
      confidence: "high",
    },
    { ...q2OnTrackState, driverStatus: 0 }
  );
  assert.deepEqual(violations, []);
  assert.equal(advice.action, "STAY_IN");
});

test("quali: PUSH in the garage is rejected", () => {
  const { advice, violations } = validateQualiAdvice(
    {
      action: "PUSH",
      inMinutes: 0,
      compound: "Current",
      explanation: "go now",
      confidence: "high",
    },
    { ...q2OnTrackState, driverStatus: 0 }
  );
  assert.ok(violations.includes("track-advice-while-in-garage"));
  assert.equal(advice.action, "STAY_IN");
});

test("quali: flying lap with traffic, ABORT_RUN allowed, PUSH allowed", () => {
  const flying = {
    ...q2OnTrackState,
    driverStatus: 1,
    sector: 1,
    carsOnFlyingLap: 6,
  };
  for (const action of ["ABORT_RUN", "PUSH", "COOL_TYRES"]) {
    const { advice, violations } = validateQualiAdvice(
      {
        action,
        inMinutes: 3, // stray number: clamped, not rejected
        compound: "Current",
        explanation: "traffic ahead",
        confidence: "medium",
      },
      flying
    );
    assert.deepEqual(violations, []);
    assert.equal(advice.action, action);
    assert.equal(advice.inMinutes, 0);
  }
});

test("quali: invalid lap -> PUSH rejected, ABORT_RUN fallback", () => {
  const invalid = {
    ...q2OnTrackState,
    driverStatus: 1,
    currentLapInvalid: true,
  };
  const pushed = validateQualiAdvice(
    {
      action: "PUSH",
      inMinutes: 0,
      compound: "Current",
      explanation: "push now",
      confidence: "high",
    },
    invalid
  );
  assert.ok(pushed.violations.includes("push-on-invalid-lap"));
  assert.equal(pushed.advice.action, "ABORT_RUN");

  const stayed = validateQualiAdvice(
    {
      action: "WAIT",
      inMinutes: 2,
      compound: "Current",
      explanation: "wait for gap",
      confidence: "medium",
    },
    invalid
  );
  assert.equal(stayed.advice.action, "ABORT_RUN");
});

test("regression: lap 1/18 fresh hards, model says no stops -> mandatory stop planned", () => {
  // Rig screenshot 2026-12-20: NO MORE STOPS in a GP race with no stop
  // made and one compound used. A compound-change stop is still owed.
  const state = {
    ...baseState,
    currentLap: 1,
    totalLaps: 18,
    visualTyreCompound: "Hard",
    tireAgeLaps: 0,
    tireWearLF: 0,
    tireWearRF: 0,
    tireWearLR: 0,
    tireWearRR: 0,
    pitStopWindowIdealLap: 10,
    availableTires: [
      {
        visualCompound: "Medium",
        actualCompound: "C3",
        wear: 0,
        usableLife: 20,
      },
    ],
  };
  const { plan, violations, context } = validateRacePlan(
    {
      lapToBox: 0,
      newTires: "Hard",
      explanation: "no stop needed",
      confidence: "high",
    },
    state
  );
  assert.equal(context.mandatoryStopPending, true);
  assert.ok(violations.includes("no-stop-but-mandatory-stop-pending"));
  assert.equal(plan.lapToBox, 10);
  assert.equal(plan.newTires, "Medium");
  // After a stop, no-more-stops is legitimate again.
  const done = validateRacePlan(
    {
      lapToBox: 0,
      newTires: "Medium",
      explanation: "done",
      confidence: "high",
    },
    { ...state, numPitStopsTaken: 1, currentLap: 12 }
  );
  assert.deepEqual(done.violations, []);
  assert.equal(done.plan.lapToBox, 0);
});

test("damage + no-stop plan gets a consistent explanation", () => {
  const { plan } = validateRacePlan(
    {
      lapToBox: 0,
      newTires: "Medium",
      explanation: "no stop needed",
      confidence: "high",
    },
    {
      ...baseState,
      numPitStopsTaken: 1,
      carDamage: ["Front Right Wing: 25"],
    }
  );
  assert.match(plan.explanation, /damage noted/);
});

// Sam's rig screenshot, 2026-12-23: formation lap, LAP 1/15, already on
// inters, 77% rain in 5 min. Strategy said BOX THIS LAP to Wet before
// the race had started. Pre-start only a plan may stand.
const formationRainState = {
  ...baseState,
  racePhase: "formation",
  currentLap: 1,
  totalLaps: 15,
  playerPosition: 6,
  gridPosition: 6,
  visualTyreCompound: "Inter",
  actualTyreCompound: "Inter",
  tireAgeLaps: 0,
  tireWearLF: 0,
  tireWearRF: 0,
  tireWearLR: 0,
  tireWearRR: 0,
  lapTimeHistory: [90],
  lastLapTime: 90,
  bestLapTime: 90,
  availableTires: [
    { visualCompound: "Wet", actualCompound: "Wet", wear: 0, usableLife: 20 },
    {
      visualCompound: "Inter",
      actualCompound: "Inter",
      wear: 0,
      usableLife: 20,
    },
  ],
  weather: "Overcast",
  weatherForecast: [
    { TimeOffsetMinutes: 5, Weather: "Light Rain", RainPercentage: 77 },
  ],
  safetyCarStatus: "Formation Lap",
};

test("regression: formation lap rain -> plan, never BOX THIS LAP", () => {
  const { plan, violations } = validateRacePlan(
    {
      lapToBox: 1,
      newTires: "Wet",
      explanation: "rain imminent",
      confidence: "high",
    },
    formationRainState
  );
  assert.ok(violations.includes("box-call-before-lights-out"));
  assert.ok(plan.lapToBox >= 2, `planned lap ${plan.lapToBox}`);
  assert.match(plan.explanation, /plan only before lights out/);
  assert.match(plan.explanation, /rain imminent/);
});

test("counterexample: same rain call while racing is allowed", () => {
  const { plan, violations } = validateRacePlan(
    {
      lapToBox: 1,
      newTires: "Wet",
      explanation: "rain imminent",
      confidence: "high",
    },
    { ...formationRainState, racePhase: "racing", currentLap: 1 }
  );
  assert.deepEqual(violations, []);
  assert.equal(plan.lapToBox, 1);
});

test("pre-start future plan stays a plan untouched", () => {
  const { plan, violations } = validateRacePlan(
    {
      lapToBox: 8,
      newTires: "Wet",
      explanation: "rain later",
      confidence: "medium",
    },
    formationRainState
  );
  assert.deepEqual(violations, []);
  assert.equal(plan.lapToBox, 8);
});

// Sam's rig scenario 2026-12-23: front-wing damage, strategy correctly
// said box, but the reasoning was "for the undercut" — computed with
// the plain 22s pit loss a wing change cannot deliver.
test("repair stop: undercut claim replaced by damage reason, stop kept", () => {
  const state = {
    ...baseState,
    carDamage: ["Front Left Wing: 60", "Front Right Wing: 45"],
  };
  const { plan, violations, context } = validateRacePlan(
    {
      lapToBox: 10,
      newTires: "Hard",
      explanation: "box for the undercut",
      confidence: "high",
    },
    state
  );
  assert.equal(context.repairStop.needed, true);
  assert.equal(context.effectivePitLossSeconds, 30);
  assert.equal(plan.lapToBox, 10);
  assert.equal(plan.explanation, "damage repair stop");
  assert.deepEqual(violations, ["undercut-claim-on-repair-stop"]);
});

test("counterexample: no damage, undercut claim stays allowed", () => {
  const { plan, violations, context } = validateRacePlan(
    {
      lapToBox: 10,
      newTires: "Hard",
      explanation: "undercut ahead",
      confidence: "high",
    },
    baseState
  );
  assert.equal(context.repairStop.needed, false);
  assert.equal(context.effectivePitLossSeconds, 22);
  assert.equal(plan.explanation, "undercut ahead");
  assert.deepEqual(violations, []);
});

test("light wing damage below repair threshold: plain pit loss stands", () => {
  const state = { ...baseState, carDamage: ["Front Left Wing: 5"] };
  const { plan, violations, context } = validateRacePlan(
    {
      lapToBox: 10,
      newTires: "Hard",
      explanation: "undercut ahead",
      confidence: "medium",
    },
    state
  );
  assert.equal(context.repairStop.needed, false);
  assert.equal(context.effectivePitLossSeconds, 22);
  assert.equal(plan.explanation, "undercut ahead");
  assert.deepEqual(violations, []);
});

test("quali abort guardrail: flying lap 26s left", () => {
  const { advice, violations } = validateQualiAdvice(
    { action: "ABORT_RUN", compound: "Current", inMinutes: 0, confidence: "high", explanation: "insufficient time for out+lap" },
    { driverStatus: 1, currentLapInvalid: false, sessionTimeLeft: 26, bestLapTime: 78.18, sessionProfile: sessionProfileForTypeId(5) }
  );
  assert.ok(violations.includes("abort-valid-flying-lap"));
  assert.equal(advice.action, "PUSH");
  assert.match(advice.explanation, /finish the lap/i);
});

test("quali abort guardrail: invalid flying lap may abort", () => {
  const { advice, violations } = validateQualiAdvice(
    { action: "ABORT_RUN", compound: "Current", inMinutes: 0, confidence: "high", explanation: "lap invalid" },
    { driverStatus: 1, currentLapInvalid: true, sessionTimeLeft: 26, sessionProfile: sessionProfileForTypeId(5) }
  );
  assert.equal(violations.includes("abort-valid-flying-lap"), false);
  assert.equal(advice.action, "ABORT_RUN");
});

test("quali in-lap rain: PUSH rejected, BOX with session assessment (Sam rig)", () => {
  // 4:22 left, P3 1:29.625, cut P10 1:31.457 (-1.832 IN),
  // 73% rain in 5 min, clear in-lap. Dash said PUSH finish the lap.
  const grid = [88.9, 89.2, 89.625, 90.1, 90.4, 90.8, 91.0, 91.2, 91.35, 91.457, 92.0];
  const sam = {
    sessionProfile: sessionProfileForTypeId(6), // Q2, cut P10
    sessionTimeLeft: 262,
    playerPosition: 3,
    bestLapTime: 89.625,
    gridBestLapTimes: grid,
    driverStatus: 2, // in lap
    pitStatus: "none",
    pitStatusCode: 0,
    currentLapInvalid: false,
    sector: 1,
    weatherForecast: [{ TimeOffsetMinutes: 5, Weather: "Light Rain", RainPercentage: 73 }],
    availableTires: [{ visualCompound: "Medium", actualCompound: "C4", wear: 5, usableLife: 5 }],
  };
  const { advice, violations } = validateQualiAdvice(
    { action: "PUSH", compound: "Current", inMinutes: 0, confidence: "high", explanation: "finish the lap — started before the flag, it counts" },
    sam
  );
  assert.ok(violations.includes("push-not-flying-lap"));
  assert.equal(advice.action, "BOX_THIS_LAP");
  assert.match(advice.explanation, /P3 safe inside the cut, rain worsening, no more dry runs/);

  // Same lap mislabelled flying by driverStatus but running at
  // cooldown pace: lap-kind refinement still catches it.
  const mislabelled = {
    ...sam,
    driverStatus: 1,
    trackLength: 5000,
    lapDistance: 3000,
    currentLapTimeMs: 75000, // expected ~53.8s at best pace
  };
  assert.equal(deriveQualiContext(mislabelled).lapType, "in");
  const again = validateQualiAdvice(
    { action: "PUSH", compound: "Current", inMinutes: 0, confidence: "high", explanation: "push" },
    mislabelled
  );
  assert.equal(again.advice.action, "BOX_THIS_LAP");

  // Genuine flying lap at pace: PUSH still allowed.
  const flying = { ...mislabelled, currentLapTimeMs: 53500, weatherForecast: [] };
  assert.equal(deriveQualiContext(flying).lapType, "flying");
  const ok = validateQualiAdvice(
    { action: "PUSH", compound: "Current", inMinutes: 0, confidence: "high", explanation: "push" },
    flying
  );
  assert.deepEqual(ok.violations, []);
  assert.equal(ok.advice.action, "PUSH");
});
