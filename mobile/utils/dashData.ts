import type { RaceState } from "../store/useRaceStore";
import { parseDamage } from "../store/useRaceStore";
import type { StrategyPlan } from "../models/strategy";
import { formatGap, formatLapTime, formatTyreAgeDisplay } from "./format";
import { formatFuelMargin, getFuelStatus, type FuelStatus } from "./fuel";
import {
  getActionablePenalties,
  getSafetyCarType,
  isPitting,
} from "./tacticalAlerts";

/**
 * Pure mapper from store state to everything the dash renders.
 * Honest by construction: values the backend does not provide (live delta,
 * rejoin slot, pit loss) are never invented — pace is labelled exactly as
 * "last lap vs best", missing data renders as "—".
 */

export type DashRaceInput = RaceState & {
  isConnected: boolean;
  lastUpdateMs: number;
};

export interface StrategyInput {
  plan: StrategyPlan | null;
  status: "idle" | "loading" | "error";
  error: string | null;
  cooldownUntil: number;
}

export type ConnectionKind = "disconnected" | "waiting" | "stale" | "live";

export interface ConnectionState {
  kind: ConnectionKind;
  label: string;
  hasData: boolean;
  stale: boolean;
  ageSeconds: number | null;
}

export const STALE_AFTER_MS = 3000;

export function buildConnection(
  isConnected: boolean,
  lastUpdateMs: number,
  now: number
): ConnectionState {
  const hasData = lastUpdateMs > 0;
  const ageSeconds = hasData
    ? Math.max(0, Math.floor((now - lastUpdateMs) / 1000))
    : null;
  const stale = !isConnected || !hasData || now - lastUpdateMs > STALE_AFTER_MS;
  if (!isConnected) {
    return {
      kind: "disconnected",
      label: "DISCONNECTED · TAP TO CONFIGURE",
      hasData,
      stale,
      ageSeconds,
    };
  }
  if (!hasData) {
    return {
      kind: "waiting",
      label: "WAITING FOR DATA",
      hasData,
      stale,
      ageSeconds,
    };
  }
  if (stale) {
    return {
      kind: "stale",
      label: `STALE ${ageSeconds}s`,
      hasData,
      stale,
      ageSeconds,
    };
  }
  return { kind: "live", label: "LIVE", hasData, stale, ageSeconds };
}

export type VerdictState = "none" | "stay" | "box" | "urgent" | "outdated";

export interface Verdict {
  state: VerdictState;
  headline: string;
  lapsToGoText: string | null;
  targetCompound: string | null;
  explanation: string | null;
  metaText: string;
  outdated: boolean;
  urgent: boolean;
  gameIdealText: string | null;
  cooldownSeconds: number;
  loading: boolean;
  generateDisabled: boolean;
  generateLabel: string;
  error: string | null;
}

const OUTDATED_AFTER_LAPS = 3;

export function buildVerdict(
  strategy: StrategyInput,
  currentLap: number,
  gameIdealLap: number,
  connected: boolean,
  now: number
): Verdict {
  const { plan, status, error, cooldownUntil } = strategy;
  const cooldownSeconds = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));
  const loading = status === "loading";
  const generateDisabled = loading || cooldownSeconds > 0 || !connected;
  const generateLabel = loading
    ? "GENERATING…"
    : cooldownSeconds > 0
      ? `WAIT ${cooldownSeconds}s`
      : plan
        ? "REFRESH PLAN"
        : "GENERATE PLAN";

  const gameIdealText =
    gameIdealLap > 0 ? `GAME IDEAL LAP ${gameIdealLap}` : null;

  if (!plan) {
    return {
      state: "none",
      headline: "NO PLAN YET",
      lapsToGoText: null,
      targetCompound: null,
      explanation: null,
      metaText: "No plan yet — generate one",
      outdated: false,
      urgent: false,
      gameIdealText,
      cooldownSeconds,
      loading,
      generateDisabled,
      generateLabel,
      error,
    };
  }

  const noStop = plan.lapToBox === 0;
  const lapsToGo = plan.lapToBox - currentLap;
  const outdated =
    currentLap - plan.generatedAtLap >= OUTDATED_AFTER_LAPS ||
    (!noStop && lapsToGo < 0);
  const urgent = !noStop && !outdated && lapsToGo >= 0 && lapsToGo <= 2;

  const headline = noStop
    ? "NO MORE STOPS"
    : lapsToGo === 0
      ? "BOX THIS LAP"
      : lapsToGo > 0
        ? `BOX LAP ${plan.lapToBox}`
        : `WAS LAP ${plan.lapToBox}`;

  const lapsToGoText = noStop
    ? "STAY OUT"
    : lapsToGo > 1
      ? `IN ${lapsToGo} LAPS`
      : lapsToGo === 1
        ? "IN 1 LAP"
        : lapsToGo === 0
          ? "THIS LAP"
          : `${-lapsToGo} ${-lapsToGo === 1 ? "LAP" : "LAPS"} AGO`;

  return {
    state: outdated ? "outdated" : urgent ? "urgent" : noStop ? "stay" : "box",
    headline,
    lapsToGoText,
    targetCompound: noStop ? null : plan.newTires,
    explanation: plan.explanation || null,
    metaText:
      `Lap ${plan.generatedAtLap} · ${plan.confidence} confidence` +
      (outdated ? " · OUTDATED" : ""),
    outdated,
    urgent,
    gameIdealText,
    cooldownSeconds,
    loading,
    generateDisabled,
    generateLabel,
    error,
  };
}

