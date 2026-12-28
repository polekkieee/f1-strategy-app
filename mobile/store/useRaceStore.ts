import { create } from "zustand";

export type SessionFamily =
  "practice" | "qualifying" | "race" | "time-trial" | "unknown";

export interface SessionProfile {
  family: SessionFamily;
  sessionTypeId: number;
  cutPosition: number | null;
  hasPitStops: boolean;
  hasRivals: boolean;
  hasFuelStrategy: boolean;
  isTimedSession: boolean;
  aiMode: "race" | "quali" | "none";
  /** One-shot quali/shootout: single flying lap, no strategy at all. */
  isOneShot: boolean;
}

export const UNKNOWN_SESSION_PROFILE: SessionProfile = {
  family: "unknown",
  sessionTypeId: 0,
  cutPosition: null,
  hasPitStops: false,
  hasRivals: false,
  hasFuelStrategy: false,
  isTimedSession: false,
  aiMode: "none",
  isOneShot: false,
};

// Deterministic rejoin-traffic projection from the backend
// (backend/rejoinTraffic.js). Null when field data cannot support one.
export interface RejoinCar {
  position: number;
  compound: string;
  tyreAgeLaps: number | null;
  numPitStops: number | null;
  yetToStop: boolean;
  inPitLane: boolean;
  gapSeconds: number;
}

export interface RejoinScenario {
  lapsFromNow: number;
  rejoinPosition: number;
  traffic: "clean-air" | "train" | "traffic";
  trainSize: number;
  ahead: RejoinCar | null;
  behind: RejoinCar | null;
  carsAheadYetToStop: number;
}

export interface RejoinProjection {
  // Effective pit loss: includes front-wing repair time when a repair
  // stop is needed (repairStop), so the slot is honest.
  assumedPitLossSeconds: number;
  basePitLossSeconds?: number;
  repairStop?: {
    needed: boolean;
    components: { component: string; percent: number }[];
    extraSeconds: number;
  };
  gameRejoinPosition: number | null;
  undercutOpportunity: boolean;
  gapAheadSeconds: number | null;
  paceAssumed: boolean;
  scenarios: RejoinScenario[];
}

