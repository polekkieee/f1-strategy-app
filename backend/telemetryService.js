import dgram from "node:dgram";
import { F1TelemetryClient } from "@deltazeroproduction/f1-udp-parser";
import { F1_25_CONSTANTS, F1_25_HELPERS } from "./udpAppendices.js";
import { raceStore, resetState } from "./raceStateStore.js";
import { sessionProfileForTypeId } from "./sessionProfile.js";
import { computeRejoinProjection } from "./rejoinTraffic.js";
import { deriveRacePhase } from "./racePhase.js";
import { computeQualiRun } from "./qualiRunCalculator.js";
import { computeQualiPlan, updateQualiPlanMemory } from "./qualiPlan.js";
import { updateSessionAnalysis } from "./sessionAnalysis.js";

const { PACKET_IDS } = F1_25_CONSTANTS;

const ACTIONABLE_PENALTIES = {
  DRIVE_THROUGH: "Drive through",
  STOP_AND_GO: "Stop and go",
};

function removeFirstPlayerPenalty(state, penalty) {
  const idx = state.playerPenalties.indexOf(penalty);
  if (idx !== -1) state.playerPenalties.splice(idx, 1);
}

let socket = null;

// Packet diagnostics: what actually arrives from the game, including
// packet types we do not handle. Rig finding (2026-12-21): on the grid /
// in the strategy menu Sam saw an empty session and only a brief LIVE
// when pressing pause. The spec (other/Data Output from F1 25 v3.pdf)
// says Motion is only sent while the player is in control (p.2-3),
// Session runs at 2/s and LapData at the menu send rate (p.3-5), and
// BUTN button events fire on button presses (p.7) — so a pause press
// can be the only packet in a menu that otherwise sends (almost)
// nothing. Counting every parsed packet by id/event code, exposed on
// /health, lets one grid test prove which of those it is.
const PACKET_NAMES = Object.fromEntries(
  Object.entries(PACKET_IDS).map(([name, id]) => [id, name])
);
let diagnostics = null;
export function resetTelemetryDiagnostics() {
  diagnostics = {
    startedAt: new Date().toISOString(),
    totalPackets: 0,
    packetsById: {},
    eventCodes: {},
    lastPacketAt: null,
    lastPacketId: null,
    lastEventCode: null,
    lastSessionPacketAt: null,
    lastLapDataAt: null,
    packetFormat: null,
    gameYear: null,
    sessionUID: "",
    playerCarIndex: null,
  };
  return diagnostics;
}
resetTelemetryDiagnostics();

export function recordPacketDiagnostics(packet, now = Date.now()) {
  const header = packet?.m_header;
  if (!header) return diagnostics;
  const id = header.m_packetId;
  const name = PACKET_NAMES[id] ?? `UNKNOWN_${id}`;
  diagnostics.totalPackets += 1;
  diagnostics.packetsById[name] = (diagnostics.packetsById[name] ?? 0) + 1;
  diagnostics.lastPacketAt = new Date(now).toISOString();
  diagnostics.lastPacketId = name;
  diagnostics.packetFormat = header.m_packetFormat ?? null;
  diagnostics.gameYear = header.m_gameYear ?? null;
  diagnostics.sessionUID = packetSessionUID(packet);
  diagnostics.playerCarIndex = header.m_playerCarIndex ?? null;
  if (id === PACKET_IDS.SESSION) {
    diagnostics.lastSessionPacketAt = diagnostics.lastPacketAt;
  }
  if (id === PACKET_IDS.LAP_DATA) {
    diagnostics.lastLapDataAt = diagnostics.lastPacketAt;
  }
  if (id === PACKET_IDS.EVENT && packet.m_eventStringCode) {
    const code = packet.m_eventStringCode;
    diagnostics.eventCodes[code] = (diagnostics.eventCodes[code] ?? 0) + 1;
    diagnostics.lastEventCode = code;
  }
  return diagnostics;
}

export function getTelemetryDiagnostics() {
  return structuredClone(diagnostics);
}

function getPacketTimestamp(packet) {
  const sessionTime = packet?.m_header?.m_sessionTime;
  return typeof sessionTime === "number" ? Math.round(sessionTime * 1000) : 0;
}

// Unknown stays unknown: only finite numbers become measurements.
const numOrNull = (v) =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const boolOrNull = (v) => (v === 0 || v === 1 ? v === 1 : null);

function getPlayerCarIndex(packet) {
  return packet?.m_header?.m_playerCarIndex ?? 0;
}

function resolveTyreCompounds(entry) {
  return {
    actualCompound: F1_25_HELPERS.getTyreCompound(
      entry.m_actualTyreCompound,
      false
    ),
    visualCompound: F1_25_HELPERS.getTyreCompound(
      entry.m_visualTyreCompound,
      true
    ),
  };
}

function updateGridOrder(state, lapDataPacket, playerCarIndex) {
  if (!lapDataPacket || !Array.isArray(lapDataPacket.m_lapData)) {
    state.carAheadIndex = -1;
    state.carBehindIndex = -1;
    return [];
  }

  const cars = lapDataPacket.m_lapData
    .map((car, idx) => ({
      position: car?.m_carPosition ?? 0, // 1 = leader, 22 = last
      playerIndex: idx,
    }))
    .filter((c) => c.position > 0) // ignore invalids
    .sort((a, b) => a.position - b.position);

  // Locate the player by car index (positions can transiently duplicate
  // during pit stops/retirements, which would pick the wrong rival).
  const playerGridIndex = cars.findIndex(
    (c) => c.playerIndex === playerCarIndex
  );
  const indexAhead = playerGridIndex - 1;
  const indexBehind = playerGridIndex !== -1 ? playerGridIndex + 1 : -1;

  // Strict bounds checking to prevent undefined array reads
  state.carAheadIndex = checkGridIndexBounds(indexAhead, cars);
  state.carBehindIndex = checkGridIndexBounds(indexBehind, cars);

  return cars;
}

