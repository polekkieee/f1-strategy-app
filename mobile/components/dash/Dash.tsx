import { useMemo } from "react";
import {
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useShallow } from "zustand/react/shallow";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  dashPadding,
  ZERO_INSETS,
  type EdgeInsets,
} from "../../utils/safeArea";
import { initialRaceState, useRaceStore } from "../../store/useRaceStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import { useStrategyStore } from "../../store/useStrategyStore";
import { usePostRaceStore } from "../../store/usePostRaceStore";
import { useAnalysisStore } from "../../store/useAnalysisStore";
import {
  decisionForSession,
  useQualiPlanStore,
} from "../../store/useQualiPlanStore";
import { useNow } from "../../hooks/useNow";
import { sendQualiPlanDecision } from "../../services/strategyApi";
import {
  buildDashData,
  dashTier,
  type DashAlert,
  type DashData,
} from "../../utils/dashData";
import type { PromptKey } from "../../utils/dashData";
import { palette, spacing } from "../../ui/theme";
import { StatusStrip } from "./StatusStrip";
import { RelativePanel } from "./RelativePanel";
import { VerdictPanel } from "./VerdictPanel";
import { TyrePanel } from "./TyrePanel";
import { FuelErsPanel } from "./FuelErsPanel";
import { PromptStrip } from "./PromptStrip";
import { AlertSideLines, BannerLane, useFreshAlerts } from "./AlertOverlay";
import { QualiPanel, SectorPanel } from "./SessionPanels";

export interface DashViewProps {
  data: DashData;
  compact: boolean;
  portrait: boolean;
  /** transient radio answer banner (null = hidden) */
  radioBanner?: string | null;
  /**
   * Alerts fresh enough for the banner lane (see useFreshAlerts).
   * Defaults to all active alerts; side lines always use the full
   * active list so an expired warning stays visible as side lines.
   */
  bannerAlerts?: DashAlert[];
  /** real device safe-area insets; root padding derives from these */
  insets?: EdgeInsets;
  onPrompt: (key: PromptKey) => void;
  onGenerate: () => void;
  onOpenSettings: () => void;
  onOpenSummary: () => void;
  showAnalysis?: boolean;
  onOpenAnalysis?: () => void;
  onApprovePlan?: () => void;
  onIgnorePlan?: () => void;
}

/**
 * The one primary dash (ADR-0004 single canvas). Landscape:
 *   status strip / RELATIVE | VERDICT+pace | TYRES over FUEL·ERS / prompts
 * Portrait: same priority order as a vertical stack, never shrunk.
 * Alerts and the radio banner live in a reserved lane in the layout
 * flow between the dash area and the prompt strip: always present,
 * fixed height, so a banner can never cover the primary CTA or the
 * headline and the CTA never jumps when a banner comes or goes.
 */