export interface Pace {
  lastText: string;
  bestText: string;
  /** last − best in seconds; negative = last lap beat the previous best */
  deltaSeconds: number | null;
  deltaText: string;
  deltaTone: "good" | "bad" | "neutral";
  /** bar position −1..1 (delta clamped to ±2s) */
  barFraction: number;
  trendText: string;
  trendTone: "good" | "bad" | "neutral";
}

function signedSeconds(v: number): string {
  const sign = v > 0 ? "+" : v < 0 ? "-" : "±";
  return `${sign}${Math.abs(v).toFixed(3)}s`;
}

export function buildPace(
  lastLapTime: number,
  bestLapTime: number,
  lapTimeHistory: readonly number[],
  hasData: boolean
): Pace {
  const lastText = hasData ? formatLapTime(lastLapTime) : "--:--.---";
  const bestText = hasData ? formatLapTime(bestLapTime) : "--:--.---";

  let deltaSeconds: number | null = null;
  if (hasData && lastLapTime > 0 && bestLapTime > 0) {
    deltaSeconds = lastLapTime - bestLapTime;
  }
  const deltaTone =
    deltaSeconds === null || deltaSeconds === 0
      ? "neutral"
      : deltaSeconds < 0
        ? "good"
        : "bad";

  // Pace trend: mean of the last 3 completed laps vs the 3 before them.
  // lapTimeHistory is chronological (backend pushes completed laps).
  const valid = (lapTimeHistory ?? []).filter((t) => t > 0);
  let trendText = "TREND —";
  let trendTone: Pace["trendTone"] = "neutral";
  if (hasData && valid.length >= 6) {
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const recent = mean(valid.slice(-3));
    const before = mean(valid.slice(-6, -3));
    const diff = recent - before;
    trendText = `TREND ${signedSeconds(diff)} / LAP`;
    trendTone = diff < -0.05 ? "good" : diff > 0.05 ? "bad" : "neutral";
  }

  return {
    lastText,
    bestText,
    deltaSeconds,
    deltaText: deltaSeconds === null ? "—" : signedSeconds(deltaSeconds),
    deltaTone,
    barFraction:
      deltaSeconds === null ? 0 : Math.max(-1, Math.min(1, deltaSeconds / 2)),
    trendText,
    trendTone,
  };
}

export interface RelativeRow {
  key: "ahead" | "you" | "behind";
  /** no car there (e.g. ahead while P1): row collapses on the calm dash */
  empty: boolean;
  positionText: string;
  gapText: string;
  compound: string;
  ageText: string | null;
  lastLapText: string;
}

export interface Relative {
  ahead: RelativeRow;
  you: RelativeRow;
  behind: RelativeRow;
  stopsText: string;
  signalText: string | null;
  signalTone: "bad" | "warn";
}

