import type { RaceState } from "../store/useRaceStore";
import { parseDamage } from "../store/useRaceStore";
import type { QualiAdvice, StrategyPlan } from "../models/strategy";
import type { SessionFamily } from "../store/useRaceStore";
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
  qualiAdvice?: QualiAdvice | null;
  adviceReason?: string | null;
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
/**
 * Pre-start the game sends packets in bursts (strategy menu, pausing)
 * with multi-second silences between them, and nothing on a stationary
 * grid changes anyway. A 3s threshold flickers LIVE/STALE there, so
 * pre-start gets a long grace; racing keeps the fast honest stale.
 */
export const PRESTART_STALE_AFTER_MS = 30000;

export function buildConnection(
  isConnected: boolean,
  lastUpdateMs: number,
  now: number,
  opts: { preStart?: boolean; gamePaused?: boolean } = {}
): ConnectionState {
  const hasData = lastUpdateMs > 0;
  const ageSeconds = hasData
    ? Math.max(0, Math.floor((now - lastUpdateMs) / 1000))
    : null;
  const threshold = opts.preStart ? PRESTART_STALE_AFTER_MS : STALE_AFTER_MS;
  const stale =
    !isConnected ||
    !hasData ||
    (!opts.gamePaused && now - lastUpdateMs > threshold);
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
  return {
    kind: "live",
    label: opts.gamePaused ? "PAUSED" : "LIVE",
    hasData,
    stale,
    ageSeconds,
  };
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
  /** trigger reason ("Safety car deployed") or null for manual advice */
  reason: string | null;
  showGenerate: boolean;
  /** Quali session plan in the centre panel (Sam: plan in het midden). */
  plan?: CenterPlan | null;
}

export interface CenterPlanRun {
  role: string;
  label: string;
  departClock: string;
  compound: string;
  status: "done" | "due" | "next" | "upcoming";
}

export interface CenterPlan {
  state: "proposed" | "approved" | "paused";
  runs: CenterPlanRun[];
  showApprove: boolean;
  signature: string | null;
  updated: boolean;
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
      reason: strategy.adviceReason ?? null,
      showGenerate: true,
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
    reason: strategy.adviceReason ?? null,
    showGenerate: true,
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
  // One completed lap makes last == best by construction; "±0.000s"
  // then reads as a measurement while it says nothing (rig screenshot
  // lap 2/18). A delta needs at least two laps to compare.
  const completedLaps = (lapTimeHistory ?? []).filter((x) => x > 0).length;
  if (hasData && lastLapTime > 0 && bestLapTime > 0 && completedLaps >= 2) {
    const delta = lastLapTime - bestLapTime;
    // Last lap == best lap (e.g. lap 3, lap 2 was the fastest so far)
    // is not a pace measurement either: "±0.000s" says nothing.
    deltaSeconds = Math.abs(delta) < 0.0005 ? null : delta;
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
  // Before lights out m_carPosition can still be 0 while the grid slot
  // is known; the player's own row must still label P<grid> (rig
  // 2026-12-23: P5/P7 shown, own P6 row empty).
  const pos = race.playerPosition > 0 ? race.playerPosition : race.gridPosition;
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
    // Second line of defence behind the backend gap sanity: an
    // interval that cannot exist yet this early (P6 "-65.236" in
    // lap 2) renders as an honest dash, never as a measurement.
    gapText:
      hasData && gap <= 25 + Math.max(race.currentLap, 0) * 8
        ? formatGap(gap, sign)
        : "—",
    compound: hasData ? compound : "",
    ageText: hasData && compound ? `${age}L` : null,
    lastLapText: hasData ? formatLapTime(lastLap) : "--:--.---",
  });

  const signals: string[] = [];
  if (hasData && race.carDamage.length > 0) {
    // Short part names so the signal fits the panel instead of
    // truncating mid-word ("Front Righ..." on the rig).
    const shortPart = (part: string) =>
      part
        .replace("Front Left Wing", "FL wing")
        .replace("Front Right Wing", "FR wing")
        .replace("Rear Wing", "Rear wing");
    const parts = race.carDamage
      .map((d) => shortPart(parseDamage(d).part))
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
  const compound = race.visualTyreCompound || race.tireCompound;
  // A burst of packets before CarStatus/CarTelemetry arrive leaves all
  // tyre values at 0 with no compound: that is "unknown", not a
  // measurement of 0%/0°. Fresh tyres still show 0% once a compound
  // (or any real temperature/wear) proves the data is there.
  const tyreData =
    hasData &&
    (!!compound ||
      raw.some((c) => c.wear > 0 || c.surfaceTemp > 0 || c.innerTemp > 0));
  const worstWear = Math.max(...raw.map((c) => c.wear || 0));
  let worstMarked = false;
  const corners: TyreCorner[] = raw.map((c) => {
    const isWorst = tyreData && !worstMarked && (c.wear || 0) === worstWear;
    if (isWorst) worstMarked = true;
    return { ...c, isWorst };
  });
  return {
    compound: tyreData ? compound : "",
    ageDisplay: tyreData
      ? formatTyreAgeDisplay(
          race.tireAgeLaps,
          compound,
          race.actualTyreCompound,
          showActualCompound
        )
      : "—",
    corners,
    worst: corners.find((c) => c.isWorst) ?? corners[0],
    hasData: tyreData,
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
  /** deploy mode label (NONE/MEDIUM/HOTLAP/OVERTAKE), — when unknown */
  ersModeText: string;
}

const ERS_DEPLOY_MODES: Record<number, string> = {
  0: "NONE",
  1: "MEDIUM",
  2: "HOTLAP",
  3: "OVERTAKE",
};

const FUEL_STATUS_LABELS: Record<FuelStatus, string> = {
  deficit: "DEFICIT",
  caution: "CAUTION",
  safe: "SURPLUS",
};

export const ERS_MAX_JOULES = 4_000_000;

export function buildFuelErs(
  fuelRemainingLaps: number,
  ersStorage: number,
  hasData: boolean,
  ersDeployMode?: number | null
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
    ersModeText:
      hasData && ersDeployMode != null
        ? (ERS_DEPLOY_MODES[ersDeployMode] ?? "—")
        : "—",
  };
}

