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
  // Rain at/above this probability inside the session is meaningful
  // (same threshold as the rain trigger): it pulls runs forward.
  // Sam rig 2026-12-28: 35% in 5 min, no time set, plan still said
  // OUT 1:53 — the old 50% threshold ignored the rain entirely and
  // contradicted the dash's own OUT LAP NOW verdict.
  rainPullForwardPercent: 30,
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
 * Compound family of a set. Dry qualifying is slicks only: an inter
 * banker in the dry (Sam's rig, 2026-12-28: banker INTER, middle
 * MEDIUM, final SOFT at 10% rain) is mechanically worst-set-first
 * nonsense — the banker still has to set a representative time.
 * Inters/wets only enter the plan when it is actually wet now;
 * rain merely forecast pulls the final slick run forward instead.
 */
function compoundFamily(set) {
  const c = (set?.visualCompound ?? "").toLowerCase();
  if (c.includes("soft")) return "soft";
  if (c.includes("medium")) return "medium";
  if (c.includes("hard")) return "hard";
  if (c.includes("inter")) return "inter";
  if (c.includes("wet")) return "wet";
  return "unknown";
}

const DRY_RANK = { soft: 0, medium: 1, hard: 2 };
const WET_RANK = { inter: 0, wet: 1 };

/**
 * Rank usable sets best-first within the compounds that make sense
 * for the conditions: dry = slicks only (soft, then medium, then
 * hard), wet now = inter/wet only. The game's lapDeltaTimeMs
 * (negative = faster) orders sets of one compound; wear stands in.
 */