export function buildRelative(race: DashRaceInput, hasData: boolean): Relative {
  const pos = race.playerPosition;
  const rival = (
    key: "ahead" | "behind",
    gap: number,
    sign: "+" | "-",
    compound: string,
    age: number,
    lastLap: number
  ): RelativeRow => ({
    key,
    empty: hasData && pos > 0 && key === "ahead" && pos <= 1,
    positionText:
      hasData && pos > 0
        ? key === "ahead"
          ? pos > 1
            ? `P${pos - 1}`
            : "AHEAD"
          : `P${pos + 1}`
        : key.toUpperCase(),
    gapText: hasData ? formatGap(gap, sign) : "—",
    compound: hasData ? compound : "",
    ageText: hasData && compound ? `${age}L` : null,
    lastLapText: hasData ? formatLapTime(lastLap) : "--:--.---",
  });

  const signals: string[] = [];
  if (hasData && race.carDamage.length > 0) {
    const parts = race.carDamage
      .map((d) => parseDamage(d).part)
      .filter(Boolean)
      .slice(0, 2)
      .join(", ");
    signals.push(
      `⚠ DAMAGE (${race.carDamage.length})${parts ? ` · ${parts}` : ""}`
    );
  }
  if (hasData && race.totalPenaltySeconds > 0) {
    signals.push(`⚠ PENALTY +${race.totalPenaltySeconds}s`);
  }

  return {
    ahead: rival(
      "ahead",
      race.gapAhead,
      "-",
      race.carAheadVisualTyreCompound || race.carAheadTireCompound,
      race.carAheadTireAgeLaps,
      race.carAheadLastLapTime
    ),
    you: {
      key: "you",
      empty: false,
      positionText: hasData && pos > 0 ? `P${pos}` : "P–",
      gapText: "YOU",
      compound: hasData ? race.visualTyreCompound || race.tireCompound : "",
      ageText: hasData ? `${race.tireAgeLaps}L` : null,
      lastLapText: hasData ? formatLapTime(race.lastLapTime) : "--:--.---",
    },
    behind: rival(
      "behind",
      race.gapBehind,
      "+",
      race.carBehindVisualTyreCompound || race.carBehindTireCompound,
      race.carBehindTireAgeLaps,
      race.carBehindLastLapTime
    ),
    stopsText: hasData ? `STOPS ${race.numPitStopsTaken}` : "STOPS —",
    signalText: signals.length > 0 ? signals.join("  ") : null,
    signalTone: "bad",
  };
}

export interface TyreCorner {
  label: "LF" | "RF" | "LR" | "RR";
  wear: number;
  surfaceTemp: number;
  innerTemp: number;
  isWorst: boolean;
}

export interface Tyres {
  compound: string;
  ageDisplay: string;
  corners: TyreCorner[];
  worst: TyreCorner;
  hasData: boolean;
}

export function buildTyres(
  race: DashRaceInput,
  showActualCompound: boolean,
  hasData: boolean
): Tyres {
  const raw: Omit<TyreCorner, "isWorst">[] = [
    {
      label: "LF",
      wear: race.tireWearLF,
      surfaceTemp: race.tyreSurfaceTempLF,
      innerTemp: race.tyreInnerTempLF,
    },
    {
      label: "RF",
      wear: race.tireWearRF,
      surfaceTemp: race.tyreSurfaceTempRF,
      innerTemp: race.tyreInnerTempRF,
    },
    {
      label: "LR",
      wear: race.tireWearLR,
      surfaceTemp: race.tyreSurfaceTempLR,
      innerTemp: race.tyreInnerTempLR,
    },
    {
      label: "RR",
      wear: race.tireWearRR,
      surfaceTemp: race.tyreSurfaceTempRR,
      innerTemp: race.tyreInnerTempRR,
    },
  ];
  const worstWear = Math.max(...raw.map((c) => c.wear || 0));
  let worstMarked = false;
  const corners: TyreCorner[] = raw.map((c) => {
    const isWorst = hasData && !worstMarked && (c.wear || 0) === worstWear;
    if (isWorst) worstMarked = true;
    return { ...c, isWorst };
  });
  const compound = race.visualTyreCompound || race.tireCompound;
  return {
    compound: hasData ? compound : "",
    ageDisplay: hasData
      ? formatTyreAgeDisplay(
          race.tireAgeLaps,
          compound,
          race.actualTyreCompound,
          showActualCompound
        )
      : "—",
    corners,
    worst: corners.find((c) => c.isWorst) ?? corners[0],
    hasData,
  };
}

export interface FuelErs {
  fuelText: string;
  fuelStatus: FuelStatus | null;
  fuelStatusLabel: string;
  /** cursor position 0..100 on the −2..+2 lap gauge */
  fuelCursorPercent: number;
  ersPercent: number | null;
  ersText: string;
}

const FUEL_STATUS_LABELS: Record<FuelStatus, string> = {
  deficit: "DEFICIT",
  caution: "CAUTION",
  safe: "SURPLUS",
};

export const ERS_MAX_JOULES = 4_000_000;

