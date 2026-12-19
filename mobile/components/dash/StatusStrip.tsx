import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { ConnectionState } from "../../utils/dashData";
import {
  palette,
  radii,
  spacing,
  tabularNums,
  type as typeScale,
} from "../../ui/theme";

export interface StatusStripViewProps {
  connection: ConnectionState;
  trackText: string;
  sessionText: string;
  lapText: string;
  weatherText: string;
  rainText: string;
  isCompleted: boolean;
  compact?: boolean;
  onOpenSettings: () => void;
  onOpenSummary: () => void;
}

/**
 * Permanent top strip (~40pt): connection, track/session, lap, weather.
 * The connection pill and SETTINGS are the settings entry points; the
 * post-race summary button only exists once the session is completed.
 */
export function StatusStripView({
  connection,
  trackText,
  sessionText,
  lapText,
  weatherText,
  rainText,
  isCompleted,
  compact = false,
  onOpenSettings,
  onOpenSummary,
}: StatusStripViewProps) {
  const dot =
    connection.kind === "disconnected"
      ? palette.bad
      : connection.kind === "live"
        ? palette.good
        : palette.warn;
  const isAlert = connection.kind === "disconnected";

  return (
    <View style={[s.bar, compact && s.barCompact]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Connection status: ${connection.label}. Open settings`}
        hitSlop={8}
        onPress={onOpenSettings}
        style={({ pressed }) => [
          s.statusPill,
          isAlert && s.statusPillAlert,
          pressed && s.pressed,
        ]}
      >
        <View style={[s.dot, { backgroundColor: dot }]} />
        <Text
          style={[s.status, compact && s.statusCompact, isAlert && s.statusAlert]}
          numberOfLines={1}
        >
          {connection.label}
        </Text>
      </Pressable>

      <Text style={[s.mid, compact && s.midCompact]} numberOfLines={1}>
        {trackText} · {sessionText}
      </Text>

      <View style={s.right}>
        <Text style={[s.weather, compact && s.midCompact]} numberOfLines={1}>
          {weatherText} · {rainText}
        </Text>
        <Text style={[s.lap, compact && s.lapCompact]}>{lapText}</Text>
        {isCompleted && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open post-race summary"
            hitSlop={8}
            onPress={onOpenSummary}
            style={({ pressed }) => [s.summaryBtn, pressed && s.pressed]}
          >
            <Text style={s.summaryBtnText}>POST-RACE SUMMARY</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open settings"
          hitSlop={8}
          onPress={onOpenSettings}
          style={({ pressed }) => [s.settingsBtn, pressed && s.pressed]}
        >
          <Text style={s.settingsBtnText}>SETTINGS</Text>
        </Pressable>
      </View>
    </View>
  );
}

export const StatusStrip = memo(StatusStripView);

const s = StyleSheet.create({
  bar: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.lg,
  },
  barCompact: {
    height: 34,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    minHeight: 36,
    justifyContent: "center",
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.panel,
  },
  statusPillAlert: {
    backgroundColor: palette.badTint,
    borderColor: palette.bad,
  },
  dot: { width: 10, height: 10, borderRadius: radii.pill, marginRight: spacing.md },
  status: {
    ...typeScale.label,
    color: palette.text,
    ...tabularNums,
  },
  statusCompact: {
    ...typeScale.labelCompact,
  },
  statusAlert: {
    color: palette.bad,
  },
  mid: {
    flex: 1,
    color: palette.text,
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
  },
  midCompact: {
    fontSize: 12,
  },
  right: { flexDirection: "row", alignItems: "center", gap: spacing.lg },
  weather: {
    color: palette.muted,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    ...tabularNums,
  },
  lap: {
    color: palette.text,
    fontSize: 16,
    fontWeight: "900",
    letterSpacing: 0.6,
    ...tabularNums,
  },
  lapCompact: {
    fontSize: 14,
  },
  summaryBtn: {
    paddingHorizontal: spacing.md,
    minHeight: 36,
    justifyContent: "center",
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: palette.accent,
    backgroundColor: palette.accentTint,
  },
  summaryBtnText: {
    color: palette.accent,
    ...typeScale.labelCompact,
  },
  settingsBtn: {
    paddingHorizontal: spacing.md,
    minHeight: 36,
    justifyContent: "center",
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.panel,
  },
  settingsBtnText: {
    color: palette.muted,
    ...typeScale.labelCompact,
  },
  pressed: {
    opacity: 0.7,
  },
});
