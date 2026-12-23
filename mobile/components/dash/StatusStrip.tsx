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
  lapText: string;
  /** shown only when rain is actually forecast; null hides weather */
  rainText: string | null;
  isCompleted: boolean;
  showAnalysis?: boolean;
  compact?: boolean;
  onOpenSettings: () => void;
  onOpenSummary: () => void;
  onOpenAnalysis?: () => void;
}

/**
 * Minimal top strip, radicaal rustig: connection, lap, settings.
 * Track/session/weather chatter is gone; weather only appears when
 * rain is forecast. Post-race summary only once completed.
 */
export function StatusStripView({
  connection,
  lapText,
  rainText,
  isCompleted,
  showAnalysis = false,
  compact = false,
  onOpenSettings,
  onOpenSummary,
  onOpenAnalysis,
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
          style={[
            s.status,
            compact && s.statusCompact,
            isAlert && s.statusAlert,
          ]}
          numberOfLines={1}
        >
          {connection.label}
        </Text>
      </Pressable>

      <View style={s.right}>
        {rainText ? (
          <Text style={s.rain} numberOfLines={1}>
            {rainText}
          </Text>
        ) : null}
        <Text style={[s.lap, compact && s.lapCompact]}>{lapText}</Text>
        {showAnalysis && onOpenAnalysis && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open session analysis"
            hitSlop={8}
            onPress={onOpenAnalysis}
            style={({ pressed }) => [s.summaryBtn, pressed && s.pressed]}
          >
            <Text style={s.summaryBtnText}>ANALYSE</Text>
          </Pressable>
        )}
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
  dot: {
    width: 10,
    height: 10,
    borderRadius: radii.pill,
    marginRight: spacing.md,
  },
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
  right: { flexDirection: "row", alignItems: "center", gap: spacing.lg },
  rain: {
    color: palette.blue,
    fontSize: 12,
    fontWeight: "800",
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