export function buildFuelErs(
  fuelRemainingLaps: number,
  ersStorage: number,
  hasData: boolean
): FuelErs {
  const fuelOk = hasData && Number.isFinite(fuelRemainingLaps);
  const status = fuelOk ? getFuelStatus(fuelRemainingLaps) : null;
  const clamped = Math.max(-2, Math.min(2, fuelOk ? fuelRemainingLaps : 0));
  const ersPercent = hasData
    ? Math.max(0, Math.min(100, (ersStorage / ERS_MAX_JOULES) * 100))
    : null;
  return {
    fuelText: fuelOk ? formatFuelMargin(fuelRemainingLaps) : "—",
    fuelStatus: status,
    fuelStatusLabel: status ? FUEL_STATUS_LABELS[status] : "NO DATA",
    fuelCursorPercent: ((clamped + 2) / 4) * 100,
    ersPercent,
    ersText: ersPercent === null ? "—" : `${ersPercent.toFixed(0)}%`,
  };
}

export type AlertTone = "bad" | "warn" | "accent";

export interface DashAlert {
  key: string;
  tone: AlertTone;
  badge: string;
  text: string;
  assertive: boolean;
}

export function buildAlerts(race: DashRaceInput): DashAlert[] {
  const alerts: DashAlert[] = [];
  getActionablePenalties(race.playerPenalties).forEach((penalty, idx) => {
    const isStopAndGo = penalty.toLowerCase().includes("stop");
    alerts.push({
      key: `penalty-${idx}`,
      tone: "bad",
      badge: "URGENT",
      text: isStopAndGo
        ? "STOP AND GO PENALTY · SERVE WITHIN 3 LAPS"
        : "DRIVE THROUGH PENALTY · SERVE WITHIN 3 LAPS",
      assertive: true,
    });
  });

  const scType = getSafetyCarType(race.safetyCarStatus);
  if (scType) {
    alerts.push({
      key: "safety-car",
      tone: "warn",
      badge: scType,
      text:
        scType === "VSC"
          ? "VIRTUAL SAFETY CAR · DELTA POSITIVE REQUIRED"
          : "SAFETY CAR · PACK FORMING · NO OVERTAKING",
      assertive: true,
    });
  }

  if (isPitting(race.pitStatus)) {
    alerts.push({
      key: "pitting",
      tone: "accent",
      badge: "PIT",
      text: "PIT LANE · SPEED LIMITER ACTIVE",
      assertive: false,
    });
  }

  return alerts;
}

export interface DashData {
  connection: ConnectionState;
  trackText: string;
  sessionText: string;
  lapText: string;
  weatherText: string;
  rainText: string;
  isCompleted: boolean;
  safetyCarActive: boolean;
  verdict: Verdict;
  pace: Pace;
  relative: Relative;
  tyres: Tyres;
  fuelErs: FuelErs;
  alerts: DashAlert[];
}

export function buildDashData(
  race: DashRaceInput,
  strategy: StrategyInput,
  showActualCompound: boolean,
  now: number
): DashData {
  const connection = buildConnection(race.isConnected, race.lastUpdateMs, now);
  const { hasData } = connection;

  const nextRain = (race.weatherForecast ?? []).find(
    (f) => f.RainPercentage > 0
  );

  return {
    connection,
    trackText: hasData && race.trackName ? race.trackName : "—",
    sessionText: hasData && race.sessionType ? race.sessionType : "—",
    lapText: `LAP ${hasData ? race.currentLap : "–"}/${
      hasData && race.totalLaps > 0 ? race.totalLaps : "–"
    }`,
    weatherText: hasData && race.weather ? race.weather.toUpperCase() : "—",
    rainText: !hasData
      ? "—"
      : nextRain
        ? `${nextRain.RainPercentage}% RAIN · ${nextRain.TimeOffsetMinutes} MIN`
        : "NO RAIN FCST",
    isCompleted: race.sessionStatus?.toLowerCase() === "completed",
    safetyCarActive: getSafetyCarType(race.safetyCarStatus) !== null,
    verdict: buildVerdict(
      strategy,
      race.currentLap,
      race.pitStopWindowIdealLap,
      race.isConnected,
      now
    ),
    pace: buildPace(
      race.lastLapTime,
      race.bestLapTime,
      race.lapTimeHistory,
      hasData
    ),
    relative: buildRelative(race, hasData),
    tyres: buildTyres(race, showActualCompound, hasData),
    fuelErs: buildFuelErs(race.fuelRemainingLaps, race.ersStorage, hasData),
    alerts: hasData ? buildAlerts(race) : [],
  };
}

/** Layout tier from window size: portrait stack vs landscape, compact height. */
export function dashTier(
  width: number,
  height: number
): {
  portrait: boolean;
  compact: boolean;
} {
  const portrait = height > width;
  return { portrait, compact: !portrait && height < 480 };
}