export type AlertTone = "bad" | "warn" | "accent";

export interface DashAlert {
  key: string;
  tone: AlertTone;
  badge: string;
  text: string;
  assertive: boolean;
  /**
   * Material-change identity for the banner lane: an alert banner is
   * news when it appears, then expires (see AlertOverlay). It only
   * re-appears when this signature changes — rain arriving sooner or
   * much likelier, the quali clock crossing a minute boundary, a new
   * penalty — never because a number jittered by one unit.
   */
  signature: string;
}

export function buildAlerts(race: DashRaceInput): DashAlert[] {
  const alerts: DashAlert[] = [];
  const family = race.sessionProfile?.family ?? "unknown";
  if (family === "qualifying" && race.sessionProfile?.isOneShot) {
    // One-shot: single flying lap. No run-window or last-chance
    // alerts — there is no window and no second chance to manage.
    return alerts;
  }
  if (family === "qualifying") {
    const rain = (race.weatherForecast ?? []).find(
      (f) => f.RainPercentage >= 30 && f.TimeOffsetMinutes <= 10
    );
    if (rain) {
      alerts.push({
        key: "quali-rain",
        tone: "warn",
        badge: "RAIN",
        text: `${rain.RainPercentage}% RAIN IN ${rain.TimeOffsetMinutes} MIN · RUN WINDOW CLOSING`,
        assertive: true,
        // Material: rain a minute closer, or chance crossing a
        // 10-point band. A 77% -> 78% jitter is not news again.
        signature: `quali-rain:${rain.TimeOffsetMinutes}:${Math.floor(rain.RainPercentage / 10)}`,
      });
    }
    if (race.sessionTimeLeft > 0 && race.sessionTimeLeft <= 180) {
      alerts.push({
        key: "quali-last-chance",
        tone: "bad",
        badge: "CLOCK",
        text: `LAST CHANCE · ${formatClock(race.sessionTimeLeft)} LEFT`,
        assertive: true,
        // Material at each minute boundary (3 -> 2 -> 1 min left),
        // not every second the clock text ticks.
        signature: `quali-last-chance:${Math.ceil(race.sessionTimeLeft / 60)}`,
      });
    }
    return alerts;
  }
  if (family !== "race") return alerts;
  const actionablePenalties = getActionablePenalties(race.playerPenalties);
  actionablePenalties.forEach((penalty, idx) => {
    const isStopAndGo = penalty.toLowerCase().includes("stop");
    alerts.push({
      key: `penalty-${idx}`,
      tone: "bad",
      badge: "URGENT",
      text: isStopAndGo
        ? "STOP AND GO PENALTY · SERVE WITHIN 3 LAPS"
        : "DRIVE THROUGH PENALTY · SERVE WITHIN 3 LAPS",
      assertive: true,
      // A second actionable penalty arriving is material news.
      signature: `penalty:${idx}:${isStopAndGo ? "stop-go" : "drive-through"}:${actionablePenalties.length}`,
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
      signature: `safety-car:${scType}`,
    });
  }

  if (isPitting(race.pitStatus)) {
    alerts.push({
      key: "pitting",
      tone: "accent",
      badge: "PIT",
      text: "PIT LANE · SPEED LIMITER ACTIVE",
      assertive: false,
      signature: "pitting",
    });
  }

  return alerts;
}

export interface QualiData {
  clockText: string;
  clockTone: "good" | "warn" | "bad" | "neutral";
  positionText: string;
  bestText: string;
  cutText: string;
  marginText: string;
  marginTone: "good" | "bad" | "neutral";
  trafficText: string;
  setsText: string;
}

export interface QualiPlanDecisionInput {
  decision: "proposed" | "approved" | "ignored";
  approvedSignature: string | null;
  completedRoles?: string[];
  approvedPlan?: DashRaceInput["qualiPlan"];
}

/** Material identity of a plan: run count, roles, departure clocks. */
export function qualiPlanSignature(
  plan: DashRaceInput["qualiPlan"]
): string | null {
  if (!plan?.available || plan.runs.length === 0) return null;
  return plan.runs
    .map((r) => `${r.role}@${r.departClock}:${r.compound}`)
    .join("|");
}

/**
 * Centre-panel session plan. The plan is the strategy, so it lives
 * in the middle (Sam 2026-12-28), full and readable: every run with
 * OUT clock, role and set. Returns null when there is no plan to
 * show (ignored, one-shot, unavailable) — then the normal quali
 * verdict + GENERATE RUN PLAN return.
 */
export function buildCenterPlan(
  race: DashRaceInput,
  hasData: boolean,
  decisionInput?: QualiPlanDecisionInput
): { plan: CenterPlan; headline: string; reason: string; explanation: string | null; urgent: boolean } | null {
  const plan = race.qualiPlan;
  if (!hasData || !plan || race.sessionProfile?.isOneShot) return null;
  const decision = decisionInput?.decision ?? "proposed";
  if (decision === "ignored") return null;
  const completed = new Set(decisionInput?.completedRoles ?? []);
  const inGarage = race.driverStatus === 0;

  const toRuns = (runs: NonNullable<DashRaceInput["qualiPlan"]>["runs"]): CenterPlanRun[] => {
    let nextMarked = false;
    return runs.map((r) => {
      let status: CenterPlanRun["status"];
      if (completed.has(r.role)) status = "done";
      else if (r.departInSeconds <= 0) status = "due";
      else if (!nextMarked) { status = "next"; nextMarked = true; }
      else status = "upcoming";
      return {
        role: r.role,
        label: r.role.toUpperCase(),
        departClock: r.departClock,
        compound: r.compound.toUpperCase(),
        status,
      };
    });
  };

  if (!plan.available) {
    if (plan.reason !== "red-flag") return null;
    const snapshot = decisionInput?.approvedPlan;
    return {
      plan: {
        state: "paused",
        runs: snapshot?.available ? toRuns(snapshot.runs) : [],
        showApprove: false,
        signature: decisionInput?.approvedSignature ?? null,
        updated: false,
      },
      headline: "PLAN PAUSED",
      reason: decision === "approved" ? "RED FLAG · PLAN REMEMBERED" : "RED FLAG",
      explanation: plan.summary,
      urgent: false,
    };
  }

  const signature = qualiPlanSignature(plan);
  const updated =
    decision === "approved" &&
    decisionInput?.approvedSignature != null &&
    signature !== decisionInput.approvedSignature;
  // Completed runs from the approved snapshot stay visible above the
  // reshaped remainder, so the remembered plan reads as one story.
  const snapshotDone = (decisionInput?.approvedPlan?.runs ?? []).filter(
    (r) => completed.has(r.role) && !plan.runs.some((c) => c.role === r.role)
  );
  const runs = [...toRuns(snapshotDone), ...toRuns(plan.runs)];
  // Rain first: it is the reason the schedule looks like it does.
  const notes = [plan.rainNote, plan.compoundNote, plan.constraintNote, plan.trafficNote, plan.cutNote].filter(Boolean).join(" ");

  if (decision === "proposed") {
    return {
      plan: { state: "proposed", runs, showApprove: inGarage, signature, updated: false },
      headline: "PLAN READY",
      reason: `SESSION PLAN · ${plan.runs.length} RUN${plan.runs.length === 1 ? "" : "S"}`,
      explanation: notes || plan.summary,
      // A plan whose first run is due now (rain urgency) reads
      // urgent, agreeing with the OUT LAP NOW verdict it replaces.
      urgent: inGarage && (plan.runs[0]?.departInSeconds ?? 1) <= 0,
    };
  }

  const next = plan.runs.find((r) => r.departInSeconds > 0 && !completed.has(r.role));
  const due = plan.runs.find((r) => r.departInSeconds <= 0 && !completed.has(r.role));
  let headline: string;
  let urgent = false;
  if (due && inGarage) {
    headline = `OUT NOW · ${due.role.toUpperCase()}`;
    urgent = true;
  } else if (next) {
    headline = `NEXT ${next.role.toUpperCase()} OUT IN ${formatClock(next.departInSeconds)}`;
  } else if (due) {
    headline = `${due.role.toUpperCase()} RUN UNDERWAY`;
  } else {
    headline = "PLAN DONE";
  }
  return {
    plan: { state: "approved", runs, showApprove: false, signature, updated },
    headline,
    reason: updated ? "PLAN UPDATED" : "SESSION PLAN · APPROVED",
    explanation: notes || null,
    urgent,
  };
}

export function formatClock(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return "—";
  const m = Math.floor(totalSeconds / 60);
  const sec = Math.floor(totalSeconds % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
}

export function buildQuali(
  race: DashRaceInput,
  hasData: boolean,
): QualiData {
  const timeLeft = hasData ? race.sessionTimeLeft : 0;
  const cutPosition = race.sessionProfile?.cutPosition ?? null;
  const times = (race.gridBestLapTimes ?? []).filter((t) => t > 0);
  let cutText = "NO CUT";
  let marginText = "—";
  let marginTone: QualiData["marginTone"] = "neutral";
  if (cutPosition) {
    if (times.length >= cutPosition) {
      const cutTime = [...times].sort((a, b) => a - b)[cutPosition - 1];
      cutText = `CUT P${cutPosition} ${formatLapTime(cutTime)}`;
      if (race.bestLapTime > 0) {
        const margin = cutTime - race.bestLapTime;
        marginText = `${margin >= 0 ? "-" : "+"}${Math.abs(margin).toFixed(3)}s ${margin >= 0 ? "IN" : "OUT"}`;
        marginTone = margin >= 0 ? "good" : "bad";
      } else {
        marginText = "NO TIME SET";
        marginTone = "bad";
      }
    } else {
      cutText = `CUT P${cutPosition} · ${times.length} TIMES`;
      marginText = race.bestLapTime > 0 ? "WAITING FOR TIMES" : "NO TIME SET";
    }
  }
  const oneShot = race.sessionProfile?.isOneShot ?? false;
  if (oneShot) {
    // No cut, no sets to manage, no traffic window: one lap.
    cutText = "—";
    marginText = race.bestLapTime > 0 ? "TIME SET" : "NO TIME SET";
    marginTone = race.bestLapTime > 0 ? "good" : "neutral";
  }
  const sets = race.availableTires ?? [];
  const softSets = sets.filter((t) =>
    (t.visualCompound || "").toLowerCase().includes("soft")
  ).length;
  return {
    clockText: formatClock(timeLeft),
    clockTone:
      timeLeft <= 0
        ? "neutral"
        : timeLeft <= 60
          ? "bad"
          : timeLeft <= 300
            ? "warn"
            : "good",
    positionText:
      hasData && race.playerPosition > 0 ? `P${race.playerPosition}` : "P–",
    bestText: hasData ? formatLapTime(race.bestLapTime) : "--:--.---",
    cutText,
    marginText,
    marginTone,
    trafficText: oneShot
      ? "—"
      : hasData
        ? `${race.carsOnFlyingLap ?? 0} ON FLYING LAPS`
        : "—",
    setsText: oneShot
      ? "—"
      : hasData
        ? sets.length > 0
          ? `${sets.length} SETS LEFT${softSets > 0 ? ` · ${softSets} SOFT` : ""}`
          : "NO SETS LEFT"
        : "—",
  };
}

export interface SectorData {
  label: string;
  lastText: string;
  bestText: string;
  deltaText: string;
  deltaTone: "good" | "bad" | "neutral";
}

export function buildSectors(
  race: DashRaceInput,
  hasData: boolean
): SectorData[] {
  return [0, 1, 2].map((i) => {
    const last = hasData ? (race.lastSectorTimes?.[i] ?? 0) : 0;
    const best = hasData ? (race.bestSectorTimes?.[i] ?? 0) : 0;
    const delta = last > 0 && best > 0 ? last - best : null;
    return {
      label: `S${i + 1}`,
      lastText: last > 0 ? last.toFixed(3) : "—",
      bestText: best > 0 ? best.toFixed(3) : "—",
      deltaText:
        delta === null ? "—" : `${delta > 0 ? "+" : ""}${delta.toFixed(3)}`,
      deltaTone:
        delta === null || delta === 0 ? "neutral" : delta < 0 ? "good" : "bad",
    };
  });
}

export type PromptKey =
  | "BOX_THIS_LAP"
  | "TYRE_STATUS"
  | "CROSSOVER"
  | "REJOIN"
  | "OUT_NOW"
  | "RUN"
  | "TRAFFIC"
  | "TYRES_LEFT"
  | "WEATHER";

export interface PromptDef {
  key: PromptKey;
  label: string;
  hint: string;
}

/** Prompts per family: never ask what the session cannot answer. */
export function promptsForFamily(
  family: SessionFamily,
  isOneShot = false
): PromptDef[] {
  if (family === "qualifying" && isOneShot) {
    // Single flying lap: nothing to plan. Only calm deterministic
    // info prompts, like practice/TT.
    return [
      { key: "TYRE_STATUS", label: "TYRES?", hint: "wear and temperature" },
      { key: "WEATHER", label: "WEATHER?", hint: "rain timing" },
    ];
  }
  switch (family) {
    case "race":
      return [
        { key: "BOX_THIS_LAP", label: "BOX?", hint: "plan" },
        { key: "TYRE_STATUS", label: "TYRES?", hint: "wear and temperature" },
        { key: "CROSSOVER", label: "CROSSOVER?", hint: "weather" },
        { key: "REJOIN", label: "REJOIN?", hint: "gaps" },
      ];
    case "qualifying":
      return [
        { key: "RUN", label: "RUN?", hint: "time for another run" },
        { key: "TRAFFIC", label: "TRAFFIC?", hint: "cars on flying laps" },
        { key: "TYRES_LEFT", label: "TYRES LEFT?", hint: "sets remaining" },
        { key: "WEATHER", label: "WEATHER?", hint: "rain timing" },
      ];
    case "practice":
    case "time-trial":
      return [
        { key: "TYRE_STATUS", label: "TYRES?", hint: "wear and temperature" },
        { key: "WEATHER", label: "WEATHER?", hint: "rain timing" },
      ];
    default:
      return [];
  }
}

const QUALI_HEADLINES: Record<QualiAdvice["action"], string> = {
  OUT_NOW: "OUT LAP NOW",
  WAIT: "WAIT",
  FINAL_RUN: "FINAL RUN",
  STAY_IN: "STAY IN",
  PUSH: "PUSH",
  PREP: "PREP LAP",
  COOL_TYRES: "COOL TYRES",
  ABORT_RUN: "ABORT RUN",
  BOX_THIS_LAP: "BOX THIS LAP",
};

const QUALI_URGENT_ACTIONS = new Set<QualiAdvice["action"]>([
  "OUT_NOW",
  "FINAL_RUN",
  "PUSH",
  "ABORT_RUN",
]);

export function buildQualiVerdict(
  strategy: StrategyInput,
  connected: boolean,
  now: number,
  race?: DashRaceInput,
  hasData = false,
  planDecision?: QualiPlanDecisionInput
): Verdict {
  const base = buildVerdict({ ...strategy, plan: null }, 0, 0, connected, now);
  // The session plan is the strategy: while proposed/approved/paused
  // it owns the centre panel. No simultaneous OUT LAP NOW shout, no
  // duplicate GENERATE RUN PLAN button. Ignored/no plan falls through
  // to the normal quali advice verdict below.
  const center = race ? buildCenterPlan(race, hasData, planDecision) : null;
  if (center) {
    const advice = strategy.qualiAdvice ?? null;
    const flyingLap =
      race?.driverStatus === 1 &&
      race.sessionTimeLeft > 0 &&
      race.sessionTimeLeft < (race.bestLapTime > 0 ? race.bestLapTime : 60);
    const onTrackCall =
      center.plan.state === "approved" &&
      race !== undefined &&
      race.driverStatus >= 2 &&
      advice !== null &&
      ["PUSH", "PREP", "COOL_TYRES", "ABORT_RUN", "BOX_THIS_LAP"].includes(advice.action);
    return {
      ...base,
      state: center.urgent ? "urgent" : "stay",
      headline: flyingLap ? "PUSH" : onTrackCall ? QUALI_HEADLINES[advice.action] : center.headline,
      lapsToGoText: null,
      targetCompound: null,
      explanation: center.explanation,
      reason: center.reason,
      urgent: center.urgent,
      showGenerate: false,
      generateLabel: "",
      plan: center.plan,
    };
  }
  const advice = strategy.qualiAdvice ?? null;
  // Already on a flying lap: never ABORT for out+lap time maths —
  // that logic is for leaving the garage. Lap started before the
  // flag counts; finish it. No GENERATE mid-lap or in the final
  // minute either.
  if (
    race?.driverStatus === 1 &&
    race.sessionTimeLeft > 0 &&
    race.sessionTimeLeft < (race.bestLapTime > 0 ? race.bestLapTime : 60)
  ) {
    return {
      ...base,
      state: "urgent",
      headline: "PUSH",
      lapsToGoText: null,
      targetCompound: null,
      explanation: "Finish the lap — started before the flag, it counts",
      reason: "FLYING LAP",
      urgent: true,
      showGenerate: false,
      generateLabel: "",
      plan: null,
    };
  }
  if (!advice) {
    return {
      ...base,
      headline: "NO RUN PLAN YET",
      metaText: "No run plan yet",
    };
  }
  return {
    ...base,
    state: QUALI_URGENT_ACTIONS.has(advice.action)
      ? "urgent"
      : advice.action === "BOX_THIS_LAP"
        ? "box"
        : "stay",
    headline: QUALI_HEADLINES[advice.action],
    lapsToGoText:
      advice.action === "WAIT" && advice.inMinutes > 0
        ? `IN ${advice.inMinutes} MIN`
        : advice.action === "FINAL_RUN" && advice.inMinutes > 0
          ? `IN ${advice.inMinutes} MIN`
          : null,
    targetCompound: advice.compound === "Current" ? null : advice.compound,
    explanation: advice.explanation || null,
    urgent: QUALI_URGENT_ACTIONS.has(advice.action),
    generateLabel: base.generateLabel.replace("PLAN", "RUN PLAN"),
    // No GENERATE mid-lap (any lap kind) or when rain has killed
    // the session's dry running (Sam rig: in-lap, 73% rain in 5).
    showGenerate: !(
      race &&
      ((race.sessionTimeLeft > 0 && race.sessionTimeLeft <= 60) ||
        (race.driverStatus >= 1 && race.driverStatus <= 4) ||
        (race.weatherForecast ?? []).some(
          (f) => f.RainPercentage >= 50 && f.TimeOffsetMinutes * 60 <= race.sessionTimeLeft
        ))
    ),
    plan: null,
  };
}

/** Calm verdict for families without AI: honest headline, no generate. */
export function buildCalmVerdict(
  family: SessionFamily,
  race: DashRaceInput,
  hasData: boolean
): Verdict {
  const rawPaceDelta =
    hasData && race.lastLapTime > 0 && race.bestLapTime > 0
      ? race.lastLapTime - race.bestLapTime
      : null;
  const paceDelta =
    rawPaceDelta !== null && Math.abs(rawPaceDelta) < 0.0005
      ? null
      : rawPaceDelta;
  const headline =
    family === "time-trial"
      ? paceDelta !== null
        ? `${paceDelta > 0 ? "+" : ""}${paceDelta.toFixed(3)}s`
        : "TIME TRIAL"
      : family === "practice"
        ? "PRACTICE"
        : family === "qualifying"
          ? "ONE-SHOT"
          : "WAITING FOR SESSION";
  return {
    state: "none",
    headline,
    lapsToGoText: null,
    targetCompound: null,
    explanation:
      family === "time-trial"
        ? paceDelta !== null
          ? "Last lap vs your best"
          : "Set a lap to see your delta"
        : family === "practice"
          ? "Long-run pace and tyre wear"
          : family === "qualifying"
            ? null
            : "The game sends little data in menus",
    metaText: "",
    outdated: false,
    urgent: false,
    gameIdealText: null,
    cooldownSeconds: 0,
    loading: false,
    generateDisabled: true,
    generateLabel: "",
    error: null,
    reason: null,
    showGenerate: false,
  };
}

export interface DashData {
  family: SessionFamily;
  racePhase: string;
  prompts: PromptDef[];
  quali: QualiData;
  sectors: SectorData[];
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

export function isPreStart(phase: string | undefined): boolean {
  return phase === "grid" || phase === "formation" || phase === "lights";
}

/**
 * Calm pre-start verdict: grid slot, compound, tyre-temperature window
 * and conditions — only what the game actually sends before lights out.
 * GENERATE stays available so the opening plan is ready at the start.
 */
export function buildPreStartVerdict(
  race: DashRaceInput,
  strategy: StrategyInput,
  now: number
): Verdict {
  const base = buildVerdict(
    { ...strategy, plan: null },
    0,
    race.pitStopWindowIdealLap,
    race.isConnected,
    now
  );
  const grid =
    race.gridPosition > 0
      ? race.gridPosition
      : race.playerPosition > 0
        ? race.playerPosition
        : null;
  const headline =
    race.racePhase === "formation"
      ? "FORMATION LAP"
      : race.racePhase === "lights"
        ? `LIGHTS ${race.startLights ?? 0}/5`
        : grid
          ? `GRID P${grid}`
          : "ON THE GRID";
  const inners = [
    race.tyreInnerTempLF,
    race.tyreInnerTempRF,
    race.tyreInnerTempLR,
    race.tyreInnerTempRR,
  ].filter((v) => v > 0);
  const inWindow = inners.filter((v) => v >= 85 && v <= 100).length;
  const tyreText =
    inners.length > 0
      ? inWindow === inners.length
        ? "Tyres in window"
        : `Tyres ${inWindow}/${inners.length} in window`
      : null;
  const conditions =
    race.trackTemperature !== null && race.trackTemperature !== undefined
      ? `Track ${race.trackTemperature}°C`
      : race.weather
        ? race.weather
        : null;
  const plan = strategy.plan;
  const planText = plan
    ? plan.lapToBox > 0
      ? `Plan: box lap ${Math.max(plan.lapToBox, 2)} ${plan.newTires}${
          plan.explanation ? ` · ${plan.explanation}` : ""
        }`
      : "Plan: no stop"
    : null;
  const explanation =
    [planText, tyreText, conditions].filter(Boolean).join(" · ") || null;
  return {
    ...base,
    state: race.racePhase === "lights" ? "urgent" : "stay",
    headline,
    lapsToGoText: grid && race.racePhase !== "grid" ? `P${grid}` : null,
    targetCompound: null,
    explanation,
    metaText:
      race.racePhase === "formation"
        ? "Warm the tyres, plan ready at lights out"
        : "Opening plan can be generated now",
    urgent: race.racePhase === "lights",
  };
}

export function buildDashData(
  race: DashRaceInput,
  strategy: StrategyInput,
  showActualCompound: boolean,
  now: number,
  planDecision?: QualiPlanDecisionInput
): DashData {
  const preStart = isPreStart(race.racePhase);
  const family = race.sessionProfile?.family ?? "unknown";
  const connection = buildConnection(race.isConnected, race.lastUpdateMs, now, {
    // Unknown family = menus/grid before the Session packet: the game
    // sends little or nothing there (spec: Motion only while the
    // player is in control), so the long pre-start grace applies too
    // instead of flickering to STALE seconds after a stray packet.
    preStart: preStart || family === "unknown",
    gamePaused: race.gamePaused,
  });
  const { hasData } = connection;

  const nextRain = (race.weatherForecast ?? []).find(
    (f) => f.RainPercentage > 0
  );

  // On the grid the Session packet may not have arrived yet (bursty
  // packets in the strategy menu), leaving family "unknown" while the
  // phase already proves a race grid. The grid state wins over the
  // honest-empty unknown state; a known non-race family never does.
  const gridState = preStart && (family === "race" || family === "unknown");
  const data: DashData = {
    family,
    racePhase: race.racePhase ?? "waiting",
    prompts: promptsForFamily(
      gridState ? "race" : family,
      race.sessionProfile?.isOneShot ?? false
    ),
    quali: buildQuali(race, hasData),
    sectors: buildSectors(race, hasData),
    connection,
    trackText: hasData && race.trackName ? race.trackName : "—",
    sessionText: hasData && race.sessionType ? race.sessionType : "—",
    lapText:
      gridState && hasData
        ? race.racePhase === "formation"
          ? "FORMATION LAP"
          : race.racePhase === "lights"
            ? `LIGHTS ${race.startLights ?? 0}/5`
            : "ON THE GRID"
        : race.sessionProfile?.isTimedSession &&
            hasData &&
            race.sessionTimeLeft > 0
          ? formatClock(race.sessionTimeLeft)
          : `LAP ${hasData ? race.currentLap : "–"}/${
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
    verdict:
      gridState && hasData
        ? {
            ...buildPreStartVerdict(race, strategy, now),
            // No session packet yet = no AI mode/track to plan with;
            // hide GENERATE until the session identifies itself.
            ...(family === "unknown"
              ? { showGenerate: false, generateDisabled: true }
              : {}),
          }
        : family === "race"
          ? buildVerdict(
              strategy,
              race.currentLap,
              race.pitStopWindowIdealLap,
              race.isConnected,
              now
            )
          : family === "qualifying" && !race.sessionProfile?.isOneShot
            ? buildQualiVerdict(strategy, race.isConnected, now, race, hasData, planDecision)
            : buildCalmVerdict(family, race, hasData),
    pace: buildPace(
      race.lastLapTime,
      race.bestLapTime,
      race.lapTimeHistory,
      hasData
    ),
    relative: buildRelative(race, hasData),
    tyres: buildTyres(race, showActualCompound, hasData),
    fuelErs: buildFuelErs(
      race.fuelRemainingLaps,
      race.ersStorage,
      hasData,
      race.ersDeployMode
    ),
    alerts: hasData ? buildAlerts(race) : [],
  };
  // Stale must reach the verdict, not just the pill: a plan computed
  // from old data is labelled as last-known with its age (the whole
  // main area is also dimmed in DashView).
  // Re-validate the standing plan against current telemetry: a plan
  // is only guardrail-checked when generated, so one made before the
  // session identified itself (or before damage) could keep saying
  // NO MORE STOPS while a mandatory stop is owed. The dash never
  // shows that headline in that state.
  if (
    hasData &&
    family === "race" &&
    !preStart &&
    strategy.plan &&
    strategy.plan.lapToBox === 0 &&
    race.totalLaps > 10 &&
    (race.numPitStopsTaken ?? 0) === 0 &&
    !/rain|storm|wet/i.test(race.weather ?? "")
  ) {
    data.verdict = {
      ...data.verdict,
      state: "outdated",
      headline: "STOP STILL OWED",
      lapsToGoText: "STAY OUT FOR NOW",
      explanation: "Mandatory stop still to make — refresh plan",
      outdated: true,
    };
  } else if (
    hasData &&
    race.carDamage.length > 0 &&
    data.verdict.explanation &&
    /no stop needed/i.test(data.verdict.explanation)
  ) {
    // "DAMAGE RECEIVED / no stop needed" reads as a contradiction;
    // name the damage in the call itself.
    data.verdict = {
      ...data.verdict,
      explanation: "Damage noted — stay out, monitor it",
    };
  }
  if (connection.stale && hasData && strategy.plan) {
    data.verdict = {
      ...data.verdict,
      outdated: true,
      metaText: `STALE ${connection.ageSeconds ?? "?"}s · last known plan`,
    };
  }
  return data;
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
