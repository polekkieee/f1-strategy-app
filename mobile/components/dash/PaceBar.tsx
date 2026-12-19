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
 * Honest pace readout: last completed lap vs personal best (there is no
 * live delta in the telemetry), plus a 3-lap trend. Labelled as such.
 * Bar: centre = best, left/green = faster, right/red = slower (±2s).
 */
export function PaceBarView({ pace, compact = false }: PaceBarViewProps) {
  const tone = TONE_COLORS[pace.deltaTone];
  const fillPercent = Math.abs(pace.barFraction) * 50;

  return (
    <View style={[s.root, compact && s.rootCompact]}>
      <View style={s.headRow}>
        <Text style={[s.label, compact && s.labelCompact]}>
          LAST VS BEST
        </Text>
        <Text
          style={[s.delta, compact && s.deltaCompact, { color: tone }]}
        >
          {pace.deltaText}
        </Text>
      </View>

      <View style={s.track}>
        <View style={s.centreMarker} />
        {pace.deltaSeconds !== null && pace.barFraction !== 0 && (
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

      <View style={s.metaRow}>
        <Text style={s.meta}>LAST {pace.lastText}</Text>
        <Text style={s.meta}>BEST {pace.bestText}</Text>
        <Text style={[s.meta, { color: TONE_COLORS[pace.trendTone] }]}>
          {pace.trendText}
        </Text>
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
  },
  label: {
    ...typeScale.label,
    color: palette.muted,
  },
  labelCompact: {
    ...typeScale.labelCompact,
  },
  delta: {
    ...typeScale.primary,
    ...tabularNums,
  },
  deltaCompact: {
    ...typeScale.primaryCompact,
  },
  track: {
    height: 10,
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
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  meta: {
    color: palette.muted,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.4,
    ...tabularNums,
  },
});
