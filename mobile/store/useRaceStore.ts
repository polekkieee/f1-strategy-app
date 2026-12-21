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
  assumedPitLossSeconds: number;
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
}

export type RacePhase =
  "waiting" | "grid" | "formation" | "lights" | "racing" | "completed" | "none";

const initialState: RaceState = {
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
  ...initialState,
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
  wear: number; // %
  lapsLeft: number; // m_lifeSpan = Laps left in this tyre set
  usableLife: number; // max number of laps recommended for this compound
}

export function parseDamage(s: string) {
  const irreparable = s.startsWith("(Irreparable)");
  const [part, v] = s.replace("(Irreparable) ", "").split(": ");
  return { part, value: v ? Number(v) : null, irreparable };
}
