import { useMemo } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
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
  /** real device safe-area insets; root padding derives from these */
  insets?: EdgeInsets;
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
  insets = ZERO_INSETS,
  onPrompt,
  onGenerate,
  onOpenSettings,
  onOpenSummary,
}: DashViewProps) {
  const stale = data.connection.stale;
  const pad = dashPadding(insets, { compact, portrait });
  // overlay sits just above the prompt strip, inside the safe area
  const overlayBottom =
    pad.paddingBottom +
    (compact ? 64 : 68) +
    (compact ? spacing.xs : spacing.md) +
    spacing.sm;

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
      <View style={[s.root, s.rootPortrait, pad]}>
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
          style={[
            s.overlayStack,
            s.overlayStackPortrait,
            { left: pad.paddingLeft, right: pad.paddingRight },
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

  return (
    <View style={[s.root, compact && s.rootCompact, pad]}>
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
          {
            left: pad.paddingLeft,
            right: pad.paddingRight,
            bottom: overlayBottom,
          },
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
  const insets = useSafeAreaInsets();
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
      insets={insets}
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
  overlayStackPortrait: {
    // left/right come from the safe-area padding at render time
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
