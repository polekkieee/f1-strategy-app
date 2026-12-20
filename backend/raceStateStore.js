// raceStateStore.js
import { UNKNOWN_SESSION_PROFILE } from "./sessionProfile.js";
export function createInitialState() {
  return {
    timestamp: 0,
    sessionStatus: "active",
    sessionUID: "",
    trackName: "",
    sessionType: "",
    sessionProfile: { ...UNKNOWN_SESSION_PROFILE },
    sessionTimeLeft: 0,
    sessionDuration: 0,
    totalLaps: 0,
    pitStopWindowIdealLap: 0,
    pitStopWindowLatestLap: 0,
    pitStatus: "",
    pitStatusCode: 0, // m_pitStatus: 0 none, 1 pit lane, 2 pit area
    numPitStopsTaken: 0,
    weather: "",
    weatherForecast: [],
    forecastAccuracy: "",
    safetyCarStatus: "",
    currentLap: 0,
    playerPosition: 0,
    carAheadIndex: -1,
    carBehindIndex: -1,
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
    currentLapInvalid: false, // m_currentLapInvalid: lap already invalidated
    sector: -1, // m_sector: 0/1/2, -1 = unknown
    carsOnFlyingLap: 0,
    carAheadActualTyreCompound: "",
    carAheadVisualTyreCompound: "",
    carAheadTireAgeLaps: 0,
    carBehindActualTyreCompound: "",
    carBehindVisualTyreCompound: "",
    carBehindTireAgeLaps: 0,
    actualTyreCompound: "",
    visualTyreCompound: "",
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
    fuelRemainingLaps: 0,
    carDamage: [],
    playerPenalties: [],
    totalPenaltySeconds: 0,
    availableTires: [],
    // Whole-field snapshot for rejoin-traffic maths (rejoinTraffic.js):
    // one entry per active car, merged from LapData + CarStatus.
    fieldCars: [],
    rejoinProjection: null,
    gamePitStopRejoinPosition: 0, // game's own prediction, 0 = unknown
  };
}

export function resetState(state) {
  for (const k of Object.keys(state)) delete state[k];
  return Object.assign(state, createInitialState());
}

class RaceStateStore {
  static #instance;
  #state;
  #listeners;

  constructor() {
    if (RaceStateStore.#instance) {
      return RaceStateStore.#instance;
    }

    this.#listeners = new Set();
    this.#state = createInitialState();

    RaceStateStore.#instance = this;
  }

  // Get the current state
  get state() {
    return this.#state;
  }

  reset() {
    resetState(this.#state);
    this.#notify();
  }

  // Pass a callback to safely mutate the state
  mutate(updaterFn) {
    updaterFn(this.#state);
    this.#notify();
  }

  // Observer pattern for event-driven reactions (e.g., logging a penalty the moment it happens)
  subscribe(listenerFn) {
    this.#listeners.add(listenerFn);
    return () => this.#listeners.delete(listenerFn); // Return unsubscribe function
  }

  #notify() {
    for (const listener of this.#listeners) {
      try {
        listener(this.#state);
      } catch (error) {
        // One broken listener must not block the others or the caller.
        console.error("Race state listener error:", error.message);
      }
    }
  }
}

// Export the single instance
export const raceStore = new RaceStateStore();
