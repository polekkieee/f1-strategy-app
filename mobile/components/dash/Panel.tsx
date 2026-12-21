import type { ReactNode } from "react";
import { StyleSheet, Text, View, type ViewStyle } from "react-native";
import {
  compoundColor,
  compoundLetter,
  diagonalStrip,
  palette,
  radii,
  spacing,
  tabularNums,
  type as typeScale,
} from "../../ui/theme";

/**
 * Shared dash primitives. Panels are near-square with a diagonal accent
 * strip next to the label — the motorsport shape language of the dash.
 */
export interface PanelViewProps {
  /** optional: the calm dash carries no panel headers */
  title?: string;
  accent?: string;
  right?: ReactNode;
  compact?: boolean;
  style?: ViewStyle;
  children: ReactNode;
}

export function PanelView({
  title,
  accent = palette.accent,
  right,
  compact = false,
  style,
  children,
}: PanelViewProps) {
  return (
    <View style={[s.panel, compact && s.panelCompact, style]}>
      {(title || right) && (
        <View style={s.header}>
          {title ? (
            <>
              <View style={[diagonalStrip, { backgroundColor: accent }]} />
              <Text style={[s.title, compact && s.titleCompact]}>{title}</Text>
            </>
          ) : null}
          <View style={s.headerRight}>{right}</View>
        </View>
      )}
      {children}
    </View>
  );
}

/** Compound chip: coloured ring + letter, never a filled card (§4). */
export function CompoundChipView({
  compound,
  size = "md",
}: {
  compound: string;
  size?: "sm" | "md" | "lg";
}) {
  const color = compoundColor(compound);
  return (
    <View
      accessibilityLabel={compound ? `${compound} compound` : "No compound"}
      style={[
        s.chip,
        size === "sm" && s.chipSm,
        size === "lg" && s.chipLg,
        { borderColor: color },
      ]}
    >
      <Text
        style={[
          s.chipText,
          size === "sm" && s.chipTextSm,
          size === "lg" && s.chipTextLg,
          { color },
        ]}
      >
        {compoundLetter(compound)}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  panel: {
    flex: 1,
    minHeight: 0,
    overflow: "hidden",
    backgroundColor: palette.panel,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  panelCompact: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginBottom: spacing.sm,
    minHeight: 16,
  },
  headerRight: {
    flex: 1,
    alignItems: "flex-end",
  },
  title: {
    ...typeScale.label,
    color: palette.muted,
  },
  titleCompact: {
    ...typeScale.labelCompact,
  },
  chip: {
    width: 30,
    height: 30,
    borderRadius: radii.pill,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  chipSm: {
    width: 24,
    height: 24,
  },
  chipLg: {
    width: 40,
    height: 40,
    borderWidth: 3,
  },
  chipText: {
    fontSize: 14,
    fontWeight: "900",
    ...tabularNums,
  },
  chipTextSm: {
    fontSize: 11,
  },
  chipTextLg: {
    fontSize: 18,
  },
});
