import { useMemo } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useShallow } from "zustand/react/shallow";
import { useRaceStore } from "../../store/useRaceStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import { useStrategyStore } from "../../store/useStrategyStore";
import { usePostRaceStore } from "../../store/usePostRaceStore";
import { useNow } from "../../hooks/useNow";
import { buildDashData, dashTier, type DashData } from "../../utils/dashData";
import type { PromptKey } from "../../utils/dashData";
import { palette, radii, spacing } from "../../ui/theme";
import { StatusStrip } from "./StatusStrip";
import { RelativePanel } from "./RelativePanel";
import { VerdictPanel } from "./VerdictPanel";
import { TyrePanel } from "./TyrePanel";
import { FuelErsPanel } from "./FuelErsPanel";
import { PromptStrip } from "./PromptStrip";
import { AlertOverlay } from "./AlertOverlay";
import { QualiPanel, SectorPanel } from "./SessionPanels";

export interface DashViewProps {
  data: DashData;
  compact: boolean;
  portrait: boolean;
  /** transient radio answer banner (null = hidden) */
  radioBanner?: string | null;
  onPrompt: (key: PromptKey) => void;
  onGenerate: () => void;
  onOpenSettings: () => void;
  onOpenSummary: () => void;
}

/**
 * The one primary dash (ADR-0004 single canvas). Landscape:
 *   status strip / RELATIVE | VERDICT+pace | TYRES over FUEL·ERS / prompts
 * Portrait: same priority order as a vertical stack, never shrunk.
 * Alerts and the radio banner are overlays — layout never shifts.
 */
