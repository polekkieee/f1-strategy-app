import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { TyreCorner, Tyres } from "../../utils/dashData";
import {
  getTyreTempColor,
  getTyreWearColor,
  formatTyreWear,
} from "../../utils/tyre";
import { palette, radii, spacing, tabularNums } from "../../ui/theme";
import { CompoundChipView, PanelView } from "./Panel";

/**
 * One temperature indication per corner, always visible, beside the
 * wear percentage on a single row (Sam 2026-12-23: more horizontal
 * than vertical room in the cell): a band-coloured dot while the
 * carcass temp sits in the 85–100°C window, the number itself when it
 * falls outside it. The slot has a reserved width so the percentage
 * never shifts when dot and number swap. No SURF/CARC label rows.
 */
function TempIndication({
  corner,
  hasData,
  compact = false,
}: {
  corner: TyreCorner;
  hasData: boolean;
  compact?: boolean;
}) {
  if (!hasData) {
    return (
      <View style={[s.tempSlot, compact && s.tempSlotCompact]}>
        <View style={s.tempDot} />
      </View>
    );
  }
  const temp = Math.round(corner.innerTemp || 0);
  const color = getTyreTempColor(corner.innerTemp);
  return (
    <View style={[s.tempSlot, compact && s.tempSlotCompact]}>
      {temp >= 85 && temp <= 100 ? (
        <View style={[s.tempDot, { backgroundColor: color }]} />
      ) : (
        <Text
          style={[s.tempOut, compact && s.tempOutCompact, { color }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
        >
          {`${temp}°`}
        </Text>
      )}
    </View>
  );
}

const CORNER_NAMES: Record<TyreCorner["label"], string> = {
  LF: "Left front",
  RF: "Right front",
  LR: "Left rear",
  RR: "Right rear",
};

export function TyreCornerView({
  corner,
  hasData,
  compact = false,
}: {
  corner: TyreCorner;
  hasData: boolean;
  compact?: boolean;
}) {
  const wearColor = hasData ? getTyreWearColor(corner.wear) : palette.muted;
  return (
    <View
      accessibilityLabel={
        hasData
          ? `${CORNER_NAMES[corner.label]} tyre ${formatTyreWear(corner.wear)} worn, ` +
            `surface ${Math.round(corner.surfaceTemp || 0)} degrees, ` +
            `carcass ${Math.round(corner.innerTemp || 0)} degrees`
          : `${CORNER_NAMES[corner.label]} tyre, no data`
      }
      style={[s.corner, compact && s.cornerCompact]}
    >
      <Text
        style={[
          s.wear,
          compact && s.wearCompact,
          corner.isWorst && s.wearWorst,
          compact && corner.isWorst && s.wearWorstCompact,
          { color: wearColor },
        ]}
        numberOfLines={1}
      >
        {hasData ? formatTyreWear(corner.wear) : "—"}
      </Text>
      <TempIndication corner={corner} hasData={hasData} compact={compact} />
    </View>
  );
}

export interface TyrePanelViewProps {
  tyres: Tyres;
  compact?: boolean;
  /**
   * Compound chip + stint age above the grid. Only where that info is
   * not already on screen: in race (and grid/unknown) the relative
   * panel shows compound + age next to the player's position, so the
   * header is duplicate and its height goes to the corners. In
   * qualifying/TT/practice the left panel is clock/sectors and this
   * header is the only place compound + age appear, so it stays.
   */
  showHeader?: boolean;
}

/**
 * Right zone (top), radicaal rustig: the 2×2 wear grid with the worst
 * corner biggest (no highlighted ring: all corners share the same
 * neutral border). Per corner one row: wear % big on the left, temp
 * indication in a fixed-width slot on the right, vertically centred.
 * No corner labels: position in the 2×2 is the corner. Compound + age
 * live in the accessibility label even when the visual header is off.
 */
export function TyrePanelView({
  tyres,
  compact = false,
  showHeader = false,
}: TyrePanelViewProps) {
  const rows = [tyres.corners.slice(0, 2), tyres.corners.slice(2, 4)];
  return (
    <PanelView
      compact={compact}
      right={
        showHeader ? (
          <View style={s.headRight}>
            <CompoundChipView compound={tyres.compound} />
            <Text style={s.age}>{tyres.ageDisplay}</Text>
          </View>
        ) : undefined
      }
    >
      <View
        style={s.grid}
        accessibilityLabel={
          tyres.hasData
            ? `Tyres: ${tyres.compound || "unknown"} compound, ${tyres.ageDisplay.toLowerCase()}`
            : "Tyres: no data"
        }
      >
        {rows.map((row, i) => (
          <View key={i} style={s.row}>
            {row.map((corner) => (
              <TyreCornerView
                key={corner.label}
                corner={corner}
                hasData={tyres.hasData}
                compact={compact}
              />
            ))}
          </View>
        ))}
      </View>
    </PanelView>
  );
}

export const TyrePanel = memo(TyrePanelView);

const s = StyleSheet.create({
  headRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  age: {
    color: palette.text,
    fontSize: 14,
    fontWeight: "800",
    ...tabularNums,
  },
  grid: {
    flex: 1,
    minHeight: 0,
    gap: spacing.sm,
  },
  row: {
    // Two flex rows instead of wrapped 48% boxes: rows + gap always fit
    // the panel height exactly, so the bottom corners can never be
    // clipped or painted over by the fuel panel, header or no header.
    flex: 1,
    minHeight: 0,
    flexDirection: "row",
    gap: spacing.sm,
  },
  corner: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    // No overflow clipping: wear % + temp/dot must never be cut off
    // by the cell border (rig screenshot 2026-12-23).
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.md,
    backgroundColor: palette.bg,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: spacing.sm,
  },
  cornerCompact: {
    paddingVertical: spacing.xxs,
  },
  tempSlot: {
    // Reserved width: dot and "110°" take the same space, so the
    // percentage beside it never shifts when they swap.
    width: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  tempSlotCompact: {
    width: 32,
  },
  tempDot: {
    width: 9,
    height: 9,
    borderRadius: radii.pill,
    backgroundColor: palette.border,
  },
  tempOut: {
    fontSize: 14,
    lineHeight: 16,
    fontWeight: "900",
    flexShrink: 1,
    textAlign: "center",
    ...tabularNums,
  },
  tempOutCompact: {
    fontSize: 12,
    lineHeight: 13,
  },
  wear: {
    fontSize: 28,
    lineHeight: 30,
    fontWeight: "900",
    textAlign: "center",
    ...tabularNums,
  },
  wearCompact: {
    fontSize: 24,
    lineHeight: 26,
  },
  wearWorst: {
    fontSize: 31,
    lineHeight: 33,
  },
  wearWorstCompact: {
    fontSize: 27,
    lineHeight: 29,
  },
});
