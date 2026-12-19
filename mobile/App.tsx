import { useState, useEffect, useRef } from "react";
import { View, Text, StyleSheet } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useKeepAwake } from "expo-keep-awake";
import * as ScreenOrientation from "expo-screen-orientation";
import { useTelemetry } from "./hooks/useTelemetry";
import { useTacticalHaptics } from "./hooks/useTacticalHaptics";
import { useSessionLifecycle } from "./hooks/useSessionLifecycle";
import { Dash } from "./components/dash/Dash";
import { SettingsSheet } from "./components/SettingsSheet";
import { PostRaceSummarySheet } from "./components/PostRaceSummarySheet";
import { useRaceStore } from "./store/useRaceStore";
import { useStrategyStore } from "./store/useStrategyStore";
import {
  buildPromptMessage,
  type TacticalPromptKey,
} from "./utils/hudVariantData";
import { triggerPromptHaptic } from "./services/haptics";
import { palette, radii, spacing } from "./ui/theme";

/**
 * Single landscape HUD canvas + modal sheets (ADR-0004). All root hooks
 * live here exactly once; the dash itself is components/dash/Dash.
 */
export default function App() {
  useTelemetry();
  useTacticalHaptics();
  useSessionLifecycle();
  useKeepAwake();

  const [lastRadio, setLastRadio] = useState<string | null>(null);
  const [radioVisible, setRadioVisible] = useState(false);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handlePrompt = (promptKey: TacticalPromptKey) => {
    void triggerPromptHaptic();
    const race = useRaceStore.getState();
    const plan = useStrategyStore.getState().plan;
    setLastRadio(
      buildPromptMessage(promptKey, race, plan, race.lastUpdateMs > 0)
    );
    setRadioVisible(true);
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    bannerTimer.current = setTimeout(() => setRadioVisible(false), 4000);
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
      <Dash lastRadio={lastRadio} onPrompt={handlePrompt} />
      {radioVisible && lastRadio && (
        <View
          pointerEvents="none"
          style={s.radioBanner}
          accessibilityLiveRegion="polite"
        >
          <Text style={s.radioBannerText}>{lastRadio}</Text>
        </View>
      )}
      <SettingsSheet />
      <PostRaceSummarySheet />
      <StatusBar style="light" hidden />
    </View>
  );
}

const s = StyleSheet.create({
  screenContainer: {
    flex: 1,
    backgroundColor: palette.bg,
  },
  radioBanner: {
    position: "absolute",
    top: 52,
    left: spacing.xxl,
    right: spacing.xxl,
    backgroundColor: palette.panelRaised,
    borderWidth: 1.5,
    borderColor: palette.accent,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    zIndex: 900,
    elevation: 8,
  },
  radioBannerText: {
    color: palette.text,
    fontSize: 14,
    fontWeight: "800",
    textAlign: "center",
  },
});
