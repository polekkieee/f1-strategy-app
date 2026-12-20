import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { AlertTone, DashAlert } from "../../utils/dashData";
import {
  palette,
  radii,
  spacing,
  tabularNums,
  type as typeScale,
} from "../../ui/theme";

const TONES: Record<
  AlertTone,
  { border: string; tint: string; badgeBg: string; badgeText: string }
> = {
  bad: {
    border: palette.bad,
    tint: palette.badTint,
    badgeBg: palette.bad,
    badgeText: palette.onBad,
  },
  warn: {
    border: palette.warn,
    tint: palette.warnTint,
    badgeBg: palette.warn,
    badgeText: palette.onWarn,
  },
  accent: {
    border: palette.accent,
    tint: palette.accentTint,
    badgeBg: palette.accent,
    badgeText: palette.onAccent,
  },
};

export interface AlertOverlayViewProps {
  alerts: DashAlert[];
  /** distance from the top of the dash (below the status strip) */
  topOffset?: number;
  /** render in-flow (parent positions the stack) instead of absolute */
  inline?: boolean;
}

/**
 * Tactical alerts (actionable penalties, SC/VSC, pitting) as an overlay:
 * the layout underneath never shifts when one appears. Taps pass through.
 */
export function AlertOverlayView({
  alerts,
  topOffset = 52,
  inline = false,
}: AlertOverlayViewProps) {
  if (alerts.length === 0) return null;
  return (
    <View
      pointerEvents="none"
      style={inline ? s.inline : [s.overlay, { top: topOffset }]}
    >
      {alerts.map((alert) => {
        const tone = TONES[alert.tone];
        return (
          <View
            key={alert.key}
            accessibilityLiveRegion={alert.assertive ? "assertive" : "polite"}
            style={[s.banner, { borderColor: tone.border }]}
          >
            <View style={[s.tint, { backgroundColor: tone.tint }]} />
            <View style={[s.badge, { backgroundColor: tone.badgeBg }]}>
              <Text style={[s.badgeText, { color: tone.badgeText }]}>
                {alert.badge}
              </Text>
            </View>
            <Text style={s.text} numberOfLines={1}>
              {alert.text}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export const AlertOverlay = memo(AlertOverlayView);

const s = StyleSheet.create({
  inline: {
    gap: spacing.sm,
  },
  overlay: {
    position: "absolute",
    left: spacing.xxl,
    right: spacing.xxl,
    gap: spacing.sm,
    zIndex: 800,
    elevation: 8,
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderWidth: 1.5,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: palette.panel,
  },
  tint: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    borderRadius: radii.md,
  },
  badge: {
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xxs,
  },
  badgeText: {
    ...typeScale.label,
  },
  text: {
    flex: 1,
    color: palette.text,
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: 0.8,
    ...tabularNums,
  },
});
