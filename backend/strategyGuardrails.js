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
};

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
        .map((t) => t?.visualCompound)
        .filter((name) => ALL_COMPOUNDS.has(name))
    ),
  ];

  const weatherNow = String(s.weather ?? "");
  const wetNow = /rain|storm|wet/i.test(weatherNow);
  const safetyCarActive = /safety car/i.test(String(s.safetyCarStatus ?? ""))
    ? !/no safety car|formation/i.test(String(s.safetyCarStatus ?? ""))
    : false;

  return {
    family: s.sessionProfile?.family ?? "race",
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
    hasDamage: (s.carDamage ?? []).length > 0,
    safetyCarActive,
    assumedPitLossSeconds: config.assumedPitLossSeconds,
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
  if (!plan || plan.lapToBox === 0) {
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
  const corrected = { ...plan, lapToBox };

  const violations = [];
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
    return { plan: corrected, violations, context };
  }
  return {
    plan: stayOutFallback(
      state,
      context.hasDamage
        ? "stay out, monitor damage"
        : "stay out, no stop needed"
    ),
    violations,
    context,
  };
}

/**
 * Qualifying shares one failure class with race: advising a compound that
 * is not in the available sets. Everything else about run timing stays
 * the model's judgement.
 */
export function validateQualiAdvice(advice, state) {
  if (!advice || advice.compound === "Current") {
    return { advice, violations: [] };
  }
  const { availableCompounds } = deriveRaceContext(state);
  if (
    availableCompounds.length > 0 &&
    !availableCompounds.includes(advice.compound)
  ) {
    return {
      advice: {
        action: "STAY_IN",
        inMinutes: 0,
        compound: "Current",
        explanation: "compound not available",
        confidence: "low",
      },
      violations: ["compound-not-available"],
    };
  }
  return { advice, violations: [] };
}