export function DashView({
  data,
  compact,
  portrait,
  radioBanner = null,
  onPrompt,
  onGenerate,
  onOpenSettings,
  onOpenSummary,
}: DashViewProps) {
  const stale = data.connection.stale;

  const statusStrip = (
    <StatusStrip
      connection={data.connection}
      lapText={data.lapText}
      rainText={data.rainText.includes("% RAIN") ? data.rainText : null}
      isCompleted={data.isCompleted}
      compact={compact}
      onOpenSettings={onOpenSettings}
      onOpenSummary={onOpenSummary}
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
  const leftPanel =
    data.family === "qualifying" ? (
      <QualiPanel quali={data.quali} compact={compact} />
    ) : data.family === "time-trial" || data.family === "practice" ? (
      <SectorPanel sectors={data.sectors} compact={compact} />
    ) : data.family === "race" ? (
      <RelativePanel relative={data.relative} compact={compact} />
    ) : (
      <SectorPanel sectors={data.sectors} compact={compact} />
    );
  const showFuel = data.family === "race" || data.family === "practice";

  if (portrait) {
    return (
      <View style={[s.root, s.rootPortrait]}>
        {statusStrip}
        <ScrollView
          style={s.portraitScroll}
          contentContainerStyle={[
            s.portraitContent,
            stale && s.staleDim,
            data.safetyCarActive && s.safetyCarFrame,
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={s.portraitVerdict}>
            <VerdictPanel
              verdict={data.verdict}
              pace={data.pace}
              onGenerate={onGenerate}
            />
          </View>
          <View style={s.portraitBlock}>{leftPanel}</View>
          <View style={s.portraitBlock}>
            <TyrePanel tyres={data.tyres} />
          </View>
          {showFuel ? (
            <View style={s.portraitBlock}>
              <FuelErsPanel fuelErs={data.fuelErs} />
            </View>
          ) : null}
        </ScrollView>
        {promptStrip}
        <View
          style={[s.overlayStack, s.overlayStackPortrait]}
          pointerEvents="none"
        >
          <AlertOverlay alerts={data.alerts} inline />
          {radioBanner ? (
            <View style={s.radioBanner} accessibilityLiveRegion="polite">
              <Text style={s.radioBannerText}>{radioBanner}</Text>
            </View>
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <View style={[s.root, compact && s.rootCompact]}>
      {statusStrip}
      <View
        style={[
          s.main,
          compact && s.mainCompact,
          stale && s.staleDim,
          data.safetyCarActive && s.safetyCarFrame,
        ]}
      >
        <View style={s.colRelative}>{leftPanel}</View>
        <View style={s.colVerdict}>
          <VerdictPanel
            verdict={data.verdict}
            pace={data.pace}
            compact={compact}
            onGenerate={onGenerate}
          />
        </View>
        <View style={[s.colCar, compact && s.colCarCompact]}>
          <View style={s.carTyres}>
            <TyrePanel tyres={data.tyres} compact={compact} />
          </View>
          {showFuel ? (
            <FuelErsPanel fuelErs={data.fuelErs} compact={compact} />
          ) : null}
        </View>
      </View>
      {promptStrip}
      <View
        style={[
          s.overlayStack,
          compact ? s.overlayStackCompact : s.overlayStackLandscape,
        ]}
        pointerEvents="none"
      >
        <AlertOverlay alerts={data.alerts} inline />
        {radioBanner ? (
          <View style={s.radioBanner} accessibilityLiveRegion="polite">
            <Text style={s.radioBannerText}>{radioBanner}</Text>
          </View>
        ) : null}
      </View>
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
  const { portrait, compact } = dashTier(width, height);
  const now = useNow();

  const race = useRaceStore(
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
      fuelRemainingLaps: s.fuelRemainingLaps,
      carDamage: s.carDamage,
      playerPenalties: s.playerPenalties,
      totalPenaltySeconds: s.totalPenaltySeconds,
      availableTires: s.availableTires,
      isConnected: s.isConnected,
      lastUpdateMs: s.lastUpdateMs,
    }))
  );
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

  const data = useMemo(
    () => buildDashData(race, strategy, showActualCompound, now),
    [race, strategy, showActualCompound, now]
  );

  return (
    <DashView
      data={data}
      compact={compact}
      portrait={portrait}
      radioBanner={radioBanner}
      onPrompt={onPrompt}
      onGenerate={() => void generate()}
      onOpenSettings={openSettings}
      onOpenSummary={openSummary}
    />
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: palette.bg,
    // fixed insets instead of safe-area-context (no new native deps):
    // generous horizontal padding clears the landscape notch
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.md,
    position: "relative",
  },
  rootCompact: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xxs,
    paddingBottom: spacing.xxs,
    gap: spacing.xs,
  },
  rootPortrait: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
  },
  main: {
    flex: 1,
    flexDirection: "row",
    gap: spacing.md,
  },
  mainCompact: {
    gap: spacing.sm,
  },
  safetyCarFrame: {
    borderWidth: 1.5,
    borderColor: palette.warn,
    borderRadius: radii.lg,
    padding: spacing.xs,
  },
  staleDim: {
    // 0.55 still read as live-bright on device; stale must look stale
    opacity: 0.42,
  },
  overlayStack: {
    position: "absolute",
    gap: spacing.sm,
    zIndex: 900,
    elevation: 8,
  },
  overlayStackLandscape: {
    // just above the prompt strip (68pt + root padding/gaps): banners
    // never cover panel headers or the verdict headline, layout never shifts
    left: spacing.xxl,
    right: spacing.xxl,
    bottom: 92,
  },
  overlayStackCompact: {
    left: spacing.xl,
    right: spacing.xl,
    bottom: 76,
  },
  overlayStackPortrait: {
    left: spacing.lg,
    right: spacing.lg,
    top: 64,
  },
  radioBanner: {
    backgroundColor: palette.panelRaised,
    borderWidth: 1.5,
    borderColor: palette.accent,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  radioBannerText: {
    color: palette.text,
    fontSize: 14,
    fontWeight: "800",
    textAlign: "center",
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
  },
  colCarCompact: {
    gap: spacing.sm,
  },
  carTyres: {
    flex: 1.35,
  },
  portraitScroll: {
    flex: 1,
  },
  portraitContent: {
    gap: spacing.md,
    paddingBottom: spacing.xs,
  },
  portraitVerdict: {
    minHeight: 340,
  },
  portraitBlock: {
    minHeight: 220,
  },
});
