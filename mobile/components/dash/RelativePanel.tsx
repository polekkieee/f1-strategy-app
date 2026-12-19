import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { Relative, RelativeRow } from "../../utils/dashData";
import {
  palette,
  radii,
  spacing,
  tabularNums,
  type as typeScale,
} from "../../ui/theme";
import { CompoundChipView, PanelView } from "./Panel";

function RivalRow({
  row,
  compact,
}: {
  row: RelativeRow;
  compact: boolean;
}) {
  return (
    <View style={s.rivalRow}>
      <Text style={[s.rivalPos, compact && s.rivalPosCompact]}>
        {row.positionText}
      </Text>
      <Text style={[s.gap, compact && s.gapCompact]}>{row.gapText}</Text>
      <View style={s.rivalMeta}>
        <View style={s.rivalTyre}>
          <CompoundChipView compound={row.compound} size="sm" />
          <Text style={s.age}>{row.ageText ?? "—"}</Text>
        </View>
        <Text style={s.rivalLap}>{row.lastLapText}</Text>
      </View>
    </View>
  );
}

export interface RelativePanelViewProps {
  relative: Relative;
  compact?: boolean;
}

/** Left zone: relative only (car ahead, you, car behind) — no tower. */
export function RelativePanelView({
  relative,
  compact = false,
}: RelativePanelViewProps) {
  const { ahead, you, behind } = relative;
  return (
    <PanelView title="RELATIVE" compact={compact}>
      <RivalRow row={ahead} compact={compact} />

      <View style={[s.youRow, compact && s.youRowCompact]}>
        <Text style={[s.youPos, compact && s.youPosCompact]}>
          {you.positionText}
        </Text>
        <View style={s.youMeta}>
          <Text style={s.youLabel}>YOU</Text>
          <View style={s.rivalTyre}>
            <CompoundChipView compound={you.compound} size="sm" />
            <Text style={s.age}>{you.ageText ?? "—"}</Text>
          </View>
          <Text style={s.youLap}>{you.lastLapText}</Text>
        </View>
      </View>

      <RivalRow row={behind} compact={compact} />

      <View style={s.footer}>
        <Text style={s.stops}>{relative.stopsText}</Text>
        {relative.signalText ? (
          <Text style={s.signal} numberOfLines={1}>
            {relative.signalText}
          </Text>
        ) : null}
      </View>
    </PanelView>
  );
}

export const RelativePanel = memo(RelativePanelView);

const s = StyleSheet.create({
  rivalRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 44,
  },
  rivalPos: {
    width: 52,
    color: palette.muted,
    ...typeScale.secondary,
    ...tabularNums,
  },
  rivalPosCompact: {
    ...typeScale.secondaryCompact,
    width: 46,
  },
  gap: {
    flex: 1,
    color: palette.text,
    ...typeScale.primary,
    ...tabularNums,
  },
  gapCompact: {
    ...typeScale.primaryCompact,
  },
  rivalMeta: {
    alignItems: "flex-end",
    gap: spacing.xxs,
  },
  rivalTyre: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  age: {
    color: palette.muted,
    fontSize: 12,
    fontWeight: "800",
    minWidth: 28,
    ...tabularNums,
  },
  rivalLap: {
    color: palette.muted,
    fontSize: 12,
    fontWeight: "700",
    ...tabularNums,
  },
  youRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    backgroundColor: palette.panelRaised,
    borderLeftWidth: 3,
    borderLeftColor: palette.accent,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginVertical: spacing.xs,
  },
  youRowCompact: {
    paddingVertical: spacing.xs,
  },
  youPos: {
    color: palette.text,
    ...typeScale.position,
    lineHeight: 58,
    ...tabularNums,
  },
  youPosCompact: {
    ...typeScale.positionCompact,
    lineHeight: 46,
  },
  youMeta: {
    flex: 1,
    alignItems: "flex-end",
    gap: spacing.xs,
  },
  youLabel: {
    ...typeScale.labelCompact,
    color: palette.accent,
  },
  youLap: {
    color: palette.text,
    fontSize: 14,
    fontWeight: "800",
    ...tabularNums,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: palette.border,
    paddingTop: spacing.sm,
    minHeight: 24,
  },
  stops: {
    ...typeScale.labelCompact,
    color: palette.muted,
    ...tabularNums,
  },
  signal: {
    flex: 1,
    color: palette.bad,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.4,
    ...tabularNums,
  },
});