export interface RaceState {
  timestamp: number;
  sessionStatus: string;
  sessionUID: string;
  trackName: string;
  sessionType: string;
  sessionProfile: SessionProfile;
  sessionTimeLeft: number;
  sessionDuration: number;
  totalLaps: number;
  pitStopWindowIdealLap: number;
  pitStopWindowLatestLap: number;
  pitStatus: string;
  pitStatusCode: number;
  numPitStopsTaken: number;
  weather: string;
  weatherForecast: ForecastSample[];
  forecastAccuracy: string;
  safetyCarStatus: string;
  currentLap: number;
  playerPosition: number;
  gapAhead: number;
  carAheadLastLapTime: number;
  gapBehind: number;
  carBehindLastLapTime: number;
  lastLapTime: number;
  lapTimeHistory: number[];
  bestLapTime: number;
  bestSectorTimes: number[];
  lastSectorTimes: number[];
  gridBestLapTimes: number[];
  driverStatus: number;
  currentLapInvalid: boolean;
  sector: number;
  carsOnFlyingLap: number;
  carAheadActualTyreCompound: string;
  carAheadVisualTyreCompound: string;
  carAheadTireCompound: string;
  carAheadTireAgeLaps: number;
  carBehindActualTyreCompound: string;
  carBehindVisualTyreCompound: string;
  carBehindTireCompound: string;
  carBehindTireAgeLaps: number;
  actualTyreCompound: string;
  visualTyreCompound: string;
  tireCompound: string;
  tireWearLF: number;
  tireWearRF: number;
  tireWearLR: number;
  tireWearRR: number;
  tyreSurfaceTempLF: number;
  tyreSurfaceTempRF: number;
  tyreSurfaceTempLR: number;
  tyreSurfaceTempRR: number;
  tyreInnerTempLF: number;
  tyreInnerTempRF: number;
  tyreInnerTempLR: number;
  tyreInnerTempRR: number;
  tireAgeLaps: number;
  ersStorage: number;
  ersDeployMode: number | null;
  fuelRemainingLaps: number;
  carDamage: string[];
  playerPenalties: string[];
  totalPenaltySeconds: number;
  availableTires: TyreSet[];
  rejoinProjection: RejoinProjection | null;
  gamePitStopRejoinPosition: number;
  racePhase: RacePhase;
  gridPosition: number;
  resultStatus: number;
  safetyCarStatusCode: number;
  startLights: number;
  lightsOut: boolean;
  trackTemperature: number | null;
  airTemperature: number | null;
  packetCount: number;
  gamePaused: boolean;
  // Voice-engineer phase A telemetry completeness. Null = game has not
  // sent it yet; never render null as a measured zero.
  trackLength: number | null;
  sector2StartDistance: number | null;
  sector3StartDistance: number | null;
  pitSpeedLimitKmh: number | null;
  marshalZones: MarshalZone[];
  weekendStructure: string[];
  sessionLengthCode: number | null;
  ruleSetCode: number | null;
  gameModeCode: number | null;
  formulaCode: number | null;
  aiDifficulty: number | null;
  networkGame: boolean | null;
  equalCarPerformance: boolean | null;
  safetyCarPeriods: number | null;
  virtualSafetyCarPeriods: number | null;
  redFlagPeriods: number | null;
  lobbySettings: LobbySettings | null;
  lapDistance: number | null;
  totalDistance: number | null;
  currentLapTimeMs: number | null;
  safetyCarDelta: number | null;
  totalWarnings: number | null;
  cornerCuttingWarnings: number | null;
  unservedDriveThroughPens: number | null;
  unservedStopGoPens: number | null;
  pitLaneTimerActive: boolean;
  pitLaneTimeInLaneMs: number | null;
  pitStopTimerMs: number | null;
  pitStopShouldServePen: boolean | null;
  speedTrapFastestKmh: number | null;
  fuelInTankKg: number | null;
  fuelCapacityKg: number | null;
  fuelMixCode: number | null;
  drsAllowed: boolean | null;
  drsActivationDistanceM: number | null;
  fiaFlagCode: number | null;
  ersHarvestedMgukJ: number | null;
  ersHarvestedMguhJ: number | null;
  ersDeployedThisLapJ: number | null;
  pitLimiterOn: boolean | null;
  tractionControlCode: number | null;
  antiLockBrakesOn: boolean | null;
  frontBrakeBiasPercent: number | null;
  participants: Participant[];
  redFlagActive: boolean;
  chequeredFlag: boolean;
  drsEnabled: boolean | null;
  safetyCarEvent: { typeCode: number | null; eventCode: number | null } | null;
  fastestLapEvent: {
    carIndex: number | null;
    lapTimeSeconds: number | null;
  } | null;
  lastCollision: {
    carIndexA: number | null;
    carIndexB: number | null;
  } | null;
  flashbackCount: number;
  lastFlashback: {
    sessionTime: number | null;
    frameIdentifier: number | null;
  } | null;
  penaltiesResyncPending: boolean;
  qualiRun: QualiRun | null;
  qualiPlan: QualiPlan | null;
  qualiPlanMemory: QualiPlanMemory | null;
  circuitConstants: Record<string, unknown>;
  sessionAnalysis: SessionAnalysis | null;
}

