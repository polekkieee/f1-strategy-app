// racePhase.js
// Explicit pre-start phases for race sessions, derived only from signals
// the F1 UDP spec actually provides (see other/F1 25 Telemetry Output
// Structures.txt):
//   - Session packet m_safetyCarStatus: 3 = formation lap
//   - Event STLG (StartLights.numLights) and LGOT (lights out)
//   - LapData m_gridPosition, m_currentLapNum, m_resultStatus
//     (1 = inactive: on the grid, not yet racing)
// Anything the game does not send stays "waiting" — never invented.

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
  if (family !== "race") return "none";
  if (state.sessionStatus === "completed") return "completed";
  if (state.lightsOut) return "racing";
  if ((state.startLights ?? 0) > 0) return "lights";
  if (state.safetyCarStatusCode === 3) return "formation";
  // On the grid the result is still inactive, or timing has not started
  // (lap 0) while we already know the session/track.
  if (state.resultStatus === 1) return "grid";
  if (
    (state.currentLap ?? 0) <= 0 &&
    (state.gridPosition > 0 || state.playerPosition > 0 || state.trackName)
  ) {
    return "grid";
  }
  if ((state.currentLap ?? 0) >= 1) return "racing";
  return "waiting";
}

export function isPreStartPhase(phase) {
  return phase === "grid" || phase === "formation" || phase === "lights";
}
