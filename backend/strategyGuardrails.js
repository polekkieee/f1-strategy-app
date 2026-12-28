// strategyGuardrails.js
// Deterministic context + post-validation around the strategy AI.
//
// The model advises; this module decides what is physically/reglementarily
// plausible. It exists because of a real failure: in a 6-lap sprint on
// 1-lap-old softs with a 22% rain chance in 5 minutes, the AI advised
// "BOX THIS LAP" for Mediums because of rain. Five errors at once (sprint
// has no mandatory stop, rain likely after the finish, a chance read as a
// certainty, a slick as a rain answer, fresh tyres). Prompt wording alone
// cannot prevent that class of answer, so every AI plan is validated here
// and replaced by a safe stay-out fallback when it breaks a hard rule.
//
// All thresholds live in STRATEGY_GUARDRAIL_CONFIG so they can be tuned in
// one place; the scenario tests in test/strategyGuardrails.test.js are the
// safety net when turning those knobs.

import { computeQualiCut } from "./sessionProfile.js";

export const STRATEGY_GUARDRAIL_CONFIG = {
  // UDP has no sprint-race session id (a sprint arrives as a normal Race
  // session), so "sprint / short race" is a heuristic on total laps:
  // game sprints are a handful of laps, a 25% race is already well above
  // this. In such races a stop costs ~pit loss and can never be earned
  // back, and there is no mandatory stop to serve.
  sprintMaxTotalLaps: 10,
  // A forecast percentage is a probability, not a promise. Only at or
  // above this chance (and before the estimated finish) does rain justify
  // a crossover stop to Inter/Wet.
  rainCrossoverChancePercent: 60,
  // Boxing for rain much earlier than this before it arrives just burns
  // the wet tyre on a dry track.
  rainCrossoverWindowMinutes: 10,
  // "Fresh" tyres: an immediate stop on these needs another reason
  // (damage or a real rain crossover). A *planned* future stop is fine.
  freshTyreMaxAgeLaps: 3,
  freshTyreMaxWearPercent: 15,
  // Assumption, not measured telemetry: typical pit-lane time loss.
  // Only used to give the model the cost of a stop in context.
  assumedPitLossSeconds: 22,
  // A stop that also replaces the front wing takes materially longer
  // than a tyre-only stop. Assumption, not measured: a wing change
  // adds roughly this many seconds on top of the normal pit loss
  // (real stops run 5-10s longer; the game animation is in that
  // range). Later measurable from real stops like the circuit
  // constants. Rig 2026-12-23: strategy said box with wing damage
  // "for the undercut" because every calculation used the plain 22s.
  wingRepairExtraSeconds: 8,
  // Below this front-wing damage percent a stop would not replace the
  // wing (a scratch is not a repair stop), so the plain pit loss
  // stands and an undercut claim stays possible.
  wingRepairMinDamagePercent: 10,
};

// The only damage a pit stop can actually repair in the game is the
// front wing; floor/diffuser/rear-wing damage rides along to the flag.
const REPAIRABLE_COMPONENTS = new Set(["front left wing", "front right wing"]);

/**
 * Would a stop now also be a repair stop? Deterministic from the
 * damage entries ("Front Left Wing: 40") and the config threshold.
 */
export function deriveRepairStop(state, config = STRATEGY_GUARDRAIL_CONFIG) {
  const components = (state?.carDamage ?? [])
    .map((entry) => {
      const match = String(entry).match(/^(.+?):\s*(\d+(?:\.\d+)?)\s*$/);
      return match
        ? { component: match[1].trim(), percent: Number(match[2]) }
        : null;
    })
    .filter(
      (e) =>
        e !== null &&
        REPAIRABLE_COMPONENTS.has(e.component.toLowerCase()) &&
        e.percent >= config.wingRepairMinDamagePercent
    );
  const needed = components.length > 0;
  return {
    needed,
    components,
    extraSeconds: needed ? config.wingRepairExtraSeconds : 0,
  };
}