// Grid bound checking function
function checkGridIndexBounds(index, cars) {
  return index >= 0 && index < cars.length ? cars[index].playerIndex : -1;
}

function packetSessionUID(packet) {
  const uid = packet?.m_header?.m_sessionUID;
  return uid === undefined || uid === null || uid === 0 || uid === 0n
    ? ""
    : String(uid);
}

function handleSession(state, sessionData) {
  // A new sessionUID means a new session even when no SSTA event arrived
  // (e.g. entering Time Trial after a finished race): never inherit the
  // retained "completed" state (ADR-0003) or the old session's data.
  const uid = packetSessionUID(sessionData);
  if (uid && state.sessionUID && uid !== state.sessionUID) {
    resetState(state);
  }
  if (uid) state.sessionUID = uid;
  state.timestamp = getPacketTimestamp(sessionData);
  state.trackName = F1_25_HELPERS.getTrackName(sessionData.m_trackId);
  state.sessionType = F1_25_HELPERS.getSessionTypeName(
    sessionData.m_sessionType
  );
  state.sessionProfile = sessionProfileForTypeId(sessionData.m_sessionType);
  state.sessionTimeLeft = sessionData.m_sessionTimeLeft ?? 0;
  state.sessionDuration = sessionData.m_sessionDuration ?? 0;
  state.totalLaps = sessionData.m_totalLaps;
  state.pitStopWindowIdealLap = sessionData.m_pitStopWindowIdealLap;
  state.pitStopWindowLatestLap = sessionData.m_pitStopWindowLatestLap ?? 0;
  state.gamePitStopRejoinPosition = sessionData.m_pitStopRejoinPosition ?? 0;
  state.weather = F1_25_HELPERS.getWeatherDescription(sessionData.m_weather);

  const rawSamples =
    sessionData.m_weatherForecastSamples?.slice(
      0,
      sessionData.m_numWeatherForecastSamples
    ) || [];

  state.weatherForecast = rawSamples
    .filter(
      (f) =>
        f && f.m_sessionType === sessionData.m_sessionType && f.m_timeOffset > 0
    )
    .map((forecast) => ({
      TimeOffsetMinutes: forecast.m_timeOffset,
      Weather: F1_25_HELPERS.getWeatherDescription(forecast.m_weather),
      RainPercentage: forecast.m_rainPercentage,
    }))
    .sort((a, b) => a.TimeOffsetMinutes - b.TimeOffsetMinutes);

  state.forecastAccuracy =
    sessionData.m_forecastAccuracy === 0 ? "Perfect" : "Approximate";
  state.safetyCarStatus = F1_25_HELPERS.getSafetyCarStatus(
    sessionData.m_safetyCarStatus
  );
  state.safetyCarStatusCode = sessionData.m_safetyCarStatus ?? -1;
  // m_gamePaused lives in the Session packet body, not the header, and
  // per spec p.4 only applies to network games (offline pause may never
  // set it) — read it from the right place and treat it as a hint.
  state.gamePaused = sessionData.m_gamePaused === 1;
  state.trackTemperature = sessionData.m_trackTemperature ?? null;
  state.airTemperature = sessionData.m_airTemperature ?? null;
  // Phase A: track geometry, weekend structure and lobby settings.
  state.trackLength = numOrNull(sessionData.m_trackLength) || null;
  state.sector2StartDistance = numOrNull(sessionData.m_sector2LapDistanceStart);
  state.sector3StartDistance = numOrNull(sessionData.m_sector3LapDistanceStart);
  state.pitSpeedLimitKmh = numOrNull(sessionData.m_pitSpeedLimit);
  const zoneCount = sessionData.m_numMarshalZones ?? 0;
  state.marshalZones = (sessionData.m_marshalZones ?? [])
    .slice(0, zoneCount)
    .filter(Boolean)
    .map((zone) => ({
      startFraction: numOrNull(zone.m_zoneStart),
      flag: numOrNull(zone.m_zoneFlag) ?? -1,
    }));
  const weekendCount = sessionData.m_numSessionsInWeekend ?? 0;
  state.weekendStructure = (sessionData.m_weekendStructure ?? [])
    .slice(0, weekendCount)
    .map((id) => F1_25_HELPERS.getSessionTypeName(id));
  state.sessionLengthCode = numOrNull(sessionData.m_sessionLength);
  state.ruleSetCode = numOrNull(sessionData.m_ruleSet);
  state.gameModeCode = numOrNull(sessionData.m_gameMode);
  state.formulaCode = numOrNull(sessionData.m_formula);
  state.aiDifficulty = numOrNull(sessionData.m_aiDifficulty);
  state.networkGame = boolOrNull(sessionData.m_networkGame);
  state.equalCarPerformance = boolOrNull(sessionData.m_equalCarPerformance);
  state.safetyCarPeriods = numOrNull(sessionData.m_numSafetyCarPeriods);
  state.virtualSafetyCarPeriods = numOrNull(
    sessionData.m_numVirtualSafetyCarPeriods
  );
  state.redFlagPeriods = numOrNull(sessionData.m_numRedFlagPeriods);
  // Only claim lobby settings when the packet actually carries them
  // (older formats / synthetic packets may omit the whole block).
  state.lobbySettings =
    sessionData.m_parcFermeRules === undefined
      ? state.lobbySettings
      : {
          parcFermeRules: numOrNull(sessionData.m_parcFermeRules),
          safetyCar: numOrNull(sessionData.m_safetyCar),
          redFlags: numOrNull(sessionData.m_redFlags),
          carDamage: numOrNull(sessionData.m_carDamage),
          carDamageRate: numOrNull(sessionData.m_carDamageRate),
          collisions: numOrNull(sessionData.m_collisions),
          cornerCuttingStringency: numOrNull(
            sessionData.m_cornerCuttingStringency
          ),
          flashbackLimit: numOrNull(sessionData.m_flashbackLimit),
          recoveryMode: numOrNull(sessionData.m_recoveryMode),
          formationLap: numOrNull(sessionData.m_formationLap),
          pitStopExperience: numOrNull(sessionData.m_pitStopExperience),
          lowFuelMode: numOrNull(sessionData.m_lowFuelMode),
          surfaceType: numOrNull(sessionData.m_surfaceType),
          tyreTemperature: numOrNull(sessionData.m_tyreTemperature),
          pitLaneTyreSim: numOrNull(sessionData.m_pitLaneTyreSim),
          assists: {
            steering: numOrNull(sessionData.m_steeringAssist),
            braking: numOrNull(sessionData.m_brakingAssist),
            gearbox: numOrNull(sessionData.m_gearboxAssist),
            pit: numOrNull(sessionData.m_pitAssist),
            pitRelease: numOrNull(sessionData.m_pitReleaseAssist),
            ers: numOrNull(sessionData.m_ERSAssist),
            drs: numOrNull(sessionData.m_DRSAssist),
            dynamicRacingLine: numOrNull(sessionData.m_dynamicRacingLine),
          },
        };
  // Family/game rejoin prediction may only arrive with this packet.
  refreshRejoinProjection(state);
}

