// qualiPlan.js
// Deterministic qualifying session plan (design 2026-12-28, Sam's
// "Sessieplannen"): at session start the engineer proposes a working,
// near-optimal run schedule — how many push laps, on which tyre sets,
// when to leave the garage — the user approves/adjusts/ignores it, and
// the plan is recomputed continuously so red flags, rain and missed
// runs reshape it instead of breaking it.
//
// Scheduling counts backwards from the flag, like qualiRunCalculator:
// the final push lap must START before sessionTimeLeft hits 0, so the
// final garage departure sits at out-lap + margin before the flag —
// as late as feasible, on the best set. Earlier runs are spaced one
// full cycle (out + push + in + pit + garage turnaround) plus buffer
// before that; the banker goes first on the worst usable set.
//
// Honesty rules, same as the run calculator: every constant carries
// provenance (measured/seed/assumed), the plan may only sound as
// certain as its weakest term, missing inputs produce an honest
// unavailable instead of invented numbers, and one-shot formats get
// no plan at all (single flying lap, calm dash only).
//
// Pure module: state in, structured plan out. The dash renders
// `summary` + per-run countdowns; a future voice intent speaks the
// same summary.

import { computeQualiCut } from "./sessionProfile.js";
import { QUALI_RUN_CONFIG } from "./qualiRunCalculator.js";

export const QUALI_PLAN_CONFIG = {
  // Never plan more runs than this, however many sets/time exist:
  // beyond three push laps the marginal lap is traffic and tyre life
  // spent for nothing in a normal quali segment.
  maxRuns: 3,
  // Extra breathing room between runs on top of the physical cycle
  // (menu, traffic window, a breath). Assumed, labelled.
  betweenRunsBufferSeconds: 45,
  // A set counts as usable for a push lap below this wear.
  usableWearMaxPercent: 60,
  // Rain at/above this probability inside the session pulls the
  // final run earlier: bank the lap before the rain, not after.
  rainPullForwardPercent: 50,
  // Assumed average speed to estimate lap time before any timed lap
  // exists (session start). ~198 km/h; labelled assumed and replaced
  // by the driver's own best/last lap as soon as one lands.
  assumedAverageSpeedMps: 55,
};

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const round1 = (v) => Math.round(v * 10) / 10;

function constant(constants, key, assumedValue) {
  const entry = constants?.[key];
  if (entry && num(entry.value) !== null) {
    return { value: entry.value, provenance: entry.provenance ?? "seed" };
  }
  return { value: assumedValue, provenance: "assumed" };
}

const PROVENANCE_RANK = { measured: 2, seed: 1, assumed: 0 };
function weakest(provenances) {
  return provenances.reduce((worst, p) =>
    PROVENANCE_RANK[p] < PROVENANCE_RANK[worst] ? p : worst
  );
}

function unavailable(reason, summary) {
  return { available: false, reason, runs: [], summary };
}