const SLICK_COMPOUNDS = new Set(["Soft", "Medium", "Hard"]);
const WET_COMPOUNDS = new Set(["Inter", "Wet"]);
const ALL_COMPOUNDS = new Set([...SLICK_COMPOUNDS, ...WET_COMPOUNDS]);

const finiteOrNull = (value) =>
  Number.isFinite(value) && value > 0 ? value : null;

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Everything the AI (and the validator) needs, derived deterministically
 * from real state. Unknowns stay null instead of being invented.
 */
export function deriveRaceContext(state, config = STRATEGY_GUARDRAIL_CONFIG) {
  const s = state ?? {};
  const totalLaps = finiteOrNull(s.totalLaps);
  const currentLap = finiteOrNull(s.currentLap);
  const lapsRemaining =
    totalLaps !== null && currentLap !== null
      ? Math.max(0, totalLaps - currentLap)
      : null;

  const recentLaps = (s.lapTimeHistory ?? []).filter((t) => t > 0);
  const estimatedLapSeconds =
    median(recentLaps.slice(-5)) ??
    finiteOrNull(s.lastLapTime) ??
    finiteOrNull(s.bestLapTime);
  const estimatedMinutesRemaining =
    lapsRemaining !== null && estimatedLapSeconds !== null
      ? (lapsRemaining * estimatedLapSeconds) / 60
      : null;

  // Forecast aligned to the remaining race time: rain after the estimated
  // finish is not a reason to stop.
  const forecast = [...(s.weatherForecast ?? [])]
    .filter((f) => Number.isFinite(f?.TimeOffsetMinutes))
    .sort((a, b) => a.TimeOffsetMinutes - b.TimeOffsetMinutes)
    .map((f) => ({
      offsetMinutes: f.TimeOffsetMinutes,
      weather: f.Weather ?? "unknown",
      rainPercentage: Number.isFinite(f.RainPercentage)
        ? f.RainPercentage
        : null,
      beforeFinish:
        estimatedMinutesRemaining === null
          ? null
          : f.TimeOffsetMinutes <= estimatedMinutesRemaining,
    }));
  const rainBeforeFinish = forecast.filter(
    (f) => f.beforeFinish === true && f.rainPercentage !== null
  );
  const maxRainChanceBeforeFinish = rainBeforeFinish.length
    ? Math.max(...rainBeforeFinish.map((f) => f.rainPercentage))
    : null;
  const firstHighRain =
    rainBeforeFinish.find(
      (f) => f.rainPercentage >= config.rainCrossoverChancePercent
    ) ?? null;

  const wearValues = [
    s.tireWearLF,
    s.tireWearRF,
    s.tireWearLR,
    s.tireWearRR,
  ].filter((w) => Number.isFinite(w));
  const worstTyreWearPercent = wearValues.length
    ? Math.max(...wearValues)
    : null;
  const tyreAgeLaps = Number.isFinite(s.tireAgeLaps) ? s.tireAgeLaps : null;
  const tyresFresh =
    tyreAgeLaps !== null &&
    worstTyreWearPercent !== null &&
    tyreAgeLaps <= config.freshTyreMaxAgeLaps &&
    worstTyreWearPercent <= config.freshTyreMaxWearPercent;

  // Pace drop: recent laps versus the best lap, only with real data.
  const bestLapSeconds = finiteOrNull(s.bestLapTime);
  const recentAverage =
    recentLaps.length >= 2
      ? recentLaps.slice(-3).reduce((a, b) => a + b, 0) /
        Math.min(3, recentLaps.length)
      : null;
  const paceDropSecondsPerLap =
    recentAverage !== null && bestLapSeconds !== null
      ? recentAverage - bestLapSeconds
      : null;

  const availableCompounds = [
    ...new Set(
      (s.availableTires ?? [])
        .filter((t) => !t?.fitted) // fitted set is not a pit option
        .map((t) => t?.visualCompound)
        .filter((name) => ALL_COMPOUNDS.has(name))
    ),
  ];

  const weatherNow = String(s.weather ?? "");
  const wetNow = /rain|storm|wet/i.test(weatherNow);
  const safetyCarActive = /safety car/i.test(String(s.safetyCarStatus ?? ""))
    ? !/no safety car|formation/i.test(String(s.safetyCarStatus ?? ""))
    : false;
  const repairStop = deriveRepairStop(s, config);

  return {
    family: s.sessionProfile?.family ?? "race",
    racePhase: s.racePhase ?? null,
    isPreStart: ["grid", "formation", "lights"].includes(s.racePhase),
    // Heuristic, honestly labelled: UDP cannot tell a sprint from a short
    // race, and for strategy they behave the same (no mandatory stop).
    isShortRace: totalLaps !== null && totalLaps <= config.sprintMaxTotalLaps,
    totalLaps,
    currentLap,
    lapsRemaining,
    estimatedLapSeconds,
    estimatedMinutesRemaining,
    forecast,
    maxRainChanceBeforeFinish,
    firstHighRainOffsetMinutes: firstHighRain?.offsetMinutes ?? null,
    rainCrossoverLikely: wetNow || firstHighRain !== null,
    wetNow,
    worstTyreWearPercent,
    tyreAgeLaps,
    tyresFresh,
    paceDropSecondsPerLap,
    availableCompounds,
    stopsMade: Number.isFinite(s.numPitStopsTaken) ? s.numPitStopsTaken : null,
    // Standard (non-sprint) dry race, no stop made yet: a stop with a
    // compound change is still owed. "No more stops" is then simply
    // wrong (rig screenshot 2026-12-20: lap 1/18, fresh hards, plan said
    // NO MORE STOPS). Wet races are exempt from the compound rule.
    mandatoryStopPending:
      totalLaps !== null &&
      totalLaps > config.sprintMaxTotalLaps &&
      (s.numPitStopsTaken ?? 0) === 0 &&
      !wetNow,
    currentCompound: ALL_COMPOUNDS.has(s.visualTyreCompound)
      ? s.visualTyreCompound
      : null,
    pitWindowIdealLap: finiteOrNull(s.pitStopWindowIdealLap),
    hasDamage: (s.carDamage ?? []).length > 0,
    safetyCarActive,
    assumedPitLossSeconds: config.assumedPitLossSeconds,
    // Repair stop: repairable front-wing damage above the threshold
    // makes any stop longer. Every pit-loss calculation (damage
    // break-even, rejoin slot, undercut window) must use the
    // effective loss, or it promises an undercut a wing change
    // cannot deliver.
    repairStop,
    effectivePitLossSeconds:
      config.assumedPitLossSeconds + repairStop.extraSeconds,
  };
}