// Whole-field snapshot for rejoin-traffic projection. LapData owns
// position/gaps/stops, CarStatus owns compound/age; each handler merges
// its half into state.fieldCars and refreshes the projection. Only race
// sessions project: rejoin traffic is meaningless in quali/TT/practice.
function refreshRejoinProjection(state) {
  state.rejoinProjection =
    state.sessionProfile?.family === "race"
      ? computeRejoinProjection(state)
      : null;
}

function fieldCarEntry(state, carIndex) {
  if (!Array.isArray(state.fieldCars)) state.fieldCars = [];
  let entry = state.fieldCars.find((car) => car.carIndex === carIndex);
  if (!entry) {
    entry = { carIndex };
    state.fieldCars.push(entry);
  }
  return entry;
}

function updateFieldFromLapData(state, lapData, playerCarIndex) {
  const seen = new Set();
  (lapData.m_lapData ?? []).forEach((car, idx) => {
    if (!car || !(car.m_carPosition > 0)) return;
    seen.add(idx);
    const entry = fieldCarEntry(state, idx);
    entry.isPlayer = idx === playerCarIndex;
    entry.position = car.m_carPosition;
    entry.gapToLeaderSeconds =
      (car.m_deltaToRaceLeaderMinutesPart ?? 0) * 60 +
      (car.m_deltaToRaceLeaderMSPart ?? 0) / 1000;
    entry.currentLap = car.m_currentLapNum ?? 0;
    entry.pitStatusCode = car.m_pitStatus ?? 0;
    entry.numPitStops = car.m_numPitStops ?? 0;
    entry.resultStatus = car.m_resultStatus ?? 2;
    entry.lastLapTime = (car.m_lastLapTimeInMS ?? 0) / 1000;
    entry.lapDistance = numOrNull(car.m_lapDistance);
    entry.driverStatus = numOrNull(car.m_driverStatus);
    const participant = (state.participants ?? []).find(
      (p) => p.carIndex === idx
    );
    if (participant) entry.name = participant.name;
  });
  // Drop cars that left the classification so stale entries cannot
  // become phantom traffic in the projection.
  state.fieldCars = state.fieldCars.filter((car) => seen.has(car.carIndex));
  state.fieldCars.sort((a, b) => a.position - b.position);
  refreshRejoinProjection(state);
}

function updateFieldFromCarStatus(state, carStatusData) {
  (carStatusData.m_carStatusData ?? []).forEach((status, idx) => {
    if (!status) return;
    const entry = state.fieldCars?.find((car) => car.carIndex === idx);
    if (!entry) return; // LapData has not placed this car yet
    const { actualCompound, visualCompound } = resolveTyreCompounds(status);
    entry.actualCompound = actualCompound;
    entry.visualCompound = visualCompound;
    entry.tyreAgeLaps = status.m_tyresAgeLaps ?? null;
  });
  refreshRejoinProjection(state);
}

