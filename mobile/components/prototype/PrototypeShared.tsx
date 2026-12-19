import React, { useState } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import * as Haptics from "expo-haptics";
import { colors } from "../../ui/theme";
import type { HudTyreCell, HudVariantData } from "../../utils/hudVariantData";
import { useSettingsStore } from "../../store/useSettingsStore";

export function triggerPromptHaptic() {
  if (!useSettingsStore.getState().enableHapticAlerts) return;
  try {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
  } catch {
    // Web or non-haptic environment
  }
}

interface PromptBtnProps {
  primary: string;
  sub: string;
  urgent?: boolean;
  onPress: () => void;
  style?: import("react-native").StyleProp<import("react-native").ViewStyle>;
}

export function TactilePromptButton({
  primary,
  sub,
  urgent,
  onPress,
  style,
}: PromptBtnProps) {
  const [active, setActive] = useState(false);

  const handlePress = () => {
    triggerPromptHaptic();
    setActive(true);
    onPress();
    setTimeout(() => setActive(false), 300);
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${primary}. ${sub}`}
      onPress={handlePress}
      style={({ pressed }) => [
        ps.promptBtn,
        urgent && ps.promptBtnUrgent,
        (active || pressed) && ps.promptBtnActive,
        style,
      ]}
    >
      <Text style={[ps.promptPrimary, urgent && ps.promptPrimaryUrgent]}>
        {primary}
      </Text>
      <Text style={ps.promptSub}>{sub}</Text>
    </Pressable>
  );
}

export function DualTyreGrid({ tyres }: { tyres: HudVariantData["tyres"] }) {
  const renderCell = (label: string, cell: HudTyreCell) => {
    // Same thresholds as the classic TyreWidget (utils/tyre.ts)
    const wearCol =
      cell.wear === null
        ? colors.muted
        : cell.wear >= 70
          ? colors.bad
          : cell.wear >= 50
            ? colors.warn
            : colors.good;
    const coreCol =
      cell.core === null
        ? colors.muted
        : cell.core > 105
          ? colors.bad
          : cell.core < 80
            ? colors.accent
            : colors.good;

    return (
      <View style={ps.tyreCell} key={label}>
        <View style={ps.tyreHeader}>
          <Text style={ps.tyrePos}>{label}</Text>
          <Text style={[ps.tyreWear, { color: wearCol }]}>
            {cell.wear === null ? "—" : `${cell.wear}%`}
          </Text>
        </View>
        <View style={ps.tyreTemps}>
          <View style={ps.tempItem}>
            <Text style={ps.tempLbl}>SURF</Text>
            <Text style={ps.tempVal}>
              {cell.surf === null ? "—" : `${cell.surf}°`}
            </Text>
          </View>
          <View style={ps.tempItem}>
            <Text style={ps.tempLbl}>CORE</Text>
            <Text style={[ps.tempVal, { color: coreCol }]}>
              {cell.core === null ? "—" : `${cell.core}°`}
            </Text>
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={ps.tyreGrid}>
      {renderCell("FL", tyres.fl)}
      {renderCell("FR", tyres.fr)}
      {renderCell("RL", tyres.rl)}
      {renderCell("RR", tyres.rr)}
    </View>
  );
}

export const ps = StyleSheet.create({
  promptBtn: {
    backgroundColor: "#162444",
    borderWidth: 1.5,
    borderColor: "#283e70",
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  promptBtnUrgent: {
    backgroundColor: "#3b0d0d",
    borderColor: "#ef4444",
  },
  promptBtnActive: {
    backgroundColor: "#0284c7",
    borderColor: "#38bdf8",
  },
  promptPrimary: {
    color: "#f8fafc",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  promptPrimaryUrgent: {
    color: "#fca5a5",
  },
  promptSub: {
    color: "#94a3b8",
    fontSize: 9,
    fontWeight: "700",
    marginTop: 2,
  },
  tyreGrid: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  tyreCell: {
    width: "48%",
    backgroundColor: "rgba(11, 19, 38, 0.9)",
    borderWidth: 1.5,
    borderColor: "#233457",
    borderRadius: 6,
    padding: 5,
    justifyContent: "space-between",
  },
  tyreHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
  },
  tyrePos: {
    color: colors.muted,
    fontSize: 9,
    fontWeight: "800",
  },
  tyreWear: {
    fontSize: 13,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  tyreTemps: {
    flexDirection: "row",
    justifyContent: "space-between",
    backgroundColor: "rgba(0,0,0,0.3)",
    paddingVertical: 2,
    paddingHorizontal: 4,
    borderRadius: 4,
    marginTop: 2,
  },
  tempItem: {
    alignItems: "center",
  },
  tempLbl: {
    color: "#94a3b8",
    fontSize: 8,
    fontWeight: "700",
  },
  tempVal: {
    color: "#f8fafc",
    fontSize: 10,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
});