function stayOutFallback(state, explanation) {
  const current = state?.visualTyreCompound;
  return {
    lapToBox: 0,
    newTires: ALL_COMPOUNDS.has(current) ? current : "Medium",
    explanation,
    confidence: "medium",
  };
}

/**
 * Deterministic plan when a mandatory stop is still owed but the model
 * said "no more stops" (or a rejected plan needs a fallback): stay out
 * for now, stop at the game's ideal window lap (or mid-race) onto a
 * different slick compound that is actually available.
 */
function mandatoryStopFallback(state, context) {
  const current = context.currentCompound;
  const candidates = ["Medium", "Hard", "Soft"].filter(
    (c) =>
      c !== current &&
      (context.availableCompounds.length === 0 ||
        context.availableCompounds.includes(c))
  );
  const newTires = candidates[0] ?? (current === "Hard" ? "Medium" : "Hard");
  const currentLap = context.currentLap ?? 1;
  const totalLaps = context.totalLaps ?? currentLap + 10;
  const ideal = context.pitWindowIdealLap;
  const lapToBox = Math.min(
    totalLaps - 1 > currentLap ? totalLaps - 1 : totalLaps,
    Math.max(
      currentLap + 2,
      ideal !== null && ideal > currentLap
        ? ideal
        : Math.round((currentLap + totalLaps) / 2)
    )
  );
  return {
    lapToBox,
    newTires,
    explanation: "mandatory stop still to make",
    confidence: "medium",
  };
}