function handleLapData(state, lapData) {
  state.timestamp = getPacketTimestamp(lapData);
  const playerCarIndex = getPlayerCarIndex(lapData);
  const me = lapData.m_lapData?.[playerCarIndex];
  if (!me) return;

  state.playerPosition = me.m_carPosition;
  state.gridPosition = me.m_gridPosition ?? 0;
  state.resultStatus = me.m_resultStatus ?? -1;
  state.driverStatus = me.m_driverStatus ?? -1;
  // Traffic for qualifying run timing: other cars on a flying lap.
  state.carsOnFlyingLap = (lapData.m_lapData ?? []).filter(
    (car, idx) => idx !== playerCarIndex && car?.m_driverStatus === 1
  ).length;
  updateGridOrder(state, lapData, playerCarIndex);
  updateFieldFromLapData(state, lapData, playerCarIndex);

  state.pitStatus = me.m_pitStatus !== 0 ? "pitting" : "none"; // 1 = pit lane, 2 = pit area
  state.pitStatusCode = me.m_pitStatus ?? 0;
  state.currentLapInvalid = me.m_currentLapInvalid === 1;
  state.sector = Number.isInteger(me.m_sector) ? me.m_sector : -1;
  state.numPitStopsTaken = me.m_numPitStops;
  state.totalPenaltySeconds = me.m_penalties; // accumulated seconds
  state.lapDistance = numOrNull(me.m_lapDistance);
  state.totalDistance = numOrNull(me.m_totalDistance);
  state.currentLapTimeMs = numOrNull(me.m_currentLapTimeInMS);
  state.safetyCarDelta = numOrNull(me.m_safetyCarDelta);
  state.totalWarnings = numOrNull(me.m_totalWarnings);
  state.cornerCuttingWarnings = numOrNull(me.m_cornerCuttingWarnings);
  state.unservedDriveThroughPens = numOrNull(me.m_numUnservedDriveThroughPens);
  state.unservedStopGoPens = numOrNull(me.m_numUnservedStopGoPens);
  state.pitLaneTimerActive = me.m_pitLaneTimerActive === 1;
  state.pitLaneTimeInLaneMs = state.pitLaneTimerActive
    ? numOrNull(me.m_pitLaneTimeInLaneInMS)
    : null;
  state.pitStopTimerMs =
    me.m_pitStopTimerInMS > 0 ? me.m_pitStopTimerInMS : null;
  state.pitStopShouldServePen = boolOrNull(me.m_pitStopShouldServePen);
  state.speedTrapFastestKmh =
    me.m_speedTrapFastestSpeed > 0 ? me.m_speedTrapFastestSpeed : null;
  if (state.penaltiesResyncPending) {
    // First LapData after a flashback is the truth about penalties in
    // the new timeline; PENA events from the rewound timeline must not
    // be talked about again. Rebuild actionable penalties from counts.
    state.playerPenalties = [
      ...Array(state.unservedDriveThroughPens ?? 0).fill(
        ACTIONABLE_PENALTIES.DRIVE_THROUGH
      ),
      ...Array(state.unservedStopGoPens ?? 0).fill(
        ACTIONABLE_PENALTIES.STOP_AND_GO
      ),
    ];
    state.penaltiesResyncPending = false;
  }

  if (me.m_currentLapNum < state.currentLap) {
    // Flashback / session restart rewound the lap counter: drop history
    // from laps that no longer happened so pace/AI inputs stay truthful.
    const rewoundLaps = state.currentLap - me.m_currentLapNum;
    state.lapTimeHistory = state.lapTimeHistory.slice(
      0,
      Math.max(0, state.lapTimeHistory.length - rewoundLaps)
    );
    state.currentLap = me.m_currentLapNum;
    state.bestLapTime =
      state.lapTimeHistory.length > 0 ? Math.min(...state.lapTimeHistory) : 0;
    state.lastLapTime =
      state.lapTimeHistory[state.lapTimeHistory.length - 1] ?? 0;
  } else if (state.currentLap < me.m_currentLapNum) {
    const completedLapTime = me.m_lastLapTimeInMS / 1000;
    state.currentLap = me.m_currentLapNum;
    // m_lastLapTimeInMS is 0 on the out-lap / before timing starts; a 0 in
    // the history would poison pace stats and the AI prompt.
    if (completedLapTime > 0) {
      state.lastLapTime = completedLapTime;
      state.lapTimeHistory.push(completedLapTime);
      if (state.lapTimeHistory.length > 100) state.lapTimeHistory.shift();
      if (state.bestLapTime === 0 || completedLapTime < state.bestLapTime) {
        state.bestLapTime = completedLapTime;
      }
    }
  }

  const carAhead = state.carAheadIndex ?? -1;
  const carBehind = state.carBehindIndex ?? -1;

  // Interval fallback: early laps / bursty grid packets can carry a 0
  // delta-to-car-in-front while delta-to-leader already differs; the
  // difference of leader gaps is the same interval.
  const leaderGap = (car) =>
    car
      ? (car.m_deltaToRaceLeaderMinutesPart ?? 0) * 60 +
        (car.m_deltaToRaceLeaderMSPart ?? 0) / 1000
      : 0;
  // Gap sanity (rig screenshot 2026-12-21: P6 "-65.236" in lap 2).
  // Bursty packets can mix leader gaps from different moments, and the
  // fallback then invents an interval that cannot exist yet. An
  // interval to the adjacent car is bounded by race progress (the
  // field starts together; even a spin drops you to cars right behind
  // you, not to a minute of empty track in lap 2) and, when leader
  // gaps are present, by consistency with them: the car ahead cannot
  // be further from the leader than you, and your interval to it
  // cannot exceed your own gap to the leader. Impossible values
  // become 0, which the dash renders as an honest dash.
  const maxPlausibleGap =
    state.currentLap > 0 ? 25 + state.currentLap * 8 : 120;
  const saneGap = (gap, otherLeaderGap, direction) => {
    if (!Number.isFinite(gap) || gap <= 0 || gap > maxPlausibleGap) return 0;
    const myLeaderGap = leaderGap(me);
    if (myLeaderGap > 0 && otherLeaderGap > 0) {
      if (direction === "ahead") {
        if (otherLeaderGap > myLeaderGap + 1) return 0;
        if (gap > myLeaderGap + 1) return 0;
      } else if (otherLeaderGap < myLeaderGap - 1) {
        return 0;
      }
    }
    return gap;
  };
  if (carAhead !== -1) {
    const aheadCar = lapData.m_lapData[carAhead];
    const direct =
      me.m_deltaToCarInFrontMinutesPart * 60 +
      me.m_deltaToCarInFrontMSPart / 1000;
    state.gapAhead =
      saneGap(direct, leaderGap(aheadCar), "ahead") ||
      saneGap(
        leaderGap(me) - leaderGap(aheadCar),
        leaderGap(aheadCar),
        "ahead"
      );
    state.carAheadLastLapTime = aheadCar.m_lastLapTimeInMS / 1000;
  } else {
    state.gapAhead = 0;
    state.carAheadLastLapTime = 0;
  }
  if (carBehind !== -1) {
    const behindCar = lapData.m_lapData[carBehind];
    const direct =
      behindCar.m_deltaToCarInFrontMinutesPart * 60 +
      behindCar.m_deltaToCarInFrontMSPart / 1000;
    state.gapBehind =
      saneGap(direct, leaderGap(behindCar), "behind") ||
      saneGap(
        leaderGap(behindCar) - leaderGap(me),
        leaderGap(behindCar),
        "behind"
      );
    state.carBehindLastLapTime = behindCar.m_lastLapTimeInMS / 1000;
  } else {
    state.gapBehind = 0;
    state.carBehindLastLapTime = 0;
  }
}

