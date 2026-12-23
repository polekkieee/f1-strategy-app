// aiTriggers.js
// Deterministic AI triggers: rules detect the moment, the AI only makes
// the call. Edge-triggered on state change (never per tick), with a
// per-trigger cooldown, a global minimum interval and a per-session call
// budget so free-tier limits (Groq ~10/min, 100/day) stay far away.
// Practice and time-trial have no AI triggers (Sam's call, 2026-12-20).

import { computeQualiCut } from "./sessionProfile.js";
import { deriveRepairStop } from "./strategyGuardrails.js";

export const TRIGGER_DEFINITIONS = [
  {
    key: "sessionStart",
    label: "Session start advice",
    families: ["race", "qualifying"],
    cooldownMs: 0,
  },
  {
    key: "safetyCar",
    label: "Safety car / VSC",
    families: ["race"],
    cooldownMs: 120_000,
  },
  {
    key: "pitWindow",
    label: "Pit window opens",
    families: ["race"],
    cooldownMs: 300_000,
  },
  {
    key: "tyreCliff",
    label: "Tyre cliff approaching",
    families: ["race"],
    cooldownMs: 300_000,
  },
  {
    key: "undercutGap",
    label: "Undercut gap to car ahead",
    families: ["race"],
    cooldownMs: 300_000,
  },
  {
    key: "penalty",
    label: "Penalty received",
    families: ["race"],
    cooldownMs: 120_000,
  },
  {
    key: "damage",
    label: "Damage received",
    families: ["race"],
    cooldownMs: 180_000,
  },
  {
    key: "finalLaps",
    label: "Final 5 laps call",
    families: ["race"],
    cooldownMs: 0,
  },
  {
    key: "rainChange",
    label: "Rain forecast change",
    families: ["race", "qualifying"],
    cooldownMs: 300_000,
  },
  {
    key: "qualiClock",
    label: "Qualifying clock thresholds",
    families: ["qualifying"],
    cooldownMs: 60_000,
  },
  {
    key: "qualiCut",
    label: "Dropped below the cut",
    families: ["qualifying"],
    cooldownMs: 180_000,
  },
];

export const DEFAULT_TRIGGER_SETTINGS = Object.fromEntries(
  TRIGGER_DEFINITIONS.map((t) => [t.key, true])
);

export const MAX_AI_CALLS_PER_SESSION = 10;
export const MIN_AI_INTERVAL_MS = 45_000;
const STALE_AFTER_MS = 3_000;

const worstWear = (s) =>
  Math.max(
    s.tireWearLF ?? 0,
    s.tireWearRF ?? 0,
    s.tireWearLR ?? 0,
    s.tireWearRR ?? 0
  );

const rainSoon = (s) =>
  (s.weatherForecast ?? []).some(
    (f) => f.RainPercentage >= 30 && f.TimeOffsetMinutes <= 10
  );

const isSafetyCar = (s) => {
  const v = (s.safetyCarStatus ?? "").toLowerCase();
  return (
    v.includes("safety car") &&
    !v.includes("no safety") &&
    !v.includes("formation")
  );
};

function summarize(state) {
  const cut = computeQualiCut(state);
  return {
    sessionUID: state.sessionUID ?? "",
    family: state.sessionProfile?.family ?? "unknown",
    aiMode: state.sessionProfile?.aiMode ?? "none",
    trackName: state.trackName ?? "",
    currentLap: state.currentLap ?? 0,
    totalLaps: state.totalLaps ?? 0,
    sessionTimeLeft: state.sessionTimeLeft ?? 0,
    safetyCar: isSafetyCar(state),
    pitStatus: state.pitStatus ?? "",
    pitWindowIdealLap: state.pitStopWindowIdealLap ?? 0,
    worstWear: worstWear(state),
    gapAhead: state.gapAhead ?? 0,
    penaltyCount: (state.playerPenalties ?? []).length,
    totalPenaltySeconds: state.totalPenaltySeconds ?? 0,
    damageCount: (state.carDamage ?? []).length,
    repairStopNeeded: deriveRepairStop(state).needed,
    rainSoon: rainSoon(state),
    insideCut: cut ? cut.insideCut : null,
    sessionStatus: state.sessionStatus ?? "",
    // Older/hand-built states without a phase: lap >= 1 means racing.
    racePhase:
      state.racePhase ?? ((state.currentLap ?? 0) >= 1 ? "racing" : ""),
  };
}

/**
 * Pure edge detection between two state summaries. Exported for tests;
 * the engine below adds cooldown/budget/stale/settings guardrails.
 */