/** Backend deterministic stint/session analysis (sessionAnalysis.js). */
export interface AnalysisCorner {
  key: string;
  label: string;
  currentWearPercent: number | null;
  wearRatePerLap: number | null;
  deviationFromMeanPercent: number | null;
  wearThresholdPercent?: number;
  lapsToWearThreshold?: number | null;
  thresholdLap: number | null;
  lapsToFullWear: number | null;
  avgSurfaceTempC: number | null;
  tempWindowC?: { family: string; min: number; max: number; assumed: boolean };
  tempInWindowPercent: number | null;
}
export interface AnalysisStint {
  stintId: number;
  compound: string | null;
  startLap: number;
  endLap: number;
  laps: number;
  corners: AnalysisCorner[];
  meanWearRatePerLap: number | null;
  axleWear: {
    frontRatePerLap: number | null;
    rearRatePerLap: number | null;
    rearToFrontRatio: number | null;
    frontAvgTempC: number | null;
    rearAvgTempC: number | null;
  };
  tempWindowC?: { family: string; min: number; max: number; assumed: boolean };
  pace: {
    bestLapSeconds: number | null;
    avgLapSeconds: number | null;
    degradationSecondsPerLap: number | null;
    consistencyStdDevSeconds: number | null;
    lapsUsed?: number;
    lapsExcluded?: number;
    excludedLaps?: { lap: number; kind: string }[];
    sectorLossSeconds?: (number | null)[];
    theoreticalBestSeconds?: number | null;
  };
  fuel: {
    kgPerLap: number | null;
    fuelKgNow: number | null;
    projectedLapsRemaining: number | null;
    totalUsedKg?: number | null;
  };
  ers: {
    avgDeployedPerLapJ: number | null;
    avgHarvestedPerLapJ?: number | null;
    netPerLapJ?: number | null;
    storagePercentNow: number | null;
  };
  conclusions?: { kind: string; text: string }[];
  verdict?: string | null;
  lapsData: {
    lap: number;
    stintId?: number;
    kind?: string;
    excludedFromPace?: boolean;
    lapTimeSeconds: number | null;
    wear: Record<string, number | null>;
    surfaceTempC: Record<string, number | null>;
    fuelKg: number | null;
    ersStoragePercent: number | null;
  }[];
}
export interface SessionAnalysis {
  available: boolean;
  sampleCount: number;
  stints: AnalysisStint[];
  currentStint: AnalysisStint | null;
  session?: (AnalysisStint & {
    stintCount: number;
    stintSummaries: {
      index: number; compound: string | null; startLap: number; endLap: number;
      laps: number; bestLapSeconds: number | null; avgLapSeconds: number | null;
      degradationSecondsPerLap: number | null;
      endWearPercent: Record<string, number | null>;
    }[];
  }) | null;
  conclusions: {
    kind: string;
    text: string;
    corner?: string;
    value?: number;
  }[];
  verdict?: string | null;
  sectorLossSeconds: (number | null)[];
  bestSectorTimes: (number | null)[];
  theoreticalBestSeconds?: number | null;
  grid: {
    position: number | null;
    name: string | null;
    compound: string | null;
    tyreAgeLaps: number | null;
    bestLapSeconds: number | null;
    gapToLeaderSeconds?: number | null;
    isPlayer?: boolean;
  }[];
  setup: {
    available: boolean;
    known: {
      frontBrakeBiasPercent: number | null;
      tractionControlCode: number | null;
      antiLockBrakesOn: boolean | null;
    };
    balanceProxy: {
      rearToFrontWearRatio: number | null;
      frontAvgTempC: number | null;
      rearAvgTempC: number | null;
      text: string;
    } | null;
    note: string;
  };
}

/** Backend quali run-timing result (backend/qualiRunCalculator.js). */
export interface QualiRun {
  available: boolean;
  reason: string | null;
  zone: "green" | "amber" | "red" | null;
  slackSeconds: number | null;
  neededSeconds: number | null;
  banner: string;
  recommendation?: string;
  weakestProvenance?: "measured" | "seed" | "assumed";
  setsLeft?: number;
  freshSetsLeft?: number;
}

/** Backend quali session plan (backend/qualiPlan.js). */
export interface QualiPlanRun {
  index: number;
  role: "banker" | "middle" | "final" | "only";
  departAtTimeLeftSeconds: number;
  departClock: string;
  departInSeconds: number;
  pushStartClock: string;
  compound: string;
  setWearPercent: number | null;
  setLapDeltaMs: number | null;
}

export interface QualiPlan {
  available: boolean;
  reason: string | null;
  runs: QualiPlanRun[];
  summary: string;
  runCount?: number;
  cutNote?: string | null;
  rainNote?: string | null;
  compoundNote?: string | null;
  constraintNote?: string | null;
  trafficNote?: string | null;
  weakestProvenance?: "measured" | "seed" | "assumed";
}

/** Engineer memory from backend state: survives reload/reconnect. */
export interface QualiPlanMemory {
  sessionKey: string;
  decision: "proposed" | "approved" | "ignored";
  approvedSignature: string | null;
  approvedPlan: QualiPlan | null;
  completedRuns: { role: string; departClock: string; compound: string }[];
}

export interface MarshalZone {
  startFraction: number | null;
  flag: number; // -1 unknown, 0 none, 1 green, 2 blue, 3 yellow
}

