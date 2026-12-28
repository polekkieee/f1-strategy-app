// qualiRunCalculator.js
// Deterministic quali run-timing: "do I still have time to pit for
// tyres/fuel and do another flying lap?" (Sam's example, 2026-12-21).
//
// The hard rule: the flying lap must START before the flag
// (sessionTimeLeft = 0 as the car crosses start/finish to begin the
// push lap). So this counts backwards from the flag:
//
//   needed = rest of in-lap (track position -> pit entry)
//          + pit lane in + garage/menu + pit lane out
//          + out-lap (pit exit -> start/finish)
//          + explicit margin
//   slack  = sessionTimeLeft - needed
//
// Zones, not binary: green (comfortable), amber (only if you box
// now), red (window missed). The alternative — cool lap + push on the
// current set — is always computed too, plus cut context and sets
// left, because "can I?" is only half the call; "should I?" is the
// other half.
//
// Every circuit constant carries provenance: "measured" (learned from
// the driver's own stops, see circuitConstants.js), "seed" (shipped
// estimate) or "assumed" (global fallback). The answer may only sound
// as certain as its weakest term; weakestProvenance says which.
//
// Pure module: state in, structured result out. The dash RUN? button
// shows `banner` (max ~12 words, radio style); a future voice intent
// speaks the same banner and can read the breakdown for follow-ups.

import { computeQualiCut } from "./sessionProfile.js";

export const QUALI_RUN_CONFIG = {
  // Explicit safety margin inside the sum (traffic, menu fumbles).
  marginSeconds: 10,
  // Slack at/above this is green; 0..green is amber; below 0 is red.
  greenSlackSeconds: 15,
  // In/out-lap pace vs push pace. Assumed until learned per driver.
  inLapFactor: 1.12,
  outLapFactor: 1.1,
  coolLapFactor: 1.15,
  // Assumed pit-lane/garage seconds when nothing measured exists.
  // Split of the long-standing ~22s pit-loss assumption plus menu time.
  assumedPitLaneInSeconds: 11,
  assumedGarageSeconds: 8,
  assumedPitLaneOutSeconds: 11,
  // Assumed pit entry/exit as track fractions when unmeasured. Pit
  // entry is usually in the final sector, exit early in sector 1;
  // these are labelled assumptions, replaced by measured positions
  // after the driver's first stop at a circuit.
  assumedPitEntryFraction: 0.92,
  assumedPitExitFraction: 0.04,
  // Fuel laps needed for cool + push + in-lap on the current set.
  alternativeFuelLaps: 2.5,
  // Inside the cut by at least this much: saving the set is a real call.
  safeCutMarginSeconds: 0.8,
};

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const round1 = (v) => Math.round(v * 10) / 10;

function constant(constants, key, assumedValue) {
  const entry = constants?.[key];
  if (entry && num(entry.value) !== null) {
    return {
      value: entry.value,
      provenance: entry.provenance ?? "seed",
      samples: entry.samples ?? 0,
    };
  }
  return { value: assumedValue, provenance: "assumed", samples: 0 };
}

const PROVENANCE_RANK = { measured: 2, seed: 1, assumed: 0 };
function weakest(provenances) {
  return provenances.reduce((worst, p) =>
    PROVENANCE_RANK[p] < PROVENANCE_RANK[worst] ? p : worst
  );
}

/** Distance forward along the lap from `from` to `to`, wrapping. */
function forwardDistance(from, to, trackLength) {
  const d = (to - from) % trackLength;
  return d < 0 ? d + trackLength : d;
}

function unavailable(reason, banner) {
  return {
    available: false,
    reason,
    zone: null,
    slackSeconds: null,
    neededSeconds: null,
    banner,
  };
}

/**
 * @param {object} state race state (telemetryService shape)
 * @param {object} [constants] per-circuit constants for state.trackName:
 *   { pitEntryDistance, pitExitDistance, pitLaneInSeconds,
 *     garageSeconds, pitLaneOutSeconds, inLapFactor, outLapFactor }
 *   each { value, provenance, samples }
 */