function handleCarStatus(state, carStatusData) {
  state.timestamp = getPacketTimestamp(carStatusData);
  updateFieldFromCarStatus(state, carStatusData);
  const playerCarIndex = getPlayerCarIndex(carStatusData);
  const carAhead = state.carAheadIndex ?? -1;
  const carBehind = state.carBehindIndex ?? -1;

  const statusAhead =
    carAhead !== -1 ? carStatusData.m_carStatusData?.[carAhead] : null;
  if (statusAhead) {
    const { actualCompound, visualCompound } =
      resolveTyreCompounds(statusAhead);
    state.carAheadActualTyreCompound = actualCompound;
    state.carAheadVisualTyreCompound = visualCompound;
    state.carAheadTireAgeLaps = statusAhead.m_tyresAgeLaps;
  } else {
    state.carAheadActualTyreCompound = "";
    state.carAheadVisualTyreCompound = "";
    state.carAheadTireAgeLaps = 0;
  }

  const statusBehind =
    carBehind !== -1 ? carStatusData.m_carStatusData?.[carBehind] : null;
  if (statusBehind) {
    const { actualCompound, visualCompound } =
      resolveTyreCompounds(statusBehind);
    state.carBehindActualTyreCompound = actualCompound;
    state.carBehindVisualTyreCompound = visualCompound;
    state.carBehindTireAgeLaps = statusBehind.m_tyresAgeLaps;
  } else {
    state.carBehindActualTyreCompound = "";
    state.carBehindVisualTyreCompound = "";
    state.carBehindTireAgeLaps = 0;
  }

  const myStatus = carStatusData.m_carStatusData?.[playerCarIndex];
  if (!myStatus) return;

  const { actualCompound, visualCompound } = resolveTyreCompounds(myStatus);
  state.actualTyreCompound = actualCompound;
  state.visualTyreCompound = visualCompound;
  state.tireAgeLaps = myStatus.m_tyresAgeLaps;
  state.ersStorage = myStatus.m_ersStoreEnergy;
  state.ersDeployMode =
    typeof myStatus.m_ersDeployMode === "number"
      ? myStatus.m_ersDeployMode
      : null;
  state.fuelRemainingLaps = myStatus.m_fuelRemainingLaps;
  state.fuelInTankKg = numOrNull(myStatus.m_fuelInTank);
  state.fuelCapacityKg = numOrNull(myStatus.m_fuelCapacity);
  state.fuelMixCode = numOrNull(myStatus.m_fuelMix);
  state.drsAllowed = boolOrNull(myStatus.m_drsAllowed);
  state.drsActivationDistanceM = numOrNull(myStatus.m_drsActivationDistance);
  // Parser spells it m_vehicleFiaFlags; accept the spec spelling too.
  state.fiaFlagCode = numOrNull(
    myStatus.m_vehicleFiaFlags ?? myStatus.m_vehicleFIAFlags
  );
  state.ersHarvestedMgukJ = numOrNull(myStatus.m_ersHarvestedThisLapMGUK);
  state.ersHarvestedMguhJ = numOrNull(myStatus.m_ersHarvestedThisLapMGUH);
  state.ersDeployedThisLapJ = numOrNull(myStatus.m_ersDeployedThisLap);
  state.pitLimiterOn = boolOrNull(myStatus.m_pitLimiterStatus);
  state.tractionControlCode = numOrNull(myStatus.m_tractionControl);
  state.antiLockBrakesOn = boolOrNull(myStatus.m_antiLockBrakes);
  state.frontBrakeBiasPercent = numOrNull(myStatus.m_frontBrakeBias);
}

function clampWear(val) {
  if (typeof val !== "number" || Number.isNaN(val)) return 0;
  return Math.max(0, Math.min(100, val));
}

