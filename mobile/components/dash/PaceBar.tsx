import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { Pace } from "../../utils/dashData";
import {
  palette,
  radii,
  spacing,
  tabularNums,
  type as typeScale,
} from "../../ui/theme";

const TONE_COLORS = {
  good: palette.good,
  bad: palette.bad,
  neutral: palette.muted,
} as const;

export interface PaceBarViewProps {
  pace: Pace;
  compact?: boolean;
}

/**
 * Pace as one number + bar (last lap vs best; no live delta exists).
 * Rendered only when there is real data — no placeholder dashes, no
 * LAST/BEST/TREND label row. Trend appears only when it exists.
 */
export function PaceBarView({ pace, compact = false }: PaceBarViewProps) {
  if (pace.deltaSeconds === null) return null;
  const tone = TONE_COLORS[pace.deltaTone];
  const fillPercent = Math.abs(pace.barFraction) * 50;
  const hasTrend = pace.trendText !== "TREND —";

  return (
    <View
      style={[s.root, compact && s.rootCompact]}
      accessibilityLabel={`Pace ${pace.deltaText} versus best lap`}
    >
      <View style={s.headRow}>
        <Text
          style={[s.delta, compact && s.deltaCompact, { color: tone }]}
          numberOfLines={1}
        >
          {pace.deltaText}
        </Text>
        {hasTrend ? (
          <Text
            style={[s.trend, { color: TONE_COLORS[pace.trendTone] }]}
            numberOfLines={1}
          >
            {pace.trendText}
          </Text>
        ) : null}
      </View>

      <View style={s.track}>
        <View style={s.centreMarker} />
        {pace.barFraction !== 0 && (
          <View
            style={[
              s.fill,
              pace.barFraction < 0
                ? { right: "50%", width: `${fillPercent}%` }
                : { left: "50%", width: `${fillPercent}%` },
              { backgroundColor: tone },
            ]}
          />
        )}
      </View>
    </View>
  );
}

export const PaceBar = memo(PaceBarView);

const s = StyleSheet.create({
  root: {
    gap: spacing.sm,
  },
  rootCompact: {
    gap: spacing.xs,
  },
  headRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  delta: {
    ...typeScale.primary,
    ...tabularNums,
  },
  deltaCompact: {
    ...typeScale.primaryCompact,
  },
  trend: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.4,
    ...tabularNums,
  },
  track: {
    height: 8,
    backgroundColor: palette.panelRaised,
    borderRadius: radii.sm,
    position: "relative",
    overflow: "hidden",
  },
  centreMarker: {
    position: "absolute",
    left: "50%",
    width: 2,
    top: 0,
    bottom: 0,
    marginLeft: -1,
    backgroundColor: palette.faint,
  },
  fill: {
    position: "absolute",
    top: 0,
    bottom: 0,
  },
});