/** mm:ss clock text for a sessionTimeLeft-style countdown value. */
export function formatSessionClock(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return "—";
  const m = Math.floor(totalSeconds / 60);
  const sec = Math.floor(totalSeconds % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
}

/**
 * Rank usable sets worst→best for run assignment: banker on the worst
 * usable set, final run on the best. The game's own lapDeltaTimeMs
 * (negative = faster) is the primary key when present; wear breaks
 * ties and stands in when the delta is missing. Softs first in the
 * dry; a wet forecast flips preference to inter/wet sets if present.
 */
function rankSets(sets, cfg, wetExpected) {
  const usable = (sets ?? []).filter(
    (s) => s && (num(s.wear) ?? 100) <= cfg.usableWearMaxPercent
  );
  const compoundRank = (s) => {
    const c = (s.visualCompound ?? "").toLowerCase();
    if (wetExpected) {
      if (c.includes("wet")) return 0;
      if (c.includes("inter")) return 1;
      return 2;
    }
    if (c.includes("soft")) return 0;
    if (c.includes("medium")) return 1;
    if (c.includes("hard")) return 2;
    return 3; // inter/wet in the dry: last resort
  };
  return usable
    .map((s) => ({
      visualCompound: s.visualCompound ?? "Unknown",
      wear: num(s.wear),
      lapDeltaTimeMs: num(s.lapDeltaTimeMs),
      compoundRank: compoundRank(s),
    }))
    .sort((a, b) => {
      if (a.compoundRank !== b.compoundRank)
        return a.compoundRank - b.compoundRank;
      const da = a.lapDeltaTimeMs ?? (a.wear ?? 0) * 20;
      const db = b.lapDeltaTimeMs ?? (b.wear ?? 0) * 20;
      return da - db; // best first
    });
}

/**
 * @param {object} state race state (telemetryService shape)
 * @param {object} [constants] per-circuit constants, calculator shape
 */
export function computeQualiPlan(state, constants = {}, config = {}) {
  const cfg = { ...QUALI_PLAN_CONFIG, ...config };
  const runCfg = QUALI_RUN_CONFIG;
  const profile = state?.sessionProfile;
  if (profile?.family !== "qualifying") {
    return unavailable("not-qualifying", "Run plan is for qualifying.");
  }
  if (profile.isOneShot) {
    return unavailable("one-shot", "One-shot: one flying lap, no plan.");
  }
  if (state.redFlagActive) {
    return unavailable(
      "red-flag",
      "Red flag — plan paused, recomputes at restart."
    );
  }
  const timeLeft = num(state.sessionTimeLeft);
  if (timeLeft === null || timeLeft <= 0 || state.chequeredFlag) {
    return unavailable("flag-fallen", "Flag's fallen. No plan.");
  }
  const trackLength = num(state.trackLength);
  if (!trackLength) {
    return unavailable("no-track", "No plan yet — waiting for session data.");
  }

  // Pace: own best/last lap when it exists; before that (session
  // start, exactly when the proposal matters) an assumed estimate
  // from track length, labelled as such.
  const ownPace =
    num(state.bestLapTime) > 0
      ? state.bestLapTime
      : num(state.lastLapTime) > 0
        ? state.lastLapTime
        : null;
  const paceLapSeconds = ownPace ?? trackLength / cfg.assumedAverageSpeedMps;
  const paceProvenance = ownPace ? "measured" : "assumed";

  const pitEntry = constant(
    constants,
    "pitEntryDistance",
    trackLength * runCfg.assumedPitEntryFraction
  );
  const pitExit = constant(
    constants,
    "pitExitDistance",
    trackLength * runCfg.assumedPitExitFraction
  );
  const pitLaneIn = constant(
    constants,
    "pitLaneInSeconds",
    runCfg.assumedPitLaneInSeconds
  );
  const garage = constant(constants, "garageSeconds", runCfg.assumedGarageSeconds);
  const pitLaneOut = constant(
    constants,
    "pitLaneOutSeconds",
    runCfg.assumedPitLaneOutSeconds
  );
  const inLapFactor = constant(constants, "inLapFactor", runCfg.inLapFactor);
  const outLapFactor = constant(constants, "outLapFactor", runCfg.outLapFactor);

  const metresPerSecond = trackLength / paceLapSeconds;
  const outLapSeconds =
    ((trackLength - pitExit.value) % trackLength) /
    metresPerSecond *
    outLapFactor.value;
  const inLapSeconds =
    (pitEntry.value / metresPerSecond) * inLapFactor.value;

  // One full run cycle, garage door to garage door.
  const cycleSeconds =
    garage.value +
    pitLaneOut.value +
    outLapSeconds +
    paceLapSeconds +
    inLapSeconds +
    pitLaneIn.value;
  // Final run only needs departure -> push-lap start before the flag.
  const finalDepartureTimeLeft = outLapSeconds + runCfg.marginSeconds;

  // Rain inside the session pulls the final run forward to finish
  // its push lap before the rain arrives, when that is still
  // feasible. Forecast offsets are minutes from now.
  const rain = (state.weatherForecast ?? []).find(
    (f) => (f?.RainPercentage ?? 0) >= cfg.rainPullForwardPercent
  );
  const rainInSeconds = rain ? rain.TimeOffsetMinutes * 60 : null;
  const wetExpected = rainInSeconds !== null && rainInSeconds <= timeLeft;
  let finalDeparture = finalDepartureTimeLeft;
  let rainNote = null;
  if (wetExpected) {
    // Push lap must end before rain: departure timeLeft must be at
    // least out + push + margin measured back from rain arrival.
    const rainDeadlineTimeLeft =
      timeLeft - rainInSeconds + outLapSeconds + paceLapSeconds + runCfg.marginSeconds;
    if (rainDeadlineTimeLeft > finalDeparture) {
      finalDeparture = rainDeadlineTimeLeft;
      rainNote = `Rain ${rain.RainPercentage}% in ${rain.TimeOffsetMinutes} min — final run pulled forward.`;
    }
  }

  const ranked = rankSets(state.availableTires, cfg, wetExpected);
  if (ranked.length === 0) {
    return unavailable(
      "no-sets",
      "No usable sets left — run on the fitted set."
    );
  }

  // How many runs fit between now and the final departure?
  const spacing = cycleSeconds + cfg.betweenRunsBufferSeconds;
  const windowSeconds = timeLeft - finalDeparture;
  if (windowSeconds < 0) {
    return unavailable(
      "too-late",
      "Too late to leave for a run — push on the current set."
    );
  }
  const feasibleRuns = 1 + Math.floor(windowSeconds / spacing);
  const runCount = Math.min(cfg.maxRuns, ranked.length, feasibleRuns);

  // Sets for the plan: best `runCount` sets, worst of those first
  // (banker), best last (final run).
  const planSets = ranked.slice(0, runCount).reverse();

  const runs = [];
  for (let i = 0; i < runCount; i++) {
    const runsAfter = runCount - 1 - i;
    const departAtTimeLeft = finalDeparture + runsAfter * spacing;
    const set = planSets[i];
    runs.push({
      index: i + 1,
      role: runCount === 1 ? "only" : i === 0 ? "banker" : runsAfter === 0 ? "final" : "middle",
      departAtTimeLeftSeconds: round1(departAtTimeLeft),
      departClock: formatSessionClock(departAtTimeLeft),
      // Seconds from now until departure; negative = already due.
      departInSeconds: round1(timeLeft - departAtTimeLeft),
      pushStartClock: formatSessionClock(
        Math.max(0, departAtTimeLeft - outLapSeconds)
      ),
      compound: set.visualCompound,
      setWearPercent: set.wear,
      setLapDeltaMs: set.lapDeltaTimeMs,
    });
  }

  const cut = computeQualiCut(state);
  const cutNote =
    cut?.insideCut === true && cut.marginSeconds !== null
      ? `Inside cut by ${cut.marginSeconds.toFixed(1)}s — final run only if needed.`
      : cut?.insideCut === false && cut.marginSeconds !== null
        ? `Outside cut by ${Math.abs(cut.marginSeconds).toFixed(1)}s — final run counts.`
        : null;

  const runWord = runCount === 1 ? "1 run" : `${runCount} runs`;
  const summary =
    `${runWord}: ` +
    runs
      .map(
        (r) =>
          `${r.role === "only" ? "out" : r.role} ${r.departClock} on ${r.compound.toLowerCase()}`
      )
      .join(", ") +
    ".";

  return {
    available: true,
    reason: null,
    sessionTypeId: profile.sessionTypeId,
    cutPosition: profile.cutPosition,
    runCount,
    runs,
    summary,
    cutNote,
    rainNote,
    cycleSeconds: round1(cycleSeconds),
    paceLapSeconds: round1(paceLapSeconds),
    weakestProvenance: weakest([
      paceProvenance,
      pitEntry.provenance,
      pitExit.provenance,
      pitLaneIn.provenance,
      garage.provenance,
      pitLaneOut.provenance,
      inLapFactor.provenance,
      outLapFactor.provenance,
    ]),
    provenance: {
      pace: paceProvenance,
      pitEntryDistance: pitEntry.provenance,
      pitExitDistance: pitExit.provenance,
      pitLaneInSeconds: pitLaneIn.provenance,
      garageSeconds: garage.provenance,
      pitLaneOutSeconds: pitLaneOut.provenance,
      inLapFactor: inLapFactor.provenance,
      outLapFactor: outLapFactor.provenance,
    },
  };
}

/**
 * Engineer memory for the run plan (Sam 2026-12-28: "zorg dat de
 * engineer het runplan onthoudt"). The decision lives in backend
 * session state, not only in the phone: approving survives app
 * reloads and WebSocket reconnects within the session, because the
 * snapshot a reconnecting client receives already carries it. A new
 * sessionUID resets state (raceStateStore), so the next quali
 * proposes again. Ignoring is remembered too: free driving, no
 * nagging, for this session only.
 */
export function createQualiPlanMemory(sessionKey = "") {
  return {
    sessionKey,
    decision: "proposed",
    approvedSignature: null,
    approvedPlan: null,
    completedRuns: [],
  };
}

export function qualiPlanSignature(plan) {
  if (!plan?.available || !plan.runs?.length) return null;
  return plan.runs
    .map((r) => `${r.role}@${r.departClock}:${r.compound}`)
    .join("|");
}

export function applyQualiPlanDecision(memory, { decision, sessionKey, plan }) {
  const base =
    memory && memory.sessionKey === sessionKey
      ? memory
      : createQualiPlanMemory(sessionKey);
  if (decision === "approved") {
    return {
      ...base,
      decision: "approved",
      approvedSignature: qualiPlanSignature(plan),
      // Snapshot as approved: red-flag pauses and completed-run
      // marking read this even while the live plan recomputes.
      approvedPlan: plan?.available ? structuredClone(plan) : base.approvedPlan,
    };
  }
  if (decision === "ignored") {
    return { ...base, decision: "ignored", approvedSignature: null, approvedPlan: null, completedRuns: [] };
  }
  return base;
}

/**
 * Per-packet upkeep: a different session re-proposes; an approved run
 * whose departure time has passed while the driver is out of the
 * garage counts as completed (he went). A departure that passes
 * while he stays in the garage is a missed run — not completed; the
 * recomputed plan reshapes and the signature change flags
 * PLAN UPDATED on the dash.
 */
export function updateQualiPlanMemory(memory, { sessionKey, driverStatus, sessionTimeLeft }) {
  if (!memory || memory.sessionKey !== sessionKey) {
    return createQualiPlanMemory(sessionKey);
  }
  if (memory.decision !== "approved" || !memory.approvedPlan) return memory;
  const timeLeft = num(sessionTimeLeft);
  if (timeLeft === null || driverStatus === 0) return memory;
  const done = new Set(memory.completedRuns.map((r) => r.role));
  const newly = memory.approvedPlan.runs.filter(
    (r) => !done.has(r.role) && r.departAtTimeLeftSeconds >= timeLeft
  );
  if (newly.length === 0) return memory;
  return {
    ...memory,
    completedRuns: [
      ...memory.completedRuns,
      ...newly.map((r) => ({ role: r.role, departClock: r.departClock, compound: r.compound })),
    ],
  };
}