export interface LobbySettings {
  parcFermeRules: number | null;
  safetyCar: number | null;
  redFlags: number | null;
  carDamage: number | null;
  carDamageRate: number | null;
  collisions: number | null;
  cornerCuttingStringency: number | null;
  flashbackLimit: number | null;
  recoveryMode: number | null;
  formationLap: number | null;
  pitStopExperience: number | null;
  lowFuelMode: number | null;
  surfaceType: number | null;
  tyreTemperature: number | null;
  pitLaneTyreSim: number | null;
  assists: {
    steering: number | null;
    braking: number | null;
    gearbox: number | null;
    pit: number | null;
    pitRelease: number | null;
    ers: number | null;
    drs: number | null;
    dynamicRacingLine: number | null;
  };
}

export interface Participant {
  carIndex: number;
  name: string;
  teamName: string;
  aiControlled: boolean | null;
  raceNumber: number | null;
  driverId: number | null;
}

export type RacePhase =
  "waiting" | "grid" | "formation" | "lights" | "racing" | "completed" | "none";

export const initialRaceState: RaceState = {
  timestamp: 0,
  sessionStatus: "active",
  sessionUID: "",
  trackName: "",
  sessionType: "",
  sessionProfile: UNKNOWN_SESSION_PROFILE,
  sessionTimeLeft: 0,
  sessionDuration: 0,
  totalLaps: 0,
  pitStopWindowIdealLap: 0,
  pitStopWindowLatestLap: 0,
  pitStatus: "",
  pitStatusCode: 0,
  numPitStopsTaken: 0,
  weather: "",
  weatherForecast: [],
  forecastAccuracy: "",
  safetyCarStatus: "",
  currentLap: 0,
  playerPosition: 0,
  gapAhead: 0,
  carAheadLastLapTime: 0,
  gapBehind: 0,
  carBehindLastLapTime: 0,
  lastLapTime: 0,
  lapTimeHistory: [],
  bestLapTime: 0,
  bestSectorTimes: [0, 0, 0],
  lastSectorTimes: [0, 0, 0],
  gridBestLapTimes: [],
  driverStatus: -1,
  currentLapInvalid: false,
  sector: -1,
  carsOnFlyingLap: 0,
  carAheadActualTyreCompound: "",
  carAheadVisualTyreCompound: "",
  carAheadTireCompound: "",
  carAheadTireAgeLaps: 0,
  carBehindActualTyreCompound: "",
  carBehindVisualTyreCompound: "",
  carBehindTireCompound: "",
  carBehindTireAgeLaps: 0,
  actualTyreCompound: "",
  visualTyreCompound: "",
  tireCompound: "",
  tireWearLF: 0,
  tireWearRF: 0,
  tireWearLR: 0,
  tireWearRR: 0,
  tyreSurfaceTempLF: 0,
  tyreSurfaceTempRF: 0,
  tyreSurfaceTempLR: 0,
  tyreSurfaceTempRR: 0,
  tyreInnerTempLF: 0,
  tyreInnerTempRF: 0,
  tyreInnerTempLR: 0,
  tyreInnerTempRR: 0,
  tireAgeLaps: 0,
  ersStorage: 0,
  ersDeployMode: null,
  fuelRemainingLaps: 0,
  carDamage: [],
  playerPenalties: [],
  totalPenaltySeconds: 0,
  availableTires: [],
  rejoinProjection: null,
  gamePitStopRejoinPosition: 0,
  racePhase: "waiting",
  gridPosition: 0,
  resultStatus: -1,
  safetyCarStatusCode: -1,
  startLights: 0,
  lightsOut: false,
  trackTemperature: null,
  airTemperature: null,
  packetCount: 0,
  gamePaused: false,
  trackLength: null,
  sector2StartDistance: null,
  sector3StartDistance: null,
  pitSpeedLimitKmh: null,
  marshalZones: [],
  weekendStructure: [],
  sessionLengthCode: null,
  ruleSetCode: null,
  gameModeCode: null,
  formulaCode: null,
  aiDifficulty: null,
  networkGame: null,
  equalCarPerformance: null,
  safetyCarPeriods: null,
  virtualSafetyCarPeriods: null,
  redFlagPeriods: null,
  lobbySettings: null,
  lapDistance: null,
  totalDistance: null,
  currentLapTimeMs: null,
  safetyCarDelta: null,
  totalWarnings: null,
  cornerCuttingWarnings: null,
  unservedDriveThroughPens: null,
  unservedStopGoPens: null,
  pitLaneTimerActive: false,
  pitLaneTimeInLaneMs: null,
  pitStopTimerMs: null,
  pitStopShouldServePen: null,
  speedTrapFastestKmh: null,
  fuelInTankKg: null,
  fuelCapacityKg: null,
  fuelMixCode: null,
  drsAllowed: null,
  drsActivationDistanceM: null,
  fiaFlagCode: null,
  ersHarvestedMgukJ: null,
  ersHarvestedMguhJ: null,
  ersDeployedThisLapJ: null,
  pitLimiterOn: null,
  tractionControlCode: null,
  antiLockBrakesOn: null,
  frontBrakeBiasPercent: null,
  participants: [],
  redFlagActive: false,
  chequeredFlag: false,
  drsEnabled: null,
  safetyCarEvent: null,
  fastestLapEvent: null,
  lastCollision: null,
  flashbackCount: 0,
  lastFlashback: null,
  penaltiesResyncPending: false,
  qualiRun: null,
  qualiPlan: null,
  qualiPlanMemory: null,
  circuitConstants: {},
  sessionAnalysis: null,
};