/**
 * Validate an AI race plan against hard rules. Returns the plan to show:
 * the original when it is plausible, otherwise a deterministic stay-out
 * fallback. The rejected plan is never returned for display; violations
 * are reported for logging/tests.
 */
export function validateRacePlan(
  plan,
  state,
  config = STRATEGY_GUARDRAIL_CONFIG
) {
  const context = deriveRaceContext(state, config);
  if (!plan) {
    return { plan, violations: [], context };
  }
  if (plan.lapToBox === 0) {
    if (context.mandatoryStopPending) {
      return {
        plan: mandatoryStopFallback(state, context),
        violations: ["no-stop-but-mandatory-stop-pending"],
        context,
      };
    }
    // Damage + "no stop needed" reads as a contradiction next to a
    // DAMAGE RECEIVED trigger reason; name the damage in the call.
    if (
      context.hasDamage &&
      /no stop needed/i.test(String(plan.explanation ?? ""))
    ) {
      return {
        plan: { ...plan, explanation: "damage noted, stay out and monitor" },
        violations: [],
        context,
      };
    }
    return { plan, violations: [], context };
  }

  // lapToBox must land inside the remaining race; clamp rather than
  // reject, a stop one lap past the flag is a rounding error, not nonsense.
  let lapToBox = plan.lapToBox;
  if (context.currentLap !== null) {
    lapToBox = Math.max(lapToBox, context.currentLap);
  }
  if (context.totalLaps !== null) {
    lapToBox = Math.min(lapToBox, context.totalLaps);
  }
  // A repair stop is never an undercut: the wing change makes the
  // stop longer than the plain pit loss every undercut window is
  // computed with (rig 2026-12-23: box with wing damage "for the
  // undercut"). The stop itself may be right, so keep it and replace
  // only the reasoning with the damage reason.
  const softViolations = [];
  let explanation = plan.explanation;
  if (
    context.repairStop.needed &&
    /undercut/i.test(String(explanation ?? ""))
  ) {
    explanation = "damage repair stop";
    softViolations.push("undercut-claim-on-repair-stop");
  }
  const corrected = { ...plan, lapToBox, explanation };

  const violations = [];
  // Before lights out there is no lap to box on: an immediate box call
  // (rig 2026-12-23: formation lap, rain coming, already on inters ->
  // "BOX THIS LAP" to Wet) becomes a plan for after the start. Rain
  // stays as context in the explanation, never as a pre-start order.
  if (context.isPreStart && lapToBox <= Math.max(context.currentLap ?? 1, 1)) {
    const plannedLap = Math.min(
      context.totalLaps ?? lapToBox + 1,
      Math.max(2, (context.currentLap ?? 1) + 1)
    );
    return {
      plan: {
        ...corrected,
        lapToBox: plannedLap,
        explanation: `plan only before lights out${
          explanation ? `: ${explanation}` : ""
        }`,
      },
      violations: ["box-call-before-lights-out", ...softViolations],
      context,
    };
  }
  const immediate =
    context.currentLap === null || lapToBox <= context.currentLap + 1;
  const wetPlan = WET_COMPOUNDS.has(plan.newTires);
  const slickPlan = SLICK_COMPOUNDS.has(plan.newTires);
  const explanationMentionsRain = /rain|wet|inter|storm|shower/i.test(
    String(plan.explanation ?? "")
  );
  const minutesUntilBox =
    context.currentLap !== null && context.estimatedLapSeconds !== null
      ? ((lapToBox - context.currentLap) * context.estimatedLapSeconds) / 60
      : null;
  const rainTooFarAfterBox =
    context.firstHighRainOffsetMinutes !== null &&
    minutesUntilBox !== null &&
    context.firstHighRainOffsetMinutes - minutesUntilBox >
      config.rainCrossoverWindowMinutes;
  const realCrossover =
    wetPlan && context.rainCrossoverLikely && !rainTooFarAfterBox;
  const stopJustified = context.hasDamage || realCrossover;

  // Compound must exist in the available sets (when sets are known).
  if (
    context.availableCompounds.length > 0 &&
    !context.availableCompounds.includes(plan.newTires)
  ) {
    violations.push("compound-not-available");
  }

  // A slick is never the answer to rain.
  if (slickPlan && explanationMentionsRain) {
    violations.push("slick-as-rain-answer");
  }
  if (
    slickPlan &&
    immediate &&
    context.rainCrossoverLikely &&
    !context.wetNow
  ) {
    violations.push("slick-into-coming-rain");
  }

  // A wet tyre needs rain that actually arrives before the finish, at a
  // real probability, roughly when the stop happens.
  if (wetPlan && !context.rainCrossoverLikely) {
    violations.push("wet-tyre-without-rain-before-finish");
  }
  if (wetPlan && rainTooFarAfterBox && !context.wetNow) {
    violations.push("wet-tyre-far-before-rain");
  }

  // Sprint / short race: no stop unless damage or a real crossover.
  if (context.isShortRace && !stopJustified) {
    violations.push("stop-in-short-race");
  }

  // Immediate stop on fresh tyres needs another reason. A planned future
  // stop (lapToBox well ahead) is normal strategy and stays allowed.
  if (immediate && context.tyresFresh && !stopJustified) {
    violations.push("stop-on-fresh-tyres");
  }

  if (violations.length === 0) {
    return { plan: corrected, violations: softViolations, context };
  }
  return {
    plan: context.mandatoryStopPending
      ? mandatoryStopFallback(state, context)
      : stayOutFallback(
          state,
          context.hasDamage
            ? "stay out, monitor damage"
            : "stay out, no stop needed"
        ),
    violations: [...violations, ...softViolations],
    context,
  };
}

