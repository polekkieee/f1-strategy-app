import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { FuelErs } from "../../utils/dashData";
import { FUEL_STATUS_COLORS } from "../../utils/fuel";
import {
  palette,
  radii,
  spacing,
  tabularNums,
  type as typeScale,
} from "../../ui/theme";
import { PanelView } from "./Panel";

export interface FuelErsPanelViewProps {
  fuelErs: FuelErs;
  compact?: boolean;
}

/**
 * Right zone (bottom): fuel margin in laps on a −2..+2 gauge (0 and the
 * +0.5 safe threshold marked), ERS as a plain percentage bar.
 */
export function FuelErsPanelView({
  fuelErs,
  compact = false,
}: FuelErsPanelViewProps) {
  const fuelColor = fuelErs.fuelStatus
    ? FUEL_STATUS_COLORS[fuelErs.fuelStatus]
    : palette.muted;

  return (
    <PanelView title="FUEL · ERS" compact={compact}>
      <View style={s.fuelHead}>
        {!compact && <Text style={s.label}>FUEL MARGIN</Text>}
        <Text
          style={[s.fuelValue, compact && s.fuelValueCompact, { color: fuelColor }]}
        >
          {fuelErs.fuelText}
        </Text>
        <View style={[s.badge, { borderColor: fuelColor }]}>
          <Text style={[s.badgeText, { color: fuelColor }]}>
            {fuelErs.fuelStatusLabel}
          </Text>
        </View>
      </View>

      <View style={s.track}>
        <View style={[s.marker, { left: "50%" }]} />
        <View style={[s.marker, s.markerDim, { left: "62.5%" }]} />
        <View
          style={[
            s.cursor,
            {
              left: `${fuelErs.fuelCursorPercent}%`,
              backgroundColor: fuelColor,
              opacity: fuelErs.fuelStatus ? 1 : 0.35,
            },
          ]}
        />
      </View>
      <View style={s.scaleRow}>
        <Text style={s.scale}>-2.0</Text>
        <Text style={[s.scale, s.scaleZero]}>0.0</Text>
        <Text style={[s.scale, s.scaleSafe]}>+0.5</Text>
        <Text style={s.scale}>+2.0</Text>
      </View>

      <View style={[s.ersRow, compact && s.ersRowCompact]}>
        <Text style={s.label}>ERS</Text>
        <View style={[s.track, s.ersTrack]}>
          <View
            style={[s.ersFill, { width: `${fuelErs.ersPercent ?? 0}%` }]}
          />
        </View>
        <Text style={[s.ersValue, compact && s.ersValueCompact]}>
          {fuelErs.ersText}
        </Text>
      </View>
    </PanelView>
  );
}

export const FuelErsPanel = memo(FuelErsPanelView);

const s = StyleSheet.create({
  fuelHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  label: {
    ...typeScale.labelCompact,
    color: palette.muted,
  },
  fuelValue: {
    flex: 1,
    ...typeScale.primary,
    ...tabularNums,
  },
  fuelValueCompact: {
    ...typeScale.primaryCompact,
  },
  badge: {
    borderWidth: 1.5,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xxs,
  },
  badgeText: {
    ...typeScale.labelCompact,
  },
  track: {
    height: 10,
    backgroundColor: palette.panelRaised,
    borderRadius: radii.sm,
    position: "relative",
  },
  marker: {
    position: "absolute",
    left: "50%",
    width: 2,
    height: 14,
    top: -2,
    marginLeft: -1,
    backgroundColor: palette.faint,
  },
  markerDim: {
    opacity: 0.6,
  },
  cursor: {
    position: "absolute",
    width: 6,
    height: 16,
    top: -3,
    marginLeft: -3,
    borderRadius: radii.sm,
  },
  scaleRow: {
    position: "relative",
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: spacing.xs,
    height: 14,
  },
  scale: {
    color: palette.faint,
    fontSize: 10,
    fontWeight: "800",
    ...tabularNums,
  },
  scaleZero: {
    position: "absolute",
    left: "50%",
    marginLeft: -8,
  },
  scaleSafe: {
    position: "absolute",
    left: "62.5%",
    marginLeft: -10,
  },
  ersRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginTop: spacing.md,
  },
  ersRowCompact: {
    marginTop: spacing.sm,
  },
  ersTrack: {
    flex: 1,
  },
  ersValue: {
    color: palette.text,
    ...typeScale.secondary,
    ...tabularNums,
  },
  ersValueCompact: {
    ...typeScale.secondaryCompact,
  },
  ersFill: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: palette.accent,
    borderRadius: radii.sm,
  },
});