function handleCarDamage(state, carDamageData) {
  const playerCarIndex = getPlayerCarIndex(carDamageData);
  const damage = carDamageData.m_carDamageData?.[playerCarIndex];
  if (!damage) return;

  state.carDamage = [];

  if (damage.m_frontLeftWingDamage > 0)
    state.carDamage.push("Front Left Wing: " + damage.m_frontLeftWingDamage);
  if (damage.m_frontRightWingDamage > 0)
    state.carDamage.push("Front Right Wing: " + damage.m_frontRightWingDamage);
  if (damage.m_rearWingDamage > 0)
    state.carDamage.push("Rear Wing: " + damage.m_rearWingDamage);
  if (damage.m_floorDamage > 0)
    state.carDamage.push("Floor: " + damage.m_floorDamage);
  if (damage.m_diffuserDamage > 0)
    state.carDamage.push("Diffuser: " + damage.m_diffuserDamage);
  if (damage.m_sidepodDamage > 0)
    state.carDamage.push("Sidepod: " + damage.m_sidepodDamage);
  if (damage.m_drsFault) state.carDamage.push("(Irreparable) DRS fault");
  if (damage.m_ersFault) state.carDamage.push("(Irreparable) ERS fault");

  // Wheel array order in F1 UDP: [0]: RL, [1]: RR, [2]: FL, [3]: FR
  state.tireWearLR = clampWear(damage.m_tyresWear?.[0]);
  state.tireWearRR = clampWear(damage.m_tyresWear?.[1]);
  state.tireWearLF = clampWear(damage.m_tyresWear?.[2]);
  state.tireWearRF = clampWear(damage.m_tyresWear?.[3]);
}

function handleCarTelemetry(state, carTelemetryData) {
  const playerCarIndex = getPlayerCarIndex(carTelemetryData);
  const telemetry = carTelemetryData.m_carTelemetryData?.[playerCarIndex];
  if (!telemetry) return;

  // Wheel array order in F1 UDP: [0]: RL, [1]: RR, [2]: FL, [3]: FR
  if (telemetry.m_tyresSurfaceTemperature) {
    state.tyreSurfaceTempLR = telemetry.m_tyresSurfaceTemperature[0];
    state.tyreSurfaceTempRR = telemetry.m_tyresSurfaceTemperature[1];
    state.tyreSurfaceTempLF = telemetry.m_tyresSurfaceTemperature[2];
    state.tyreSurfaceTempRF = telemetry.m_tyresSurfaceTemperature[3];
  }

  if (telemetry.m_tyresInnerTemperature) {
    state.tyreInnerTempLR = telemetry.m_tyresInnerTemperature[0];
    state.tyreInnerTempRR = telemetry.m_tyresInnerTemperature[1];
    state.tyreInnerTempLF = telemetry.m_tyresInnerTemperature[2];
    state.tyreInnerTempRF = telemetry.m_tyresInnerTemperature[3];
  }
}

function handleEvent(state, eventData) {
  state.timestamp = getPacketTimestamp(eventData);
  const playerCarIndex = getPlayerCarIndex(eventData);

  switch (eventData.m_eventStringCode) {
    case "SSTA": // Session Started
      // SSTA can arrive after the frame-1 initialisation burst (spec
      // p.20: Session/LapData/... at timestamp 0). A blind reset wipes
      // track/profile/grid slot until the next Session packet — half a
      // second when packets flow, but an empty session for as long as
      // the strategy menu stays quiet. Preserve session identity when
      // the UID matches; a different UID was already reset in dispatch.
      const keep =
        state.sessionStatus === "completed"
          ? {}
          : {
              trackName: state.trackName,
              sessionType: state.sessionType,
              sessionProfile: state.sessionProfile,
              totalLaps: state.totalLaps,
              gridPosition: state.gridPosition,
              playerPosition: state.playerPosition,
              resultStatus: state.resultStatus,
              weather: state.weather,
              trackTemperature: state.trackTemperature,
              airTemperature: state.airTemperature,
              safetyCarStatusCode: state.safetyCarStatusCode,
              packetCount: state.packetCount,
              trackLength: state.trackLength,
              sector2StartDistance: state.sector2StartDistance,
              sector3StartDistance: state.sector3StartDistance,
              pitSpeedLimitKmh: state.pitSpeedLimitKmh,
              marshalZones: state.marshalZones,
              weekendStructure: state.weekendStructure,
              lobbySettings: state.lobbySettings,
              participants: state.participants,
            };
      resetState(state);
      Object.assign(state, keep);
      state.sessionStatus = "active";
      state.sessionUID = packetSessionUID(eventData);
      break;
    case "SEND": // Session Ended
      state.sessionStatus = "completed";
      break;
    case "STLG": // Start lights: number of red lights showing
      state.startLights = eventData.m_eventDetails?.numLights ?? 0;
      break;
    case "LGOT": // Lights out: the race is on
      state.lightsOut = true;
      state.startLights = 0;
      break;
    case "PENA": // Penalty
      if (eventData.m_eventDetails?.vehicleIdx === playerCarIndex) {
        switch (eventData.m_eventDetails.penaltyType) {
          case 0:
            state.playerPenalties.push(ACTIONABLE_PENALTIES.DRIVE_THROUGH);
            break;
          case 1:
            state.playerPenalties.push(ACTIONABLE_PENALTIES.STOP_AND_GO);
            break;
          default:
            break;
        }
      }
      break;
    case "DTSV": // Drive through served
      if (eventData.m_eventDetails?.vehicleIdx === playerCarIndex) {
        removeFirstPlayerPenalty(state, ACTIONABLE_PENALTIES.DRIVE_THROUGH);
      }
      break;
    case "SGSV": // Stop go served
      if (eventData.m_eventDetails?.vehicleIdx === playerCarIndex) {
        removeFirstPlayerPenalty(state, ACTIONABLE_PENALTIES.STOP_AND_GO);
      }
      break;
    case "RDFL": // Red flag: session stopped, engineer must not plan runs
      state.redFlagActive = true;
      break;
    case "SCAR": // Safety car deployed/returning/resume
      state.safetyCarEvent = {
        typeCode: numOrNull(eventData.m_eventDetails?.safetyCarType),
        eventCode: numOrNull(eventData.m_eventDetails?.eventType),
      };
      break;
    case "DRSE":
      state.drsEnabled = true;
      break;
    case "DRSD":
      state.drsEnabled = false;
      break;
    case "CHQF": // Chequered flag: no new flying lap can start
      state.chequeredFlag = true;
      break;
    case "FTLP":
      state.fastestLapEvent = {
        carIndex: numOrNull(eventData.m_eventDetails?.vehicleIdx),
        lapTimeSeconds: numOrNull(eventData.m_eventDetails?.lapTime),
      };
      break;
    case "COLL":
      state.lastCollision = {
        carIndexA: numOrNull(eventData.m_eventDetails?.vehicle1Idx),
        carIndexB: numOrNull(eventData.m_eventDetails?.vehicle2Idx),
      };
      break;
    case "FLBK": {
      // Flashback: the timeline rewound. Everything derived from the
      // rewound stretch is suspect until fresh packets re-sync it:
      // actionable penalties are cleared and rebuilt from the next
      // LapData counts, and the advice log voids open advice (it
      // watches flashbackCount). Lap history rewind is handled in
      // handleLapData when the lap counter drops.
      state.flashbackCount = (state.flashbackCount ?? 0) + 1;
      state.lastFlashback = {
        sessionTime: numOrNull(eventData.m_eventDetails?.flashbackSessionTime),
        frameIdentifier: numOrNull(
          eventData.m_eventDetails?.flashbackFrameIdentifier
        ),
      };
      state.playerPenalties = [];
      state.penaltiesResyncPending = true;
      state.redFlagActive = false;
      state.chequeredFlag = false;
      break;
    }
    default:
      break;
  }
}