// --- Qualifying driver state ---------------------------------------------
// Second real failure (Sam, Q2, 2026-12-20): already on track starting a
// lap, the AI advised STAY IN. The prompt mentioned driverStatus, but the
// schema only knew garage actions (OUT_NOW/WAIT/FINAL_RUN/STAY_IN), so the
// model had no truthful answer available, and the validator only checked
// the compound. Fix: derive the driver state deterministically, give the
// model actions that fit that state, and reject advice that does not.

export const QUALI_GARAGE_ACTIONS = ["OUT_NOW", "WAIT", "FINAL_RUN", "STAY_IN"];
export const QUALI_TRACK_ACTIONS = [
  "PUSH",
  "PREP",
  "COOL_TYRES",
  "ABORT_RUN",
  "BOX_THIS_LAP",
];

// m_driverStatus (LapData): 0 garage, 1 flying, 2 in, 3 out, 4 on track.
const LAP_TYPE_BY_DRIVER_STATUS = {
  0: "garage",
  1: "flying",
  2: "in",
  3: "out",
  4: "on-track",
};

/**
 * Where the driver physically is and what lap they are on, from real
 * telemetry only. Unknown stays unknown (null / "unknown") instead of
 * being guessed: without LapData we cannot claim garage or track.
 */
export function deriveQualiContext(state) {
  const s = state ?? {};
  const driverStatus = Number.isInteger(s.driverStatus) ? s.driverStatus : -1;
  let lapType = LAP_TYPE_BY_DRIVER_STATUS[driverStatus] ?? "unknown";
  // Lap-kind refinement (Sam rig 2026-12-28: PUSH on a clear in-lap,
  // 4:22 left, rain worsening). driverStatus alone can lag the
  // driver's intent: a "flying" lap running far off push pace at
  // this lap distance is a cooldown/in-lap, not a push lap. Compare
  // elapsed lap time with the distance-expected time at best pace.
  if (
    (lapType === "flying" || lapType === "on-track") &&
    Number.isFinite(s.bestLapTime) && s.bestLapTime > 0 &&
    Number.isFinite(s.trackLength) && s.trackLength > 0 &&
    Number.isFinite(s.lapDistance) && s.lapDistance > s.trackLength * 0.15 &&
    Number.isFinite(s.currentLapTimeMs) && s.currentLapTimeMs > 0
  ) {
    const expectedSeconds = (s.lapDistance / s.trackLength) * s.bestLapTime;
    const elapsedSeconds = s.currentLapTimeMs / 1000;
    if (elapsedSeconds > expectedSeconds + Math.max(4, expectedSeconds * 0.12)) {
      lapType = "in";
    }
  }
  const inPitLane =
    (Number.isInteger(s.pitStatusCode) && s.pitStatusCode > 0) ||
    s.pitStatus === "pitting";
  const location =
    driverStatus === 0
      ? "garage"
      : driverStatus >= 1 && driverStatus <= 4
        ? "track"
        : inPitLane
          ? "pit-lane"
          : "unknown";
  const currentLapValid =
    s.currentLapInvalid === true || s.currentLapInvalid === 1
      ? false
      : s.currentLapInvalid === false || s.currentLapInvalid === 0
        ? true
        : null;
  const sector =
    Number.isInteger(s.sector) && s.sector >= 0 && s.sector <= 2
      ? s.sector + 1
      : null;
  const allowedActions =
    location === "garage"
      ? QUALI_GARAGE_ACTIONS
      : location === "track" || location === "pit-lane"
        ? QUALI_TRACK_ACTIONS
        : [...QUALI_GARAGE_ACTIONS, ...QUALI_TRACK_ACTIONS];
  return {
    location,
    lapType,
    inPitLane,
    currentLapValid,
    sector,
    timeLeftSeconds:
      Number.isFinite(s.sessionTimeLeft) && s.sessionTimeLeft > 0
        ? s.sessionTimeLeft
        : null,
    cut: computeQualiCut(s),
    position: Number.isInteger(s.playerPosition) && s.playerPosition > 0
      ? s.playerPosition
      : null,
    rain: (s.weatherForecast ?? [])
      .filter((f) => (f?.RainPercentage ?? 0) >= 30 && (f?.TimeOffsetMinutes ?? 99) <= 10)
      .sort((a, b) => a.TimeOffsetMinutes - b.TimeOffsetMinutes)[0] ?? null,
    carsOnFlyingLap: Number.isFinite(s.carsOnFlyingLap)
      ? s.carsOnFlyingLap
      : null,
    allowedActions,
  };
}

