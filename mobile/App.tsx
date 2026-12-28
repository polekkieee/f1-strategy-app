import { useState, useEffect, useRef } from "react";
import { View, StyleSheet } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useKeepAwake } from "expo-keep-awake";
import * as ScreenOrientation from "expo-screen-orientation";
import { useTelemetry } from "./hooks/useTelemetry";
import { useTacticalHaptics } from "./hooks/useTacticalHaptics";
import { useSessionLifecycle } from "./hooks/useSessionLifecycle";
import { Dash } from "./components/dash/Dash";
import { SettingsSheet } from "./components/SettingsSheet";
import { PostRaceSummarySheet } from "./components/PostRaceSummarySheet";
import { AnalysisSheet } from "./components/AnalysisSheet";
import { useRaceStore } from "./store/useRaceStore";
import { useStrategyStore } from "./store/useStrategyStore";
import {
  buildPromptMessage,
  type TacticalPromptKey,
} from "./utils/hudVariantData";
import { triggerPromptHaptic } from "./services/haptics";
import { palette } from "./ui/theme";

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
    const strategy = useStrategyStore.getState();
    setLastRadio(
      buildPromptMessage(
        promptKey,
        race,
        strategy.plan,
        race.lastUpdateMs > 0,
        strategy.qualiAdvice
      )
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
    <SafeAreaProvider>
      <View style={s.screenContainer}>
        <Dash
          radioBanner={radioVisible ? lastRadio : null}
          onPrompt={handlePrompt}
        />
        <SettingsSheet />
        <PostRaceSummarySheet />
        <AnalysisSheet />
        <StatusBar style="light" hidden />
      </View>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  screenContainer: {
    flex: 1,
    backgroundColor: palette.bg,
  },
});