function rankSets(sets, cfg, wetNow) {
  const ranks = wetNow ? WET_RANK : DRY_RANK;
  return (sets ?? [])
    .filter((s) => s && (num(s.wear) ?? 100) <= cfg.usableWearMaxPercent)
    .map((s) => ({
      visualCompound: s.visualCompound ?? "Unknown",
      family: compoundFamily(s),
      wear: num(s.wear),
      lapDeltaTimeMs: num(s.lapDeltaTimeMs),
      fitted: Boolean(s.fitted),
    }))
    .filter((s) => s.family in ranks)
    .sort((a, b) => {
      if (ranks[a.family] !== ranks[b.family])
        return ranks[a.family] - ranks[b.family];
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

  // Rain inside the session pulls runs forward to bank a lap before
  // it arrives. Forecast offsets are minutes from now; earliest
  // meaningful entry wins.
  const rain = (state.weatherForecast ?? [])
    .filter((f) => (f?.RainPercentage ?? 0) >= cfg.rainPullForwardPercent)
    .sort((a, b) => (a.TimeOffsetMinutes ?? 0) - (b.TimeOffsetMinutes ?? 0))[0];
  const rainInSeconds = rain ? rain.TimeOffsetMinutes * 60 : null;
  const wetExpected = rainInSeconds !== null && rainInSeconds <= timeLeft;
  // Urgent rain: no banker on the board yet, outside the cut, or
  // rain more likely than not. Then the schedule front-loads —
  // first run out NOW, later runs spaced after it — instead of
  // counting back from the flag into the rain. This is the same
  // call the verdict makes (OUT LAP NOW); plan and verdict agree.
  const noTimeSet = !(num(state.bestLapTime) > 0);
  const cutEarly = computeQualiCut(state);
  const rainUrgent =
    wetExpected &&
    rainInSeconds <= cycleSeconds + cfg.betweenRunsBufferSeconds &&
    (noTimeSet || rain.RainPercentage >= 50 || cutEarly?.insideCut === false);
  let finalDeparture = finalDepartureTimeLeft;
  let rainNote = null;
  if (wetExpected && !rainUrgent) {
    // Push lap must end before rain: departure timeLeft must be at
    // least out + push + margin measured back from rain arrival.
    const rainDeadlineTimeLeft =
      timeLeft - rainInSeconds + outLapSeconds + paceLapSeconds + runCfg.marginSeconds;
    if (rainDeadlineTimeLeft > finalDeparture) {
      finalDeparture = rainDeadlineTimeLeft;
      rainNote = `Rain ${rain.RainPercentage}% in ${rain.TimeOffsetMinutes} min — final run pulled forward.`;
    }
  }
  if (rainUrgent) {
    rainNote = noTimeSet
      ? `Rain ${rain.RainPercentage}% in ${rain.TimeOffsetMinutes} min — out now, no time set.`
      : `Rain ${rain.RainPercentage}% in ${rain.TimeOffsetMinutes} min — banker out now.`;
  }

  // Actually wet now (not merely forecast): only then do inter/wet
  // sets belong in the plan. Forecast rain keeps slicks and pulls
  // the final run before the rain instead.
  const wetNow = /rain|storm/i.test(String(state.weather ?? ""));
  const ranked = rankSets(state.availableTires, cfg, wetNow);
  if (ranked.length === 0) {
    return unavailable(
      "no-sets",
      wetNow
        ? "No usable inter/wet sets left — run on the fitted set."
        : "No usable slick sets left — run on the fitted set."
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
  // With 2+ softs, plan runs on softs only: a third medium banker
  // (Sam short quali, 2 softs) wastes track time for a time that
  // says nothing. One soft still gets a harder banker + soft final.
  const softCount = ranked.filter((s) => s.family === "soft").length;
  const compoundCap =
    !wetNow && softCount >= 2 ? softCount : ranked.length;
  const runCount = Math.min(cfg.maxRuns, compoundCap, feasibleRuns);

  // Sets for the plan: best `runCount` sets, worst of those first
  // (banker), best last (final run).
  const planSets = ranked.slice(0, runCount).reverse();

  const runs = [];
  for (let i = 0; i < runCount; i++) {
    const runsAfter = runCount - 1 - i;
    // Urgent rain front-loads: first run departs now, the rest are
    // spaced after it (never past the flag-feasible final departure,
    // which feasibleRuns already guarantees). Dry plans count back
    // from the flag as before.
    const departAtTimeLeft = rainUrgent
      ? timeLeft - i * spacing
      : finalDeparture + runsAfter * spacing;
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
      setFitted: set.fitted,
    });
  }

  // Honest compound note when softs ran out: medium/hard runs are a
  // sets shortage, not a strategy choice, and the user should know
  // the banker/middle time will not be representative.
  let compoundNote = null;
  if (!wetNow && runs.some((r) => compoundFamily({ visualCompound: r.compound }) !== "soft")) {
    const softSets = ranked.filter((s) => s.family === "soft").length;
    compoundNote =
      softSets === 0
        ? "No softs — harder slicks only."
        : `${softSets} soft set${softSets === 1 ? "" : "s"} — saved for final, earlier harder.`;
  }

  // Honest constraint when sets, not time, cap the run count
  // (Sam rig: 9:42 left, 6 sets shown, plan said 1 run with no
  // explanation — only the fitted medium was a usable slick, the
  // rest worn or wet compounds; softs genuinely exhausted, the
  // dash sets line showed no SOFT either).
  let constraintNote = null;
  if (ranked.length < feasibleRuns && ranked.length < cfg.maxRuns) {
    constraintNote = `Only ${ranked.length} usable ${wetNow ? "wet" : "slick"} set${ranked.length === 1 ? "" : "s"} — ${runCount} run${runCount === 1 ? "" : "s"}.`;
  }

  // Empty-track window: a long garage wait for the banker while
  // nobody is on a flying lap wastes the clearest track of the
  // session. Pull the banker to the next minute boundary (stable
  // target, countdown reaches zero); middle/final stay anchored.
  let trafficNote = null;
  if (
    runs.length > 1 &&
    runs[0].departInSeconds > 180 &&
    num(state.carsOnFlyingLap) === 0
  ) {
    const target = Math.floor((timeLeft - 1) / 60) * 60;
    if (target > runs[1].departAtTimeLeftSeconds) {
      runs[0] = {
        ...runs[0],
        departAtTimeLeftSeconds: round1(target),
        departClock: formatSessionClock(target),
        departInSeconds: round1(timeLeft - target),
        pushStartClock: formatSessionClock(Math.max(0, target - outLapSeconds)),
      };
      trafficNote = "Track empty — banker pulled forward, final run unchanged.";
    }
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
    compoundNote,
    constraintNote,
    trafficNote,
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