/** Deterministic advice that fits the driver state, used as fallback. */
export function qualiFallbackAdvice(context) {
  const base = { inMinutes: 0, compound: "Current", confidence: "medium" };
  if (context.location === "garage") {
    return { ...base, action: "STAY_IN", explanation: "stay in for now" };
  }
  if (context.location === "pit-lane") {
    return {
      ...base,
      action: "BOX_THIS_LAP",
      explanation: "already in pit lane",
    };
  }
  if (context.location === "track") {
    if (context.currentLapValid === false && context.lapType !== "in") {
      return {
        ...base,
        action: "ABORT_RUN",
        explanation: "lap invalid, abort run",
      };
    }
    switch (context.lapType) {
      case "flying":
        return { ...base, action: "PUSH", explanation: "finish the lap — started before the flag, it counts" };
      case "out":
        return { ...base, action: "PREP", explanation: "out lap, prep tyres" };
      case "in": {
        // In-lap verdict is a session assessment, not a push call:
        // where we stand, what the weather does to the rest.
        if (context.rain && context.cut?.insideCut === true) {
          return {
            ...base,
            action: "BOX_THIS_LAP",
            explanation: `in lap — ${context.position ? `P${context.position} ` : ""}safe inside the cut, rain worsening, no more dry runs`,
          };
        }
        if (context.rain) {
          return {
            ...base,
            action: "BOX_THIS_LAP",
            explanation: "in lap — box, rain worsening",
          };
        }
        return {
          ...base,
          action: "BOX_THIS_LAP",
          explanation: "in lap, box this lap",
        };
      }
      default:
        return {
          ...base,
          action: "COOL_TYRES",
          explanation: "on track, cool tyres",
        };
    }
  }
  return {
    ...base,
    action: "WAIT",
    explanation: "driver state unknown",
    confidence: "low",
  };
}

