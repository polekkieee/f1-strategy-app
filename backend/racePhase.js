// racePhase.js
// Explicit pre-start phases for race sessions, derived only from signals
// the F1 UDP spec actually provides (see other/F1 25 Telemetry Output
// Structures.txt):
//   - Session packet m_safetyCarStatus: 3 = formation lap
//   - Event STLG (StartLights.numLights) and LGOT (lights out)
//   - LapData m_gridPosition, m_currentLapNum, m_resultStatus
//     (1 = inactive: on the grid, not yet racing)
// Anything the game does not send stays "waiting" — never invented.
//
// Rig finding (2026-12-20): on the grid the game sends packets in bursts
// (e.g. when pausing) and the Session packet may not have arrived yet, so
// the session family can still be "unknown" while LapData already proves
// we are sitting on a race grid. Pre-start signals therefore win over an
// unknown family; a known non-race family (quali/TT/practice) still
// returns "none" so a quali garage never reads as a race grid.

export const RACE_PHASES = [
  "waiting",
  "grid",
  "formation",
  "lights",
  "racing",
  "completed",
  "none",
];

export function deriveRacePhase(state) {
  const family = state.sessionProfile?.family ?? "unknown";
  if (family !== "race" && family !== "unknown") return "none";
  if (state.sessionStatus === "completed") {
    return family === "race" ? "completed" : "none";
  }
  if (state.lightsOut) return "racing";
  if ((state.startLights ?? 0) > 0) return "lights";
  if (state.safetyCarStatusCode === 3) return "formation";
  // On the grid the result is still inactive, or timing has not started
  // (lap 0) while we already know the session/track/grid slot. With an
  // unknown family, require a grid slot as proof this is a race grid.
  if (
    state.resultStatus === 1 &&
    (family === "race" || state.gridPosition > 0 || state.playerPosition > 0)
  ) {
    return "grid";
  }
  if (
    (state.currentLap ?? 0) <= 0 &&
    (state.gridPosition > 0 ||
      (family === "race" && (state.playerPosition > 0 || state.trackName)))
  ) {
    return "grid";
  }
  if (family !== "race") return "none";
  if ((state.currentLap ?? 0) >= 1) return "racing";
  return "waiting";
}

export function isPreStartPhase(phase) {
  return phase === "grid" || phase === "formation" || phase === "lights";
}
