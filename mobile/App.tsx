import { useState, useEffect, useRef } from "react";
import { View, Text, StyleSheet, useWindowDimensions } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useKeepAwake } from "expo-keep-awake";
import * as ScreenOrientation from "expo-screen-orientation";
import { useTelemetry } from "./hooks/useTelemetry";
import { useTacticalHaptics } from "./hooks/useTacticalHaptics";
import { useSessionLifecycle } from "./hooks/useSessionLifecycle";
import { colors } from "./ui/theme";
import { HeaderBar } from "./components/HeaderBar";
import { SettingsSheet } from "./components/SettingsSheet";
import { PostRaceSummarySheet } from "./components/PostRaceSummarySheet";
import { TyreWidget } from "./components/TyreWidget";
import { FuelGauge } from "./components/FuelGauge";
import { GapsWidget } from "./components/GapsWidget";
import { PaceWidget } from "./components/PaceWidget";
import { StrategyCard } from "./components/StrategyCard";
import { PittingBanner } from "./components/PittingBanner";
import { ActionablePenalties } from "./components/ActionablePenaltyBanner";
import { SafetyCarAlert } from "./components/SafetyCarAlert";
import { HudVariantA } from "./components/prototype/HudVariantA";
import { HudVariantB } from "./components/prototype/HudVariantB";
import { HudVariantC } from "./components/prototype/HudVariantC";
import { useShallow } from "zustand/react/shallow";
import { useRaceStore } from "./store/useRaceStore";
import { useStrategyStore } from "./store/useStrategyStore";
import { useNow } from "./hooks/useNow";
import {
  buildHudVariantData,
  buildPromptMessage,
  type TacticalPromptKey,
} from "./utils/hudVariantData";
import { useSettingsStore, type HudLayoutType } from "./store/useSettingsStore";

export interface HudCanvasProps {
  layout?: HudLayoutType;
  onPrompt?: (key: TacticalPromptKey) => void;
}

export interface HudCanvasViewProps extends HudCanvasProps {
  isTablet: boolean;
  stale: boolean;
  variantData: ReturnType<typeof buildHudVariantData>;
}

/** Pure presentational canvas (CODING_STANDARDS §6); stores live in HudCanvas. */
export function HudCanvasView({
  layout = "classic",
  onPrompt,
  isTablet,
  stale,
  variantData,
}: HudCanvasViewProps) {
  return (
    <View style={[s.root, isTablet && s.rootTablet]}>
      <HeaderBar />

      {/* Dynamic Layout according to Settings */}
      {layout === "thumb_wings" ? (
        <View style={[s.variantContainer, stale && s.staleDim]}>
          <HudVariantA data={variantData} onPrompt={onPrompt ?? (() => {})} />
        </View>
      ) : layout === "command_deck" ? (
        <View style={[s.variantContainer, stale && s.staleDim]}>
          <HudVariantB data={variantData} onPrompt={onPrompt ?? (() => {})} />
        </View>
      ) : layout === "hybrid_tiles" ? (
        <View style={[s.variantContainer, stale && s.staleDim]}>
          <HudVariantC data={variantData} onPrompt={onPrompt ?? (() => {})} />
        </View>
      ) : (
        <View style={[s.cols, isTablet && s.colsTablet, stale && s.staleDim]}>
          {/* Column 1 (Left): Pace & Gaps */}
          <View style={s.col}>
            <PaceWidget />
            <GapsWidget />
          </View>

          {/* Column 2 (Center): Car Telemetry & Consumables */}
          <View style={s.col}>
            <ActionablePenalties />
            <PittingBanner />
            <TyreWidget />
            <FuelGauge />
          </View>

          {/* Column 3 (Right): AI Race Engineer & Tactical Alerts */}
          <View style={s.col}>
            <SafetyCarAlert />
            <StrategyCard />
          </View>
        </View>
      )}
    </View>
  );
}

export function HudCanvas({
  layout = "classic",
  onPrompt,
}: HudCanvasProps = {}) {
  const windowDims = useWindowDimensions();
  const width = windowDims?.width ?? 844;
  const isTablet = width >= 768;
  const race = useRaceStore(
    useShallow((s) => ({
      isConnected: s.isConnected,
      lastUpdateMs: s.lastUpdateMs,
      playerPosition: s.playerPosition,
      currentLap: s.currentLap,
      gapAhead: s.gapAhead,
      gapBehind: s.gapBehind,
      carAheadVisualTyreCompound: s.carAheadVisualTyreCompound,
      carAheadTireAgeLaps: s.carAheadTireAgeLaps,
      carBehindVisualTyreCompound: s.carBehindVisualTyreCompound,
      carBehindTireAgeLaps: s.carBehindTireAgeLaps,
      visualTyreCompound: s.visualTyreCompound,
      tireAgeLaps: s.tireAgeLaps,
      weather: s.weather,
      weatherForecast: s.weatherForecast,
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
    }))
  );
  const plan = useStrategyStore((s) => s.plan);
  const now = useNow();
  const hasData = race.lastUpdateMs > 0;
  const stale = !race.isConnected || !hasData || now - race.lastUpdateMs > 3000;
  const variantData = buildHudVariantData(race, plan, hasData);

  return (
    <HudCanvasView
      layout={layout}
      onPrompt={onPrompt}
      isTablet={isTablet}
      stale={stale}
      variantData={variantData}
    />
  );
}

export default function App() {
  useTelemetry();
  useTacticalHaptics();
  useSessionLifecycle();
  useKeepAwake();
  const hudLayout = useSettingsStore((s) => s.hudLayout);
  const [radioBanner, setRadioBanner] = useState<string | null>(null);

  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handlePrompt = (promptKey: TacticalPromptKey) => {
    const race = useRaceStore.getState();
    const plan = useStrategyStore.getState().plan;
    setRadioBanner(
      buildPromptMessage(promptKey, race, plan, race.lastUpdateMs > 0)
    );
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    bannerTimer.current = setTimeout(() => setRadioBanner(null), 4000);
  };

  useEffect(
    () => () => {
      if (bannerTimer.current) clearTimeout(bannerTimer.current);
    },
    []
  );

  useEffect(() => {
    void ScreenOrientation.lockAsync(
      ScreenOrientation.OrientationLock.LANDSCAPE
    );
  }, []);

  return (
    <View style={s.screenContainer}>
      {radioBanner && (
        <View style={s.radioBanner} accessibilityLiveRegion="polite">
          <Text style={s.radioBannerText}>{radioBanner}</Text>
        </View>
      )}
      <HudCanvas layout={hudLayout} onPrompt={handlePrompt} />
      <SettingsSheet />
      <PostRaceSummarySheet />
      <StatusBar style="light" hidden />
    </View>
  );
}

const s = StyleSheet.create({
  screenContainer: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  root: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
    position: "relative",
  },
  rootTablet: {
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  variantContainer: {
    flex: 1,
    marginTop: 6,
  },
  radioBanner: {
    position: "absolute",
    top: 40,
    left: 16,
    right: 16,
    backgroundColor: "rgba(15, 23, 42, 0.96)",
    borderWidth: 1.5,
    borderColor: colors.accent,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    zIndex: 900,
    elevation: 8,
  },
  radioBannerText: {
    color: "#f8fafc",
    fontSize: 11,
    fontWeight: "800",
    textAlign: "center",
  },
  cols: {
    flex: 1,
    flexDirection: "row",
    gap: 8,
  },
  colsTablet: {
    gap: 12,
  },
  col: {
    flex: 1,
  },
  staleDim: {
    opacity: 0.55,
  },
});