export function DashView({
  data,
  compact,
  portrait,
  radioBanner = null,
  bannerAlerts,
  insets = ZERO_INSETS,
  onPrompt,
  onGenerate,
  onOpenSettings,
  onOpenSummary,
  showAnalysis = false,
  onOpenAnalysis,
  onApprovePlan,
  onIgnorePlan,
}: DashViewProps) {
  const stale = data.connection.stale;
  const pad = dashPadding(insets, { compact, portrait });

  const statusStrip = (
    <StatusStrip
      connection={data.connection}
      lapText={data.lapText}
      rainText={data.rainText.includes("% RAIN") ? data.rainText : null}
      isCompleted={data.isCompleted}
      compact={compact}
      onOpenSettings={onOpenSettings}
      onOpenSummary={onOpenSummary}
      showAnalysis={showAnalysis}
      onOpenAnalysis={onOpenAnalysis}
    />
  );

  const bannerLane = (
    <BannerLane
      alerts={bannerAlerts ?? data.alerts}
      radioBanner={radioBanner}
      compact={compact}
      portrait={portrait}
    />
  );

  const promptStrip = (
    <PromptStrip
      prompts={data.prompts}
      compact={compact}
      portrait={portrait}
      onPrompt={onPrompt}
    />
  );

  // Family blocks: race keeps relative/fuel; qualifying swaps in clock+cut
  // and drops fuel; TT/practice swap in sectors; unknown stays honest-empty.
  // Exception: a pre-start phase with unknown family is a race grid whose
  // Session packet has not arrived yet — relative, not sectors.
  const gridState =
    (data.racePhase === "grid" ||
      data.racePhase === "formation" ||
      data.racePhase === "lights") &&
    (data.family === "race" || data.family === "unknown");
  const leftPanel =
    data.family === "qualifying" ? (
      <QualiPanel quali={data.quali} compact={compact} />
    ) : data.family === "time-trial" || data.family === "practice" ? (
      <SectorPanel sectors={data.sectors} compact={compact} />
    ) : (
      // Race, grid-with-unknown-family, and plain unknown: relative
      // (honest placeholders when empty), never an empty sector panel
      // pretending this is TT/practice.
      <RelativePanel relative={data.relative} compact={compact} />
    );
  const showFuel = data.family === "race" || data.family === "practice";
  // Compound + age header above the tyres only where the left panel
  // does not already show them: race/grid/unknown have the relative
  // panel with compound + age next to the player's position, so there
  // the header is duplicate and its height goes to the tyre boxes.
  // Qualifying/TT/practice swap in clock/sectors, so it stays there.
  const showTyreHeader =
    data.family === "qualifying" ||
    data.family === "time-trial" ||
    data.family === "practice";

  if (portrait) {
    return (
      <View style={[s.root, s.rootPortrait, pad]}>
        {statusStrip}
        <ScrollView
          style={s.portraitScroll}
          contentContainerStyle={[s.portraitContent, stale && s.staleDim]}
          showsVerticalScrollIndicator={false}
        >
          <View style={s.portraitVerdict}>
            <VerdictPanel
              verdict={data.verdict}
              pace={data.pace}
              onGenerate={onGenerate}
              onApprovePlan={onApprovePlan}
              onIgnorePlan={onIgnorePlan}
            />
          </View>
          <View style={s.portraitBlock}>{leftPanel}</View>
          <View style={s.portraitBlock}>
            <TyrePanel tyres={data.tyres} showHeader={showTyreHeader} />
          </View>
          {showFuel ? (
            <View style={s.portraitBlock}>
              <FuelErsPanel fuelErs={data.fuelErs} />
            </View>
          ) : null}
          <AlertSideLines
            alerts={data.alerts}
            safetyCarActive={data.safetyCarActive}
          />
        </ScrollView>
        {bannerLane}
        {promptStrip}
      </View>
    );
  }

  return (
    <View style={[s.root, compact && s.rootCompact, pad]}>
      {statusStrip}
      <View style={[s.main, compact && s.mainCompact, stale && s.staleDim]}>
        <View style={s.colRelative}>{leftPanel}</View>
        <View style={s.colVerdict}>
          <VerdictPanel
            verdict={data.verdict}
            pace={data.pace}
            compact={compact}
            onGenerate={onGenerate}
            onApprovePlan={onApprovePlan}
            onIgnorePlan={onIgnorePlan}
          />
        </View>
        <View style={[s.colCar, compact && s.colCarCompact]}>
          <View style={s.carTyres}>
            <TyrePanel
              tyres={data.tyres}
              compact={compact}
              showHeader={showTyreHeader}
            />
          </View>
          {showFuel ? (
            <FuelErsPanel fuelErs={data.fuelErs} compact={compact} />
          ) : null}
        </View>
        <AlertSideLines
          alerts={data.alerts}
          safetyCarActive={data.safetyCarActive}
        />
      </View>
      {bannerLane}
      {promptStrip}
    </View>
  );
}

export interface DashProps {
  radioBanner?: string | null;
  onPrompt: (key: PromptKey) => void;
}