function sectorSeconds(lap, sector) {
  // 2024/2025 packets: minutes part + ms part. Older: total ms + minutes.
  const msPart = lap[`m_sector${sector}TimeMSPart`];
  const minPart = lap[`m_sector${sector}TimeMinutesPart`];
  if (typeof msPart === "number") {
    return ((minPart ?? 0) * 60000 + msPart) / 1000;
  }
  const totalMs = lap[`m_sector${sector}TimeInMS`];
  const minutes = lap[`m_sector${sector}TimeMinutes`];
  return typeof totalMs === "number"
    ? ((minutes ?? 0) * 60000 + totalMs) / 1000
    : 0;
}

function handleSessionHistory(state, historyData) {
  const carIdx = historyData.m_carIdx;
  if (typeof carIdx !== "number" || carIdx < 0) return;
  state.timestamp = getPacketTimestamp(historyData);
  const laps = (historyData.m_lapHistoryData ?? []).slice(
    0,
    historyData.m_numLaps ?? undefined
  );
  // Only valid, completed laps count. The current partial lap is included
  // in m_numLaps but has no valid flag / zero time until it completes.
  const validLaps = laps.filter(
    (lap) => lap && lap.m_lapTimeInMS > 0 && lap.m_lapValidBitFlags & 0x01
  );
  if (validLaps.length > 0) {
    const best = Math.min(...validLaps.map((lap) => lap.m_lapTimeInMS)) / 1000;
    if (!Array.isArray(state.gridBestLapTimes)) state.gridBestLapTimes = [];
    state.gridBestLapTimes[carIdx] = best;
  }
  if (carIdx !== getPlayerCarIndex(historyData) || validLaps.length === 0) {
    return;
  }
  const last = validLaps[validLaps.length - 1];
  state.lastSectorTimes = [1, 2, 3].map((sector) =>
    lapValidSector(last, sector) ? sectorSeconds(last, sector) : 0
  );
  state.bestSectorTimes = [1, 2, 3].map((sector) => {
    const times = validLaps
      .filter((lap) => lapValidSector(lap, sector))
      .map((lap) => sectorSeconds(lap, sector))
      .filter((t) => t > 0);
    return times.length > 0 ? Math.min(...times) : 0;
  });
}

function lapValidSector(lap, sector) {
  return (lap.m_lapValidBitFlags & (1 << sector)) !== 0;
}

function handleTyreSets(state, tyreSetsData) {
  const playerCarIndex = getPlayerCarIndex(tyreSetsData);
  if (tyreSetsData.m_carIdx === playerCarIndex) {
    state.timestamp = getPacketTimestamp(tyreSetsData);
    state.availableTires = [];
    (tyreSetsData.m_tyreSetData ?? []).forEach((set) => {
      // Include the fitted set: in short quali Sam has 2 usable
      // softs (one fitted, one in garage) and the plan must use
      // both. Consumers that mean "pit to a different set"
      // (guardrails, run calculator) filter on `fitted`.
      if (set && (set.m_fitted || set.m_available)) {
        state.availableTires.push({
          ...resolveTyreCompounds(set),
          wear: set.m_wear,
          lapsLeft: set.m_lifeSpan,
          usableLife: set.m_usableLife,
          // The game's own estimate vs the fitted set (ms, negative =
          // faster). Null when the packet does not carry it.
          lapDeltaTimeMs: numOrNull(set.m_lapDeltaTime),
          recommendedSessionCode: numOrNull(set.m_recommendedSession),
          fitted: Boolean(set.m_fitted),
        });
      }
    });
  }
}

function handleParticipants(state, participantsData) {
  state.timestamp = getPacketTimestamp(participantsData);
  const active = participantsData.m_numActiveCars ?? 0;
  state.participants = (participantsData.m_participants ?? [])
    .slice(0, active > 0 ? active : undefined)
    .map((p, idx) => ({
      carIndex: idx,
      name: typeof p?.m_name === "string" ? p.m_name.trim() : "",
      teamName: F1_25_HELPERS.getTeamName(p?.m_teamId),
      aiControlled: boolOrNull(p?.m_aiControlled),
      raceNumber: numOrNull(p?.m_raceNumber),
      driverId: numOrNull(p?.m_driverId),
    }))
    .filter((p) => p.name !== "");
  // Merge names into the field snapshot so rejoin/relative can name cars.
  for (const entry of state.fieldCars ?? []) {
    const participant = state.participants.find(
      (p) => p.carIndex === entry.carIndex
    );
    if (participant) entry.name = participant.name;
  }
}

