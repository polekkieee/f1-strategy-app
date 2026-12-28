// adviceLog.js
// Local-only logging of AI advice, overrides and one-tap feedback.
//
// Why: tuning thresholds and building evals/user records needs real
// sessions, not guesses (AI plan priority 2). Every AI call (manual
// GENERATE and deterministic triggers) is appended as one JSON line to
// a local file on the driver's PC. Nothing leaves the machine, and the
// log carries a context *summary* only: no prompts, no API keys, no
// provider payloads.
//
// Override detection is deliberately simple and honest: if the plan
// said "box on lap N" and the driver is still out two laps later with
// no stop made, that is an override; a stop inside the window is
// "followed". A stay-out plan followed by a stop within two laps is
// also an override. Anything murkier stays unlabelled instead of
// pretending we know the driver's intent.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const backendDir = path.dirname(fileURLToPath(import.meta.url));

export function defaultLogDir(env = process.env) {
  return env.PITAI_LOG_DIR || path.join(backendDir, "logs");
}

const num = (v) => (Number.isFinite(v) ? v : null);

/** Whitelisted context summary: safe to log, useful for evals/records. */
export function summarizeAdviceContext(state = {}) {
  const wear = [
    state.tireWearLF,
    state.tireWearRF,
    state.tireWearLR,
    state.tireWearRR,
  ].filter((w) => Number.isFinite(w));
  return {
    sessionUID: state.sessionUID ?? "",
    family: state.sessionProfile?.family ?? "unknown",
    sessionType: state.sessionType ?? "",
    trackName: state.trackName ?? "",
    racePhase: state.racePhase ?? "unknown",
    currentLap: num(state.currentLap),
    totalLaps: num(state.totalLaps),
    playerPosition: num(state.playerPosition),
    compound: state.visualTyreCompound ?? "",
    tyreAgeLaps: num(state.tireAgeLaps),
    worstTyreWearPercent: wear.length ? Math.max(...wear) : null,
    fuelMarginLaps: num(state.fuelRemainingLaps),
    stopsMade: num(state.numPitStopsTaken),
    damage: [...(state.carDamage ?? [])],
    totalPenaltySeconds: num(state.totalPenaltySeconds),
    weather: state.weather ?? "",
    safetyCarStatus: state.safetyCarStatus ?? "",
    bestLapTime: num(state.bestLapTime),
    lastLapTime: num(state.lastLapTime),
    lapDistance: num(state.lapDistance),
    trackLength: num(state.trackLength),
    fuelInTankKg: num(state.fuelInTankKg),
    pitLaneTimeInLaneMs: num(state.pitLaneTimeInLaneMs),
    flashbackCount: num(state.flashbackCount) ?? 0,
  };
}

function adviceSummary(advice = {}) {
  if (advice.kind === "quali") {
    const q = advice.qualiAdvice ?? {};
    return {
      kind: "quali",
      action: q.action ?? null,
      inMinutes: num(q.inMinutes),
      compound: q.compound ?? null,
      explanation: q.explanation ?? "",
      confidence: q.confidence ?? null,
    };
  }
  const p = advice.strategy ?? advice.plan ?? {};
  return {
    kind: "race",
    lapToBox: num(p.lapToBox),
    newTires: p.newTires ?? null,
    explanation: p.explanation ?? "",
    confidence: p.confidence ?? null,
  };
}

/** Archive a monthly file once it passes this size; entries are never dropped. */
export const ADVICE_LOG_MAX_BYTES = 10 * 1024 * 1024;

/** Monthly log file name, e.g. advice-log-2026-12.jsonl (UTC month of entry). */
export function adviceLogFileName(atMs) {
  const d = new Date(atMs);
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `advice-log-${d.getUTCFullYear()}-${month}.jsonl`;
}

/**
 * Create a logger appending JSONL to <dir>/advice-log-YYYY-MM.jsonl.
 * Rotation is by month, plus a size cap: a monthly file over
 * ADVICE_LOG_MAX_BYTES is renamed to advice-log-YYYY-MM.<ts>.jsonl
 * before the next append. Nothing is ever deleted, so the cross-session
 * eval dataset survives; entries keep their sessionUID either way.
 * `appendLine` is injectable for tests; the default creates the
 * directory lazily and never throws into the race path — a full disk
 * must not take the dash down.
 */
