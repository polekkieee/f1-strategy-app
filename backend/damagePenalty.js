// damagePenalty.js
// Deterministic damage/penalty maths for the strategy context
// (AI plan priority 3): "front wing damage costs ~0.4s/lap, stopping
// costs ~22s, so stay out until the window" instead of a bare
// "damage!" signal, and time penalties planned instead of feared.
//
// Honesty rules, same as the guardrails: measured pace drop beats
// assumptions, assumptions are labelled as assumptions, and unknowns
// stay null. The AI still makes the call; this module only supplies
// the numbers and a deterministic recommendation to weigh.

import {
  deriveRaceContext,
  STRATEGY_GUARDRAIL_CONFIG,
} from "./strategyGuardrails.js";

// Assumed lap-time cost per percent of component damage. Rough game
// numbers, labelled as assumptions wherever they are shown; a real
// measured pace drop replaces them when available.
export const DAMAGE_COST_CONFIG = {
  secondsPerPercent: {
    "front left wing": 0.006,
    "front right wing": 0.006,
    "rear wing": 0.004,
    floor: 0.005,
    diffuser: 0.004,
    sidepod: 0.002,
  },
  // Irreparable faults cannot be fixed by stopping; they add context,
  // not a reason to box.
  irreparableFaultSecondsPerLap: 0.15,
  maxAssumedLossSecondsPerLap: 2.5,
};

/** Parse "Front Left Wing: 40" style entries from telemetry state. */
export function parseDamageEntries(carDamage = []) {
  return (carDamage ?? []).map((entry) => {
    const text = String(entry);
    const match = text.match(/^(.+?):\s*(\d+(?:\.\d+)?)\s*$/);
    if (match) {
      return { component: match[1].trim(), percent: Number(match[2]) };
    }
    return { component: text.trim(), percent: null };
  });
}

function assumedLossSecondsPerLap(entries, config) {
  let total = 0;
  let any = false;
  for (const { component, percent } of entries) {
    const key = component.toLowerCase();
    if (percent !== null && config.secondsPerPercent[key] !== undefined) {
      total += percent * config.secondsPerPercent[key];
      any = true;
    } else if (/fault/i.test(component)) {
      total += config.irreparableFaultSecondsPerLap;
      any = true;
    }
  }
  return any ? Math.min(total, config.maxAssumedLossSecondsPerLap) : null;
}

/**
 * Damage cost vs stopping cost.
 * recommendation: "box-now" | "stay-out-until-window" | "stay-out" | null
 */
export function deriveDamageAdvice(
  state,
  config = DAMAGE_COST_CONFIG,
  guardrailConfig = STRATEGY_GUARDRAIL_CONFIG
) {
  const entries = parseDamageEntries(state?.carDamage);
  if (!entries.length) return null;
  const context = deriveRaceContext(state, guardrailConfig);
  const lapsRemaining = context.lapsRemaining;
  // A stop that repairs the wing costs the repair time on top of the
  // plain pit loss; break-even maths with 22s would promise a cheaper
  // stop (and an undercut) than the wing change allows.
  const pitLoss = context.effectivePitLossSeconds;

  // Measured pace drop (recent laps vs best) includes tyres and
  // traffic too, so only trust it as an upper bound when it is
  // positive; otherwise fall back to the labelled assumption table.
  const measured =
    context.paceDropSecondsPerLap !== null &&
    context.paceDropSecondsPerLap > 0.05
      ? context.paceDropSecondsPerLap
      : null;
  const assumed = assumedLossSecondsPerLap(entries, config);
  const lossPerLap = measured ?? assumed;
  const lossSource =
    measured !== null
      ? "measured pace drop"
      : assumed !== null
        ? "assumption"
        : null;

  const irreparableOnly = entries.every((e) => /fault/i.test(e.component));
  const costToFinish =
    lossPerLap !== null && lapsRemaining !== null
      ? lossPerLap * lapsRemaining
      : null;
  const breakEvenLaps =
    lossPerLap !== null && lossPerLap > 0 ? pitLoss / lossPerLap : null;

  let recommendation = null;
  if (irreparableOnly) {
    recommendation = "stay-out"; // stopping cannot fix it
  } else if (costToFinish !== null) {
    if (costToFinish > pitLoss && lapsRemaining > 3) {
      // Worth a stop; if a mandatory/window stop is coming anyway and
      // close, fold the repair into it instead of stopping twice.
      const windowLap = context.pitWindowIdealLap;
      const lapsToWindow =
        windowLap !== null && context.currentLap !== null
          ? windowLap - context.currentLap
          : null;
      recommendation =
        context.mandatoryStopPending &&
        lapsToWindow !== null &&
        lapsToWindow > 0 &&
        lapsToWindow <= 5 &&
        lossPerLap * lapsToWindow < pitLoss / 2
          ? "stay-out-until-window"
          : "box-now";
    } else {
      // Even when a separate repair stop is not worth it, folding the
      // repair into an already-owed mandatory stop only costs the
      // repair seconds, not a full pit loss: name that plan whenever
      // carrying the damage to the flag costs more than that.
      const windowLap = context.pitWindowIdealLap;
      const lapsToWindow =
        windowLap !== null && context.currentLap !== null
          ? windowLap - context.currentLap
          : null;
      const foldCost = context.repairStop.needed
        ? context.repairStop.extraSeconds
        : 0;
      recommendation =
        context.mandatoryStopPending &&
        ((lapsToWindow !== null && lapsToWindow > 0 && lapsToWindow <= 5) ||
          (context.repairStop.needed &&
            costToFinish > foldCost &&
            lapsRemaining > 3))
          ? "stay-out-until-window"
          : "stay-out";
    }
  }

  return {
    entries,
    lossSecondsPerLap: lossPerLap,
    lossSource,
    costToFinishSeconds: costToFinish,
    assumedPitLossSeconds: pitLoss,
    basePitLossSeconds: context.assumedPitLossSeconds,
    repairStop: context.repairStop,
    breakEvenLaps,
    lapsRemaining,
    irreparableOnly,
    recommendation,
  };
}