export function computeQualiRun(state, constants = {}, config = {}) {
  const cfg = { ...QUALI_RUN_CONFIG, ...config };
  const family = state?.sessionProfile?.family;
  if (family !== "qualifying") {
    return unavailable("not-qualifying", "Run timing is for qualifying.");
  }
  if (state?.sessionProfile?.isOneShot) {
    // Single flying lap: there is no next run to time.
    return unavailable(
      "one-shot",
      "One-shot: one flying lap, no run timing."
    );
  }
  if (state.redFlagActive) {
    return unavailable("red-flag", "Red flag. No runs until restart.");
  }
  const timeLeft = num(state.sessionTimeLeft);
  if (timeLeft === null || timeLeft <= 0 || state.chequeredFlag) {
    return unavailable("flag-fallen", "Flag's fallen. No new run.");
  }
  const trackLength = num(state.trackLength);
  const paceLapSeconds =
    num(state.bestLapTime) > 0
      ? state.bestLapTime
      : num(state.lastLapTime) > 0
        ? state.lastLapTime
        : null;
  if (!trackLength || !paceLapSeconds) {
    return unavailable(
      "no-pace-or-track",
      "No run timing yet — need a timed lap."
    );
  }
  const inGarage = state.driverStatus === 0;
  const inPitLane = (state.pitStatusCode ?? 0) > 0;
  const lapDistance = num(state.lapDistance);
  if (!inGarage && !inPitLane && lapDistance === null) {
    return unavailable(
      "no-track-position",
      "No track position yet. Can't time the run."
    );
  }

  const pitEntry = constant(
    constants,
    "pitEntryDistance",
    trackLength * cfg.assumedPitEntryFraction
  );
  const pitExit = constant(
    constants,
    "pitExitDistance",
    trackLength * cfg.assumedPitExitFraction
  );
  const pitLaneIn = constant(
    constants,
    "pitLaneInSeconds",
    cfg.assumedPitLaneInSeconds
  );
  const garage = constant(constants, "garageSeconds", cfg.assumedGarageSeconds);
  const pitLaneOut = constant(
    constants,
    "pitLaneOutSeconds",
    cfg.assumedPitLaneOutSeconds
  );
  const inLapFactor = constant(constants, "inLapFactor", cfg.inLapFactor);
  const outLapFactor = constant(constants, "outLapFactor", cfg.outLapFactor);

  const metresPerSecond = trackLength / paceLapSeconds;
  const restInLapSeconds = inGarage
    ? 0
    : inPitLane
      ? 0
      : (forwardDistance(lapDistance, pitEntry.value, trackLength) /
          metresPerSecond) *
        inLapFactor.value;
  // Already in the lane: credit the measured time already spent there
  // against pit-in + garage + pit-out instead of charging it twice.
  const pitLaneElapsedSeconds =
    inPitLane && num(state.pitLaneTimeInLaneMs) !== null
      ? state.pitLaneTimeInLaneMs / 1000
      : 0;
  const pitAndGarageSeconds = inGarage
    ? garage.value + pitLaneOut.value
    : Math.max(
        0,
        pitLaneIn.value +
          garage.value +
          pitLaneOut.value -
          pitLaneElapsedSeconds
      );
  const outLapSeconds =
    (forwardDistance(pitExit.value, 0, trackLength) / metresPerSecond) *
    outLapFactor.value;

  const neededSeconds =
    restInLapSeconds + pitAndGarageSeconds + outLapSeconds + cfg.marginSeconds;
  const slackSeconds = timeLeft - neededSeconds;
  const zone =
    slackSeconds >= cfg.greenSlackSeconds
      ? "green"
      : slackSeconds >= 0
        ? "amber"
        : "red";

  // Alternative: stay out, cool lap, push on the current set. Push lap
  // must also start before the flag.
  const restOfLapSeconds = inGarage
    ? null
    : (forwardDistance(lapDistance ?? 0, 0, trackLength) / metresPerSecond) *
      cfg.coolLapFactor;
  const alternativePushStartInSeconds =
    restOfLapSeconds === null
      ? null
      : restOfLapSeconds + paceLapSeconds * cfg.coolLapFactor;
  const fuelLaps = num(state.fuelRemainingLaps);
  const alternative = {
    feasible:
      alternativePushStartInSeconds !== null &&
      alternativePushStartInSeconds + cfg.marginSeconds <= timeLeft &&
      (fuelLaps === null || fuelLaps >= cfg.alternativeFuelLaps),
    pushStartInSeconds:
      alternativePushStartInSeconds === null
        ? null
        : round1(alternativePushStartInSeconds),
    fuelLaps,
    fuelEnough: fuelLaps === null ? null : fuelLaps >= cfg.alternativeFuelLaps,
  };

  const sets = state.availableTires ?? [];
  // Fresh set to box FOR: fitted set excluded (already on car).
  const freshSets = sets.filter((s) => !s.fitted && (s.wear ?? 100) <= 5);
  const bestSetDeltaMs = sets.filter((s) => !s.fitted).reduce(
    (best, s) =>
      num(s.lapDeltaTimeMs) !== null &&
      (best === null || s.lapDeltaTimeMs < best)
        ? s.lapDeltaTimeMs
        : best,
    null
  );
  const cut = computeQualiCut(state);
  const safeInsideCut =
    cut?.insideCut === true &&
    cut.marginSeconds !== null &&
    cut.marginSeconds >= cfg.safeCutMarginSeconds;

  let recommendation;
  if (zone === "red")
    recommendation = alternative.feasible ? "stay-out" : "no-run";
  else if (freshSets.length === 0 && !alternative.feasible)
    recommendation = "run-current-set";
  else if (safeInsideCut && zone === "amber") recommendation = "save-set";
  else recommendation = "box-for-run";

  const slackText = `${Math.round(Math.abs(slackSeconds))}s`;
  let banner;
  if (inGarage && zone !== "red") {
    banner = `Leave within ${Math.round(slackSeconds + cfg.marginSeconds)}s for the run.`;
  } else if (zone === "green") {
    banner = `RUN OK — ${slackText} slack, box now.`;
  } else if (zone === "amber") {
    banner =
      recommendation === "save-set"
        ? `Safe inside cut by ${cut.marginSeconds.toFixed(1)}s — save the set.`
        : `TIGHT — ${slackText} slack, box this lap.`;
  } else {
    banner = alternative.feasible
      ? `TOO TIGHT — miss by ${slackText}. Cool lap, push next.`
      : `TOO TIGHT — miss by ${slackText}. No run left.`;
  }

  return {
    available: true,
    reason: null,
    zone,
    slackSeconds: round1(slackSeconds),
    neededSeconds: round1(neededSeconds),
    timeLeftSeconds: timeLeft,
    marginSeconds: cfg.marginSeconds,
    breakdown: {
      restInLapSeconds: round1(restInLapSeconds),
      pitAndGarageSeconds: round1(pitAndGarageSeconds),
      outLapSeconds: round1(outLapSeconds),
      marginSeconds: cfg.marginSeconds,
    },
    provenance: {
      pitEntryDistance: pitEntry.provenance,
      pitExitDistance: pitExit.provenance,
      pitLaneInSeconds: pitLaneIn.provenance,
      garageSeconds: garage.provenance,
      pitLaneOutSeconds: pitLaneOut.provenance,
      inLapFactor: inLapFactor.provenance,
      outLapFactor: outLapFactor.provenance,
    },
    weakestProvenance: weakest([
      pitEntry.provenance,
      pitExit.provenance,
      pitLaneIn.provenance,
      garage.provenance,
      pitLaneOut.provenance,
      inLapFactor.provenance,
      outLapFactor.provenance,
    ]),
    inGarage,
    inPitLane,
    latestDepartureInSeconds: inGarage
      ? round1(slackSeconds + cfg.marginSeconds)
      : null,
    alternative,
    cut,
    safeInsideCut,
    setsLeft: sets.length,
    freshSetsLeft: freshSets.length,
    bestSetDeltaMs,
    recommendation,
    banner,
  };
}