export function createAdviceLogger({
  dir = defaultLogDir(),
  now = () => Date.now(),
  appendLine,
  maxBytes = ADVICE_LOG_MAX_BYTES,
} = {}) {
  let entries = 0;
  let entriesThisSession = 0;
  let currentSessionUID = "";
  let lastError = null;
  // Latest race advice awaiting an outcome, per session.
  let pending = null;

  const filePathFor = (atMs) => path.join(dir, adviceLogFileName(atMs));

  const append =
    appendLine ??
    ((line, atMs) => {
      fs.mkdirSync(dir, { recursive: true });
      const filePath = filePathFor(atMs);
      try {
        if (fs.statSync(filePath).size > maxBytes) {
          const stamp = new Date(atMs).toISOString().replace(/[:.]/g, "-");
          fs.renameSync(
            filePath,
            filePath.replace(/\.jsonl$/, `.${stamp}.jsonl`)
          );
        }
      } catch {
        // No file yet, or archive failed: append anyway so no entry is
        // lost; rotation retries on the next write.
      }
      fs.appendFileSync(filePath, line + "\n", "utf8");
    });

  function write(entry) {
    try {
      append(JSON.stringify(entry), now());
      entries += 1;
      const uid = entry.context?.sessionUID ?? entry.sessionUID ?? "";
      if (uid) {
        if (uid !== currentSessionUID) {
          currentSessionUID = uid;
          entriesThisSession = 0;
        }
        entriesThisSession += 1;
      }
      lastError = null;
      return true;
    } catch (error) {
      lastError = error?.message ?? String(error);
      return false;
    }
  }

  function recordAdvice({
    source,
    trigger = null,
    reason = null,
    advice,
    state,
  }) {
    const summary = adviceSummary(advice);
    const context = summarizeAdviceContext(state);
    const entry = {
      type: "advice",
      at: new Date(now()).toISOString(),
      source, // "manual" | "trigger"
      trigger,
      reason,
      advice: summary,
      context,
    };
    write(entry);
    if (summary.kind === "race") {
      pending = {
        flashbackCountAtAdvice: context.flashbackCount,
        sessionUID: context.sessionUID,
        lapToBox: summary.lapToBox,
        generatedAtLap: context.currentLap,
        stopsMadeAtAdvice: context.stopsMade,
        explanation: summary.explanation,
      };
    }
    return entry;
  }

  /**
   * Watch telemetry for the outcome of the pending race advice.
   * Returns the logged outcome entry, or null when still undecided.
   */
  function observeState(state = {}) {
    if (!pending) return null;
    const sessionUID = state.sessionUID ?? "";
    if (pending.sessionUID && sessionUID && pending.sessionUID !== sessionUID) {
      pending = null; // new session: old advice is moot, not an override
      return null;
    }
    if (
      (num(state.flashbackCount) ?? 0) > (pending.flashbackCountAtAdvice ?? 0)
    ) {
      // The timeline the advice was given in no longer exists: void,
      // never followed/overridden. This also feeds circuit-constant
      // learning later: stops in a rewound timeline do not count.
      const entry = {
        type: "outcome",
        at: new Date(now()).toISOString(),
        outcome: "void-flashback",
        adviceLapToBox: pending.lapToBox,
        adviceGeneratedAtLap: pending.generatedAtLap,
        explanation: pending.explanation,
        context: summarizeAdviceContext(state),
      };
      write(entry);
      pending = null;
      return entry;
    }
    const lap = num(state.currentLap);
    const stops = num(state.numPitStopsTaken);
    if (lap === null || stops === null) return null;
    const stoppedSince =
      pending.stopsMadeAtAdvice !== null && stops > pending.stopsMadeAtAdvice;
    const pitting =
      state.pitStatus === "pitting" || (state.pitStatusCode ?? 0) > 0;

    let outcome = null;
    if (pending.lapToBox > 0) {
      if (stoppedSince || pitting) {
        outcome = lap <= pending.lapToBox + 1 ? "followed" : "followed-late";
      } else if (lap > pending.lapToBox + 1) {
        outcome = "overridden"; // window passed, still out
      }
    } else if (pending.lapToBox === 0) {
      if (stoppedSince || pitting) {
        outcome =
          pending.generatedAtLap !== null && lap <= pending.generatedAtLap + 2
            ? "overridden" // told to stay out, boxed anyway
            : "followed-then-stopped";
      }
      // Stay-out advice only resolves at session end; leave pending.
    }
    if (!outcome) return null;

    const entry = {
      type: "outcome",
      at: new Date(now()).toISOString(),
      outcome,
      adviceLapToBox: pending.lapToBox,
      adviceGeneratedAtLap: pending.generatedAtLap,
      explanation: pending.explanation,
      context: summarizeAdviceContext(state),
    };
    write(entry);
    pending = null;
    return entry;
  }

  /** One-tap post-race feedback: "good" | "bad" for the session's calls. */
  function recordFeedback({ verdict, sessionUID = "", state } = {}) {
    if (verdict !== "good" && verdict !== "bad") return null;
    const entry = {
      type: "feedback",
      at: new Date(now()).toISOString(),
      verdict,
      sessionUID,
      context: state ? summarizeAdviceContext(state) : null,
    };
    write(entry);
    return entry;
  }

  return {
    recordAdvice,
    observeState,
    recordFeedback,
    get filePath() {
      return filePathFor(now());
    },
    get entriesWritten() {
      return entries;
    },
    get entriesThisSession() {
      return entriesThisSession;
    },
    get lastError() {
      return lastError;
    },
    get hasPendingAdvice() {
      return pending !== null;
    },
  };
}