export function detectTriggerEdges(prev, next) {
  if (!prev || prev.sessionUID !== next.sessionUID) {
    // First stable telemetry of a new session: opening advice. "Stable"
    // means we know the track and the session is actually running.
    const stable =
      next.trackName &&
      next.sessionStatus !== "completed" &&
      (next.family === "race"
        ? next.racePhase === "racing"
        : next.currentLap >= 1 || next.sessionTimeLeft > 0);
    return stable && ["race", "qualifying"].includes(next.family)
      ? [{ key: "sessionStart", reason: "Session start" }]
      : [];
  }
  const edges = [];
  const lapsRemaining =
    next.totalLaps > 0 ? next.totalLaps - next.currentLap : null;

  if (!prev.safetyCar && next.safetyCar) {
    edges.push({ key: "safetyCar", reason: "Safety car deployed" });
  }
  if (
    next.pitWindowIdealLap > 0 &&
    prev.currentLap < next.pitWindowIdealLap &&
    next.currentLap >= next.pitWindowIdealLap &&
    next.pitStatus !== "pitting"
  ) {
    edges.push({ key: "pitWindow", reason: "Pit window open" });
  }
  if (prev.worstWear < 60 && next.worstWear >= 60) {
    edges.push({ key: "tyreCliff", reason: "Tyres past 60% wear" });
  }
  if (
    // No undercut call on a repair stop: the wing change makes the
    // stop too long. The damage trigger covers that decision.
    !next.repairStopNeeded &&
    next.currentLap > 3 &&
    prev.gapAhead > 2.5 &&
    next.gapAhead > 0 &&
    next.gapAhead <= 2.0
  ) {
    edges.push({ key: "undercutGap", reason: "Undercut range to car ahead" });
  }
  if (
    next.penaltyCount > prev.penaltyCount ||
    next.totalPenaltySeconds > prev.totalPenaltySeconds
  ) {
    edges.push({ key: "penalty", reason: "Penalty received" });
  }
  if (next.damageCount > prev.damageCount) {
    edges.push({ key: "damage", reason: "Damage received" });
  }
  if (
    lapsRemaining !== null &&
    prev.totalLaps - prev.currentLap > 5 &&
    lapsRemaining <= 5 &&
    lapsRemaining > 0
  ) {
    edges.push({ key: "finalLaps", reason: "Final 5 laps" });
  }
  if (prev.rainSoon !== next.rainSoon) {
    edges.push({
      key: "rainChange",
      reason: next.rainSoon
        ? "Rain expected within 10 min"
        : "Rain cleared from forecast",
    });
  }
  for (const threshold of [300, 180, 60]) {
    if (
      prev.sessionTimeLeft > threshold &&
      next.sessionTimeLeft > 0 &&
      next.sessionTimeLeft <= threshold
    ) {
      edges.push({
        key: "qualiClock",
        reason: `${Math.round(threshold / 60)} min left in qualifying`,
      });
      break;
    }
  }
  if (prev.insideCut === true && next.insideCut === false) {
    edges.push({ key: "qualiCut", reason: "Dropped below the cut" });
  }
  return edges;
}

export function createTriggerEngine({
  settings = DEFAULT_TRIGGER_SETTINGS,
  maxCallsPerSession = MAX_AI_CALLS_PER_SESSION,
  minIntervalMs = MIN_AI_INTERVAL_MS,
} = {}) {
  let prev = null;
  let lastCallAt = 0;
  let callsThisSession = 0;
  let sessionUID = null;
  let sessionStartFiredFor = null;
  const lastFiredAt = new Map();
  let enabled = { ...DEFAULT_TRIGGER_SETTINGS, ...settings };

  return {
    setSettings(next) {
      enabled = { ...DEFAULT_TRIGGER_SETTINGS, ...(next ?? {}) };
    },
    getSettings() {
      return { ...enabled };
    },
    /**
     * Feed every telemetry state; returns at most one trigger to act on
     * (highest priority = first detected) or null. `lastTelemetryAt` is
     * the wall-clock time of the newest packet; stale data never fires.
     * `manualInFlight` / `manualRecent` make manual GENERATE win.
     */
    observe(
      state,
      { now = Date.now(), lastTelemetryAt = now, manualBusy = false } = {}
    ) {
      const next = summarize(state);
      if (next.sessionUID !== sessionUID) {
        sessionUID = next.sessionUID;
        callsThisSession = 0;
        lastFiredAt.clear();
      }
      let edges = detectTriggerEdges(prev, next);
      // Session-start must also fire when the first packets of a session
      // were not stable yet (no track/lap), not only on the UID change.
      const stableStart =
        next.trackName &&
        next.sessionStatus !== "completed" &&
        (next.family === "race"
          ? next.racePhase === "racing"
          : next.currentLap >= 1 || next.sessionTimeLeft > 0) &&
        ["race", "qualifying"].includes(next.family);
      if (
        stableStart &&
        sessionStartFiredFor !== next.sessionUID &&
        !edges.some((e) => e.key === "sessionStart")
      ) {
        edges = [{ key: "sessionStart", reason: "Session start" }, ...edges];
      }
      prev = next;

      if (!["race", "quali"].includes(next.aiMode)) return null;
      // No race triggers on the grid / formation lap / lights: the
      // opening advice belongs at lights out, not before it.
      if (next.family === "race" && next.racePhase !== "racing") return null;
      if (next.sessionStatus === "completed") return null;
      if (now - lastTelemetryAt > STALE_AFTER_MS) return null;
      if (manualBusy) return null;
      if (callsThisSession >= maxCallsPerSession) return null;
      if (now - lastCallAt < minIntervalMs) return null;

      for (const edge of edges) {
        const def = TRIGGER_DEFINITIONS.find((t) => t.key === edge.key);
        if (!def || !def.families.includes(next.family)) continue;
        if (enabled[edge.key] === false) continue;
        const last = lastFiredAt.get(edge.key) ?? 0;
        if (def.cooldownMs > 0 && now - last < def.cooldownMs) continue;
        lastFiredAt.set(edge.key, now);
        if (edge.key === "sessionStart") sessionStartFiredFor = next.sessionUID;
        lastCallAt = now;
        callsThisSession += 1;
        return { ...edge, family: next.family, sessionUID: next.sessionUID };
      }
      return null;
    },
    // Test/introspection helpers
    _callsThisSession: () => callsThisSession,
  };
}