/** Thin store-connected container (CODING_STANDARDS §6). */
export function Dash({ radioBanner, onPrompt }: DashProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { portrait, compact } = dashTier(width, height);
  const now = useNow();

  const selectedRace = useRaceStore(
    useShallow((s) => ({
      timestamp: s.timestamp,
      sessionStatus: s.sessionStatus,
      sessionUID: s.sessionUID,
      trackName: s.trackName,
      sessionType: s.sessionType,
      sessionProfile: s.sessionProfile,
      sessionTimeLeft: s.sessionTimeLeft,
      sessionDuration: s.sessionDuration,
      totalLaps: s.totalLaps,
      pitStopWindowIdealLap: s.pitStopWindowIdealLap,
      pitStopWindowLatestLap: s.pitStopWindowLatestLap,
      pitStatus: s.pitStatus,
      pitStatusCode: s.pitStatusCode,
      numPitStopsTaken: s.numPitStopsTaken,
      weather: s.weather,
      weatherForecast: s.weatherForecast,
      forecastAccuracy: s.forecastAccuracy,
      safetyCarStatus: s.safetyCarStatus,
      currentLap: s.currentLap,
      playerPosition: s.playerPosition,
      gapAhead: s.gapAhead,
      carAheadLastLapTime: s.carAheadLastLapTime,
      gapBehind: s.gapBehind,
      carBehindLastLapTime: s.carBehindLastLapTime,
      lastLapTime: s.lastLapTime,
      lapTimeHistory: s.lapTimeHistory,
      bestLapTime: s.bestLapTime,
      bestSectorTimes: s.bestSectorTimes,
      lastSectorTimes: s.lastSectorTimes,
      gridBestLapTimes: s.gridBestLapTimes,
      driverStatus: s.driverStatus,
      currentLapInvalid: s.currentLapInvalid,
      sector: s.sector,
      carsOnFlyingLap: s.carsOnFlyingLap,
      carAheadActualTyreCompound: s.carAheadActualTyreCompound,
      carAheadVisualTyreCompound: s.carAheadVisualTyreCompound,
      carAheadTireCompound: s.carAheadTireCompound,
      carAheadTireAgeLaps: s.carAheadTireAgeLaps,
      carBehindActualTyreCompound: s.carBehindActualTyreCompound,
      carBehindVisualTyreCompound: s.carBehindVisualTyreCompound,
      carBehindTireCompound: s.carBehindTireCompound,
      carBehindTireAgeLaps: s.carBehindTireAgeLaps,
      actualTyreCompound: s.actualTyreCompound,
      visualTyreCompound: s.visualTyreCompound,
      tireCompound: s.tireCompound,
      tireWearLF: s.tireWearLF,
      tireWearRF: s.tireWearRF,
      tireWearLR: s.tireWearLR,
      tireWearRR: s.tireWearRR,
      tyreSurfaceTempLF: s.tyreSurfaceTempLF,
      tyreSurfaceTempRF: s.tyreSurfaceTempRF,
      tyreSurfaceTempLR: s.tyreSurfaceTempLR,
      tyreSurfaceTempRR: s.tyreSurfaceTempRR,
      tyreInnerTempLF: s.tyreInnerTempLF,
      tyreInnerTempRF: s.tyreInnerTempRF,
      tyreInnerTempLR: s.tyreInnerTempLR,
      tyreInnerTempRR: s.tyreInnerTempRR,
      tireAgeLaps: s.tireAgeLaps,
      ersStorage: s.ersStorage,
      ersDeployMode: s.ersDeployMode,
      fuelRemainingLaps: s.fuelRemainingLaps,
      carDamage: s.carDamage,
      playerPenalties: s.playerPenalties,
      totalPenaltySeconds: s.totalPenaltySeconds,
      availableTires: s.availableTires,
      rejoinProjection: s.rejoinProjection,
      gamePitStopRejoinPosition: s.gamePitStopRejoinPosition,
      racePhase: s.racePhase,
      gridPosition: s.gridPosition,
      resultStatus: s.resultStatus,
      safetyCarStatusCode: s.safetyCarStatusCode,
      startLights: s.startLights,
      lightsOut: s.lightsOut,
      trackTemperature: s.trackTemperature,
      airTemperature: s.airTemperature,
      packetCount: s.packetCount,
      gamePaused: s.gamePaused,
      qualiRun: s.qualiRun,
      qualiPlan: s.qualiPlan,
      qualiPlanMemory: s.qualiPlanMemory,
      sessionAnalysis: s.sessionAnalysis,
      isConnected: s.isConnected,
      lastUpdateMs: s.lastUpdateMs,
    }))
  );
  // Fields the selector does not subscribe to (phase-A telemetry the
  // dash does not render yet) fall back to honest initial values.
  const race = { ...initialRaceState, ...selectedRace };
  const strategy = useStrategyStore(
    useShallow((s) => ({
      plan: s.plan,
      qualiAdvice: s.qualiAdvice,
      adviceReason: s.adviceReason,
      status: s.status,
      error: s.error,
      cooldownUntil: s.cooldownUntil,
    }))
  );
  const generate = useStrategyStore((s) => s.generate);
  const showActualCompound = useSettingsStore((s) => s.showActualTyreCompound);
  const openSettings = useSettingsStore((s) => s.openSettings);
  const openSummary = usePostRaceStore((s) => s.openSummary);
  const openAnalysis = useAnalysisStore((s) => s.openAnalysis);
  const planStore = useQualiPlanStore(
    useShallow((s) => ({
      sessionKey: s.sessionKey,
      decision: s.decision,
      approvedSignature: s.approvedSignature,
    }))
  );
  const approvePlan = useQualiPlanStore((s) => s.approve);
  const ignorePlan = useQualiPlanStore((s) => s.ignore);
  const planSessionKey = `${race.sessionUID ?? ""}:${race.sessionProfile?.sessionTypeId ?? ""}`;

  // Engineer memory: backend decision (survives reload/reconnect)
  // wins; local store is the optimistic mirror until the snapshot
  // confirms it.
  const backendMemory =
    race.qualiPlanMemory?.sessionKey === planSessionKey
      ? race.qualiPlanMemory
      : null;
  const data = useMemo(
    () =>
      buildDashData(race, strategy, showActualCompound, now, {
        decision:
          backendMemory?.decision ??
          decisionForSession(planStore, planSessionKey),
        approvedSignature:
          backendMemory?.approvedSignature ??
          (planStore.sessionKey === planSessionKey
            ? planStore.approvedSignature
            : null),
        completedRoles: backendMemory?.completedRuns.map((r) => r.role) ?? [],
        approvedPlan: backendMemory?.approvedPlan ?? null,
      }),
    [race, strategy, showActualCompound, now, planStore, planSessionKey, backendMemory]
  );

  // Analysis lives in practice, in the garage, or after the session;
  // never as a distraction mid-race.
  const bannerAlerts = useFreshAlerts(data.alerts);

  const showAnalysis =
    race.sessionProfile.family === "practice" ||
    race.driverStatus === 0 ||
    race.sessionStatus === "completed";

  return (
    <DashView
      data={data}
      compact={compact}
      portrait={portrait}
      radioBanner={radioBanner}
      bannerAlerts={bannerAlerts}
      insets={insets}
      onPrompt={onPrompt}
      onGenerate={() => void generate()}
      onOpenSettings={openSettings}
      onOpenSummary={openSummary}
      showAnalysis={showAnalysis}
      onOpenAnalysis={openAnalysis}
      onApprovePlan={() => {
        approvePlan(planSessionKey, data.verdict.plan?.signature ?? "");
        void sendQualiPlanDecision("approved").catch(() => {});
      }}
      onIgnorePlan={() => {
        ignorePlan(planSessionKey);
        void sendQualiPlanDecision("ignored").catch(() => {});
      }}
    />
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: palette.bg,
    // padding comes from dashPadding(insets) at render time: real
    // safe-area insets per side, design gutter as floor
    gap: spacing.md,
    position: "relative",
  },
  rootCompact: {
    gap: spacing.xs,
  },
  rootPortrait: {},
  main: {
    flex: 1,
    flexDirection: "row",
    gap: spacing.md,
    position: "relative",
  },
  mainCompact: {
    gap: spacing.sm,
  },
  staleDim: {
    // 0.55 still read as live-bright on device; stale must look stale
    opacity: 0.42,
  },
  colRelative: {
    flex: 1.05,
  },
  colVerdict: {
    flex: 1.5,
  },
  colCar: {
    flex: 1.15,
    gap: spacing.md,
    minHeight: 0,
  },
  colCarCompact: {
    gap: spacing.sm,
  },
  carTyres: {
    // Fuel value + gauge share one row now, so the fuel panel needs
    // less height; the freed share goes to the tyre corners.
    flex: 2,
    minHeight: 0,
  },
  portraitScroll: {
    flex: 1,
  },
  portraitContent: {
    gap: spacing.md,
    paddingBottom: spacing.xs,
    position: "relative",
  },
  portraitVerdict: {
    minHeight: 340,
  },
  portraitBlock: {
    minHeight: 220,
  },
});
