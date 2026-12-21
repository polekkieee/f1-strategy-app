// sessionProfile.js
// One contract for "what kind of session is the user in". The backend
// translates the raw UDP m_sessionType id (0-18) into a family plus
// capability flags; the dash, prompts, alerts, AI and trigger engine all
// read this profile instead of re-deriving behaviour from the type string.

const FAMILY_BY_ID = {
  0: "unknown",
  1: "practice",
  2: "practice",
  3: "practice",
  4: "practice",
  5: "qualifying",
  6: "qualifying",
  7: "qualifying",
  8: "qualifying",
  9: "qualifying",
  10: "qualifying",
  11: "qualifying",
  12: "qualifying",
  13: "qualifying",
  14: "qualifying",
  15: "race",
  16: "race",
  17: "race",
  18: "time-trial",
};

// Elimination cut position per qualifying format. Q3 / shootout 3 / short /
// one-shot have no cut (pole fight or single run), so null = no cut to show.
// One-shot formats (spec appendix: 9 = One-Shot Qualifying,
// 14 = One-Shot Sprint Shootout): a single flying lap, no garage, no
// run planning, no pit stop for tyres/fuel. There is no strategy to
// give — Sam drove one and the quali advice was nonsense. They keep
// the qualifying family (clock/position/best-lap panels still fit)
// but get aiMode "none" like TT/practice, which switches off AI
// triggers, the strategy endpoint (409) and the RUN? calculator.
const ONE_SHOT_IDS = new Set([9, 14]);

const CUT_POSITION_BY_ID = {
  5: 15, // Q1
  6: 10, // Q2
  10: 15, // Sprint Shootout 1
  11: 10, // Sprint Shootout 2
};

const CAPABILITIES = {
  practice: {
    hasPitStops: false,
    hasRivals: false,
    hasFuelStrategy: false,
    isTimedSession: true,
    // Sam's call (2026-12-20): practice AI stays calm for now.
    aiMode: "none",
  },
  qualifying: {
    hasPitStops: false,
    hasRivals: true,
    hasFuelStrategy: false,
    isTimedSession: true,
    aiMode: "quali",
  },
  race: {
    hasPitStops: true,
    hasRivals: true,
    hasFuelStrategy: true,
    isTimedSession: false,
    aiMode: "race",
  },
  "time-trial": {
    hasPitStops: false,
    hasRivals: false,
    hasFuelStrategy: false,
    isTimedSession: false,
    // Sam's call (2026-12-20): TT AI coaching is for later.
    aiMode: "none",
  },
  unknown: {
    hasPitStops: false,
    hasRivals: false,
    hasFuelStrategy: false,
    isTimedSession: false,
    aiMode: "none",
  },
};

export function sessionProfileForTypeId(sessionTypeId) {
  const id = Number.isInteger(sessionTypeId) ? sessionTypeId : 0;
  const family = FAMILY_BY_ID[id] ?? "unknown";
  const isOneShot = ONE_SHOT_IDS.has(id);
  return {
    family,
    sessionTypeId: id,
    cutPosition: CUT_POSITION_BY_ID[id] ?? null,
    ...CAPABILITIES[family],
    isOneShot,
    // One-shot overrides the qualifying capabilities: no AI, and no
    // session clock to manage runs against.
    ...(isOneShot ? { aiMode: "none", isTimedSession: false } : {}),
  };
}

export const UNKNOWN_SESSION_PROFILE = sessionProfileForTypeId(0);

/**
 * Qualifying cut from real best-lap data (SessionHistory packet).
 * Returns null when the format has no cut or the data cannot support one
 * yet — never invent a cut time.
 *
 * gridBestLapTimes: seconds per car index, 0 = no valid lap yet.
 */
export function computeQualiCut(state) {
  const profile = state?.sessionProfile;
  if (!profile || profile.family !== "qualifying" || !profile.cutPosition) {
    return null;
  }
  const times = (state.gridBestLapTimes ?? []).filter((t) => t > 0);
  // Need at least the cut position filled before a cut time exists.
  if (times.length < profile.cutPosition) return null;
  const sorted = [...times].sort((a, b) => a - b);
  const cutTime = sorted[profile.cutPosition - 1];
  const playerBest = state.bestLapTime > 0 ? state.bestLapTime : null;
  return {
    cutPosition: profile.cutPosition,
    cutTime,
    playerBest,
    // Positive = safely inside the cut by that many seconds.
    marginSeconds: playerBest !== null ? cutTime - playerBest : null,
    insideCut: playerBest !== null ? playerBest <= cutTime : null,
    carsWithTime: times.length,
  };
}
