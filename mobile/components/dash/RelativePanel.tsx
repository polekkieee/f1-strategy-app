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

function RivalRow({ row, compact }: { row: RelativeRow; compact: boolean }) {
  return (
    <View style={s.rivalRow}>
      <Text
        style={[s.rivalPos, compact && s.rivalPosCompact]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {row.positionText}
      </Text>
      <Text
        style={[s.gap, compact && s.gapCompact]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {row.gapText}
      </Text>
      <View style={s.rivalTyre}>
        <CompoundChipView compound={row.compound} size="sm" />
        <Text style={s.age}>{row.ageText ?? "—"}</Text>
      </View>
    </View>
  );
}

export interface RelativePanelViewProps {
  relative: Relative;
  compact?: boolean;
}

/**
 * Left zone, radicaal rustig: position + gap + compound/age only.
 * No header, no last-lap placeholders, no stops footer; an empty slot
 * (ahead while P1) collapses so filled rows get the space. Damage /
 * penalty signal only appears while it is active.
 */
export function RelativePanelView({
  relative,
  compact = false,
}: RelativePanelViewProps) {
  const { ahead, you, behind } = relative;
  return (
    <PanelView compact={compact}>
      {!ahead.empty && <RivalRow row={ahead} compact={compact} />}

      <View style={[s.youRow, compact && s.youRowCompact]}>
        <Text
          style={[s.youPos, compact && s.youPosCompact]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
        >
          {you.positionText}
        </Text>
        <View style={s.rivalTyre}>
          <CompoundChipView compound={you.compound} size="sm" />
          <Text style={s.age}>{you.ageText ?? "—"}</Text>
        </View>
      </View>

      <RivalRow row={behind} compact={compact} />

      {relative.signalText ? (
        <Text
          style={s.signal}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
        >
          {relative.signalText}
        </Text>
      ) : null}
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
    paddingHorizontal: spacing.xs,
  },
  rivalPos: {
    // "AHEAD"/"BEHIND" must fit on one line (was wrapping as AHE/AD)
    width: 72,
    flexShrink: 0,
    color: palette.muted,
    ...typeScale.secondary,
    ...tabularNums,
  },
  rivalPosCompact: {
    ...typeScale.secondaryCompact,
    width: 64,
  },
  gap: {
    flex: 1,
    minWidth: 0,
    color: palette.text,
    ...typeScale.primary,
    ...tabularNums,
  },
  gapCompact: {
    ...typeScale.primaryCompact,
  },
  rivalTyre: {
    flexShrink: 0,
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
  youRow: {
    flex: 1.2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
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
    // flex:1, not flexShrink alone: without a basis the own-position
    // text collapsed to zero width next to the tyre chip (rig
    // 2026-12-23 formation lap: P5/P7 visible, own P6 blank).
    flex: 1,
    minWidth: 0,
    color: palette.text,
    ...typeScale.position,
    lineHeight: 58,
    ...tabularNums,
  },
  youPosCompact: {
    ...typeScale.positionCompact,
    lineHeight: 46,
  },
  signal: {
    color: palette.bad,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.4,
    paddingTop: spacing.sm,
    ...tabularNums,
  },
});