export function processPacket(state, packet) {
  if (!state || !packet?.m_header) {
    return state;
  }

  try {
    return dispatchPacket(state, packet);
  } catch (error) {
    // A malformed packet must never take the backend down; drop it.
    console.error("Dropping malformed telemetry packet:", error.message);
    return state;
  }
}

function dispatchPacket(state, packet) {
  // A new sessionUID is a new session, whichever packet arrives first
  // and whether or not the old session completed: quitting to the menu
  // and starting a new race must not leak the old session's plan,
  // relative or sectors into the new grid (rig finding 2026-12-20).
  const uid = packetSessionUID(packet);
  if (uid && state.sessionUID && uid !== state.sessionUID) {
    resetState(state);
    state.sessionUID = uid;
  }
  switch (packet.m_header.m_packetId) {
    case PACKET_IDS.SESSION:
      handleSession(state, packet);
      break;
    case PACKET_IDS.LAP_DATA:
      handleLapData(state, packet);
      break;
    case PACKET_IDS.EVENT:
      handleEvent(state, packet);
      break;
    case PACKET_IDS.CAR_STATUS:
      handleCarStatus(state, packet);
      break;
    case PACKET_IDS.CAR_TELEMETRY:
      handleCarTelemetry(state, packet);
      break;
    case PACKET_IDS.CAR_DAMAGE:
      handleCarDamage(state, packet);
      break;
    case PACKET_IDS.TYRE_SETS:
      handleTyreSets(state, packet);
      break;
    case PACKET_IDS.SESSION_HISTORY:
      handleSessionHistory(state, packet);
      break;
    case PACKET_IDS.PARTICIPANTS:
      handleParticipants(state, packet);
      break;
    default:
      break;
  }

  // BUTN (button status, spec p.7) proves a button was pressed, not
  // that session data is flowing: counting it made an empty grid flash
  // LIVE on every pause press. It still lands in diagnostics.
  const isButtonEvent =
    packet.m_header.m_packetId === PACKET_IDS.EVENT &&
    packet.m_eventStringCode === "BUTN";
  if (!isButtonEvent) {
    state.packetCount = (state.packetCount ?? 0) + 1;
  }
  state.racePhase = deriveRacePhase(state);
  // Run timing is a pure function of current state + learned circuit
  // constants; recompute per packet so the RUN? answer and any future
  // proactive "margin gone" trigger never read a stale slack.
  state.qualiRun =
    state.sessionProfile?.family === "qualifying" &&
    !state.sessionProfile?.isOneShot
      ? computeQualiRun(state, state.circuitConstants ?? {})
      : null;
  // Session plan (qualiPlan.js): proposed at quali start, recomputed
  // per packet so red flag / rain / a missed run reshape it live.
  // One-shot gets no plan: single flying lap, calm dash only.
  state.qualiPlan =
    state.sessionProfile?.family === "qualifying" &&
    !state.sessionProfile?.isOneShot
      ? computeQualiPlan(state, state.circuitConstants ?? {})
      : null;
  // Engineer memory upkeep: new session re-proposes, approved runs
  // the driver actually went out for get marked completed.
  state.qualiPlanMemory =
    state.sessionProfile?.family === "qualifying" &&
    !state.sessionProfile?.isOneShot
      ? updateQualiPlanMemory(state.qualiPlanMemory, {
          sessionKey: `${state.sessionUID ?? ""}:${state.sessionProfile?.sessionTypeId ?? ""}`,
          driverStatus: state.driverStatus,
          sessionTimeLeft: state.sessionTimeLeft,
        })
      : null;
  // Deterministic stint/session analysis (sessionAnalysis.js): samples
  // per completed lap, facts for dash sheet and future voice engineer.
  updateSessionAnalysis(state);
  return state;
}

const UDP_PORT = 20777;
const HANDLED_PACKET_IDS = new Set([
  PACKET_IDS.SESSION,
  PACKET_IDS.LAP_DATA,
  PACKET_IDS.EVENT,
  PACKET_IDS.CAR_STATUS,
  PACKET_IDS.CAR_TELEMETRY,
  PACKET_IDS.CAR_DAMAGE,
  PACKET_IDS.TYRE_SETS,
  PACKET_IDS.SESSION_HISTORY,
  PACKET_IDS.PARTICIPANTS,
]);

export function start() {
  if (socket) return;
  socket = dgram.createSocket("udp4");

  socket.on("error", (error) => {
    console.error("UDP socket error:", error.message);
  });

  socket.on("message", (message) => {
    let parsed;
    try {
      // The parser throws RangeError on empty/truncated datagrams; without
      // this guard one stray packet on the LAN crashes the whole backend.
      parsed = F1TelemetryClient.parseBufferMessage(message);
    } catch {
      return; // not a valid F1 datagram; ignore
    }
    const packet = parsed?.packetData?.data;
    if (!packet?.m_header) return;
    recordPacketDiagnostics(packet);
    if (!HANDLED_PACKET_IDS.has(packet.m_header.m_packetId)) return;
    raceStore.mutate((state) => processPacket(state, packet));
  });

  socket.bind(UDP_PORT);
}

export function stop() {
  if (socket) {
    socket.close();
    socket = null;
  }
}

export default { processPacket, start, stop };
