import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { TyreCorner, Tyres } from "../../utils/dashData";
import {
  getTyreTempColor,
  getTyreWearColor,
  formatTyreWear,
} from "../../utils/tyre";
import {
  palette,
  radii,
  spacing,
  tabularNums,
  type as typeScale,
} from "../../ui/theme";
import { CompoundChipView, PanelView } from "./Panel";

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
      style={[
        s.corner,
        compact && s.cornerCompact,
        corner.isWorst && { borderColor: wearColor, borderWidth: 1.5 },
      ]}
    >
      <View style={s.cornerHead}>
        <Text style={s.cornerLabel}>
          {corner.isWorst ? `${corner.label} · WORST` : corner.label}
        </Text>
        <Text
          style={[
            s.wear,
            compact && s.wearCompact,
            corner.isWorst && s.wearWorst,
            { color: wearColor },
          ]}
        >
          {hasData ? formatTyreWear(corner.wear) : "—"}
        </Text>
      </View>
      <View style={s.tempRow}>
        <Text style={s.tempLabel}>SURF</Text>
        <Text
          style={[
            s.temp,
            {
              color: hasData
                ? getTyreTempColor(corner.surfaceTemp)
                : palette.muted,
            },
          ]}
        >
          {hasData ? `${Math.round(corner.surfaceTemp || 0)}°C` : "—"}
        </Text>
        <Text style={s.tempLabel}>CARC</Text>
        <Text
          style={[
            s.temp,
            {
              color: hasData
                ? getTyreTempColor(corner.innerTemp)
                : palette.muted,
            },
          ]}
        >
          {hasData ? `${Math.round(corner.innerTemp || 0)}°C` : "—"}
        </Text>
      </View>
    </View>
  );
}

export interface TyrePanelViewProps {
  tyres: Tyres;
  compact?: boolean;
}

/** Right zone (top): compound chip + stint age, worst tyre big, 2×2 mini. */
export function TyrePanelView({ tyres, compact = false }: TyrePanelViewProps) {
  const worstColor = tyres.hasData
    ? getTyreWearColor(tyres.worst.wear)
    : palette.muted;
  return (
    <PanelView
      title="TYRES"
      compact={compact}
      right={
        <View style={s.headRight}>
          <CompoundChipView compound={tyres.compound} />
          <Text style={s.age}>{tyres.ageDisplay}</Text>
        </View>
      }
    >
      {!compact && (
      <View style={s.worstRow}>
        <Text style={s.worstLabel}>
          {`WORST ${tyres.hasData ? tyres.worst.label : "—"}`}
        </Text>
        <Text
          style={[
            s.worstValue,
            compact && s.worstValueCompact,
            { color: worstColor },
          ]}
        >
          {tyres.hasData ? formatTyreWear(tyres.worst.wear) : "—"}
        </Text>
      </View>
      )}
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
  worstRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  worstLabel: {
    ...typeScale.labelCompact,
    color: palette.muted,
  },
  worstValue: {
    ...typeScale.primary,
    ...tabularNums,
  },
  worstValueCompact: {
    ...typeScale.primaryCompact,
  },
  grid: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  corner: {
    width: "48.5%",
    flexGrow: 1,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.md,
    backgroundColor: palette.bg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    justifyContent: "center",
    gap: spacing.xxs,
  },
  cornerCompact: {
    paddingVertical: spacing.xs,
  },
  cornerHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
  },
  cornerLabel: {
    ...typeScale.labelCompact,
    color: palette.muted,
  },
  wear: {
    fontSize: 18,
    fontWeight: "900",
    ...tabularNums,
  },
  wearCompact: {
    fontSize: 16,
  },
  wearWorst: {
    fontSize: 20,
  },
  tempRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  tempLabel: {
    color: palette.faint,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  temp: {
    fontSize: 12,
    fontWeight: "800",
    minWidth: 36,
    ...tabularNums,
  },
});