/**
 * Validate quali advice against the driver state and available compounds.
 * Advice that does not fit where the driver is (STAY_IN on track, PUSH in
 * the garage) is replaced by a state-fitting deterministic fallback and
 * never shown. When the state is unknown, no action is rejected on state
 * grounds — we do not invent a location to validate against.
 */
export function validateQualiAdvice(advice, state) {
  const context = deriveQualiContext(state);
  if (!advice) return { advice, violations: [], context };

  const violations = [];
  if (!context.allowedActions.includes(advice.action)) {
    violations.push(
      context.location === "track" || context.location === "pit-lane"
        ? "garage-advice-while-on-track"
        : "track-advice-while-in-garage"
    );
  }
  // Aborting a valid flying lap for "insufficient time for out+lap"
  // is garage logic applied mid-lap (Sam rig 2026-12-28: ABORT RUN
  // with 0:26 left while already on the flying lap). A lap started
  // before the flag counts; finish it. ABORT stays legal on an
  // invalid lap or an out lap that cannot reach the line in time.
  const lapSeconds =
    Number.isFinite(state?.bestLapTime) && state.bestLapTime > 0
      ? state.bestLapTime
      : 60;
  if (
    advice.action === "ABORT_RUN" &&
    context.lapType === "flying" &&
    context.currentLapValid !== false &&
    context.timeLeftSeconds !== null &&
    context.timeLeftSeconds < lapSeconds
  ) {
    violations.push("abort-valid-flying-lap");
  }
  // Pushing a lap that is already invalidated can never set a time.
  if (
    advice.action === "PUSH" &&
    context.location === "track" &&
    context.currentLapValid === false
  ) {
    violations.push("push-on-invalid-lap");
  }
  // PUSH only exists on an actual flying lap (Sam rig 2026-12-28:
  // PUSH "finish the lap" on a clear in-lap in worsening rain).
  // In/out/cooldown laps get their state-fitting fallback instead.
  if (
    advice.action === "PUSH" &&
    context.location === "track" &&
    context.lapType !== "flying"
  ) {
    violations.push("push-not-flying-lap");
  }
  if (advice.compound !== "Current") {
    const { availableCompounds } = deriveRaceContext(state);
    if (
      availableCompounds.length > 0 &&
      !availableCompounds.includes(advice.compound)
    ) {
      violations.push("compound-not-available");
    }
  }

  if (violations.length > 0) {
    const fallback = qualiFallbackAdvice(context);
    if (violations.includes("compound-not-available")) {
      fallback.explanation =
        context.location === "garage"
          ? "compound not available"
          : fallback.explanation;
      fallback.confidence = "low";
    }
    return { advice: fallback, violations, context };
  }
  // inMinutes only means something for WAIT / FINAL_RUN; clamp the rest
  // instead of rejecting an otherwise truthful call over a stray number.
  const corrected =
    advice.action === "WAIT" || advice.action === "FINAL_RUN"
      ? advice
      : { ...advice, inMinutes: 0 };
  return { advice: corrected, violations, context };
}