interface RaceStore extends RaceState {
  isConnected: boolean;
  lastUpdateMs: number; // client clock, used for the "stale data" indicator
  setConnectionStatus: (status: boolean) => void;
  updateTelemetry: (data: Partial<RaceState>) => void;
}
const ARRAY_KEYS = [
  "weatherForecast",
  "lapTimeHistory",
  "carDamage",
  "playerPenalties",
  "availableTires",
  "bestSectorTimes",
  "lastSectorTimes",
  "gridBestLapTimes",
  "marshalZones",
  "weekendStructure",
  "participants",
] as const;

function syncLegacyCompound<T extends keyof RaceState>(
  next: Partial<RaceState>,
  data: Partial<RaceState>,
  visualKey: T,
  legacyKey: T
) {
  if (data[visualKey] !== undefined && data[legacyKey] === undefined) {
    next[legacyKey] = data[visualKey];
  } else if (data[legacyKey] !== undefined && data[visualKey] === undefined) {
    next[visualKey] = data[legacyKey];
  }
}

export const useRaceStore = create<RaceStore>((set) => ({
  ...initialRaceState,
  isConnected: false,
  lastUpdateMs: 0,
  setConnectionStatus: (isConnected) => set({ isConnected }),

  updateTelemetry: (data) =>
    set((s) => {
      const next: Partial<RaceState> = { ...data };

      // Dual compound backward-compatibility synchronization
      syncLegacyCompound(next, data, "visualTyreCompound", "tireCompound");
      syncLegacyCompound(
        next,
        data,
        "carAheadVisualTyreCompound",
        "carAheadTireCompound"
      );
      syncLegacyCompound(
        next,
        data,
        "carBehindVisualTyreCompound",
        "carBehindTireCompound"
      );

      // keep the old array reference when the content is identical, so widgets don't re-render
      for (const k of ARRAY_KEYS) {
        if (next[k] && JSON.stringify(next[k]) === JSON.stringify(s[k]))
          delete next[k];
      }
      // "fresh" = the game actually produced new data. The session clock
      // can sit frozen at 0 before the start while packets still flow,
      // so the backend packet counter counts as freshness too.
      const fresh =
        (!!data.timestamp && data.timestamp !== s.timestamp) ||
        (typeof data.packetCount === "number" &&
          data.packetCount !== s.packetCount);
      return fresh ? { ...next, lastUpdateMs: Date.now() } : next;
    }),
}));

export interface ForecastSample {
  // note the PascalCase keys
  TimeOffsetMinutes: number;
  Weather: string;
  RainPercentage: number;
}

export interface TyreSet {
  visualCompound: string;
  actualCompound?: string;
  wear: number; // %
  lapsLeft: number; // m_lifeSpan = Laps left in this tyre set
  usableLife: number; // max number of laps recommended for this compound
  // Game's own lap-time estimate vs the fitted set (ms, negative =
  // faster); null when the packet does not carry it.
  lapDeltaTimeMs?: number | null;
  recommendedSessionCode?: number | null;
  fitted?: boolean; // on the car now; counts as a usable set
}

export function parseDamage(s: string) {
  const irreparable = s.startsWith("(Irreparable)");
  const [part, v] = s.replace("(Irreparable) ", "").split(": ");
  return { part, value: v ? Number(v) : null, irreparable };
}
