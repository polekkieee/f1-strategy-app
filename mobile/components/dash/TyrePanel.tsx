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
 * One temperature indication per corner: a band-coloured dot while the
 * carcass temp sits in the 85–100°C window, the number itself only when
 * it falls outside it. No SURF/CARC label rows.
 */
function TempIndication({
  corner,
  hasData,
}: {
  corner: TyreCorner;
  hasData: boolean;
}) {
  if (!hasData) return <View style={s.tempDot} />;
  const temp = Math.round(corner.innerTemp || 0);
  const color = getTyreTempColor(corner.innerTemp);
  if (temp >= 85 && temp <= 100) {
    return <View style={[s.tempDot, { backgroundColor: color }]} />;
  }
  return (
    <Text
      style={[s.tempOut, { color }]}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.75}
    >
      {`${temp}°`}
    </Text>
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
      style={[
        s.corner,
        compact && s.cornerCompact,
        corner.isWorst && { borderColor: wearColor, borderWidth: 1.5 },
      ]}
    >
      <Text
        style={[
          s.wear,
          compact && s.wearCompact,
          corner.isWorst && s.wearWorst,
          { color: wearColor },
        ]}
        numberOfLines={1}
      >
        {hasData ? formatTyreWear(corner.wear) : "—"}
      </Text>
      <TempIndication corner={corner} hasData={hasData} />
    </View>
  );
}

export interface TyrePanelViewProps {
  tyres: Tyres;
  compact?: boolean;
}

/**
 * Right zone (top), radicaal rustig: compound chip + stint age, then the
 * 2×2 wear grid with the worst corner ringed and biggest. No header,
 * no WORST row, no temperature label rows, no LF/RF/LR/RR corner
 * labels: position in the 2×2 is the corner, wear % and the temp
 * indication sit centred in each box. Full corner names live on in
 * the accessibility labels.
 */
export function TyrePanelView({ tyres, compact = false }: TyrePanelViewProps) {
  return (
    <PanelView
      compact={compact}
      right={
        <View style={s.headRight}>
          <CompoundChipView compound={tyres.compound} />
          <Text style={s.age}>{tyres.ageDisplay}</Text>
        </View>
      }
    >
      <View style={s.grid}>
        {tyres.corners.map((corner) => (
          <TyreCornerView
            key={corner.label}
            corner={corner}
            hasData={tyres.hasData}
            compact={compact}
          />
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
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    alignContent: "stretch",
  },
  corner: {
    // Fixed share of both axes: two corners + gap always fit the panel
    // width AND height. Without the height share the 2x2 grid's content
    // height overflowed the panel in compact landscape and the fuel
    // panel painted over LR/RR (rig screenshot 2026-12-20).
    flexBasis: "48%",
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
    minHeight: 0,
    height: "48%",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.md,
    backgroundColor: palette.bg,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    justifyContent: "center",
    alignItems: "center",
    gap: spacing.xxs,
  },
  cornerCompact: {
    paddingVertical: spacing.xs,
  },
  tempDot: {
    width: 8,
    height: 8,
    borderRadius: radii.pill,
    backgroundColor: palette.border,
  },
  tempOut: {
    fontSize: 12,
    fontWeight: "900",
    flexShrink: 1,
    textAlign: "center",
    ...tabularNums,
  },
  wear: {
    fontSize: 22,
    fontWeight: "900",
    textAlign: "center",
    ...tabularNums,
  },
  wearCompact: {
    fontSize: 20,
  },
  wearWorst: {
    fontSize: 26,
  },
});