/**
 * Time-penalty plan: serve it at a stop when one is still coming,
 * otherwise the gap behind at the flag must cover it.
 */
export function derivePenaltyAdvice(
  state,
  guardrailConfig = STRATEGY_GUARDRAIL_CONFIG
) {
  const penaltySeconds =
    Number.isFinite(state?.totalPenaltySeconds) && state.totalPenaltySeconds > 0
      ? state.totalPenaltySeconds
      : 0;
  if (!penaltySeconds) return null;
  const context = deriveRaceContext(state, guardrailConfig);
  const gapBehind =
    Number.isFinite(state?.gapBehind) && state.gapBehind > 0
      ? state.gapBehind
      : null;
  const stopStillComing =
    context.mandatoryStopPending ||
    (context.pitWindowIdealLap !== null &&
      context.currentLap !== null &&
      context.pitWindowIdealLap > context.currentLap &&
      (context.stopsMade ?? 0) === 0);
  const coveredByGap = gapBehind !== null && gapBehind > penaltySeconds;
  return {
    penaltySeconds,
    gapBehindSeconds: gapBehind,
    lapsRemaining: context.lapsRemaining,
    serveAtStop: stopStillComing,
    coveredByGap,
    // Seconds still to find before the flag if it is added at the end.
    secondsToFind:
      !stopStillComing && gapBehind !== null
        ? Math.max(0, penaltySeconds - gapBehind)
        : null,
    recommendation: stopStillComing
      ? "serve-at-stop"
      : coveredByGap
        ? "covered-by-gap"
        : "build-gap",
  };
}

const fmt = (n, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : "n/a");

/** Compact prompt lines; null when there is nothing to say. */
export function formatDamagePenaltyContext(state) {
  const lines = [];
  const damage = deriveDamageAdvice(state);
  if (damage) {
    const parts = damage.entries
      .map((e) =>
        e.percent !== null ? `${e.component} ${e.percent}%` : e.component
      )
      .join(", ");
    if (damage.lossSecondsPerLap !== null) {
      lines.push(
        `Damage cost: ${parts}; estimated loss ~${fmt(damage.lossSecondsPerLap, 2)}s/lap (${damage.lossSource})${
          damage.costToFinishSeconds !== null
            ? `, ~${fmt(damage.costToFinishSeconds, 0)}s to the finish vs ~${damage.assumedPitLossSeconds}s assumed pit loss${
                damage.repairStop.needed
                  ? ` (incl. ~${damage.repairStop.extraSeconds}s front-wing repair, assumption)`
                  : ""
              }`
            : ""
        }; deterministic call: ${damage.recommendation ?? "unknown"}.${
          damage.repairStop.needed
            ? " A repair stop is for the damage, never an undercut: the wing change makes it too long."
            : ""
        }`
      );
    } else {
      lines.push(`Damage: ${parts}; lap-time cost unknown.`);
    }
  }
  const penalty = derivePenaltyAdvice(state);
  if (penalty) {
    lines.push(
      `Penalty plan: +${penalty.penaltySeconds}s${
        penalty.serveAtStop
          ? "; a stop is still coming, serve it there instead of at the flag"
          : penalty.coveredByGap
            ? `; gap behind ${fmt(penalty.gapBehindSeconds)}s already covers it, protect that gap`
            : `; no stop planned, need ${fmt(penalty.secondsToFind ?? penalty.penaltySeconds)}s gap behind by the flag${
                penalty.gapBehindSeconds !== null
                  ? ` (now ${fmt(penalty.gapBehindSeconds)}s)`
                  : " (gap behind unknown)"
              }`
      }.`
    );
  }
  return lines.length ? lines.join("\n") : null;
}
