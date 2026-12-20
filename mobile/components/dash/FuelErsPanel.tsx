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

/** ERS percentage only earns text when it is low enough to act on. */
const ERS_LOW_PERCENT = 25;

/**
 * Right zone (bottom), radicaal rustig: fuel margin as one big number
 * on its gauge (markers, no scale labels, no status badge — colour and
 * sign carry it). ERS is a thin bar under fuel; its percentage only
 * appears when low.
 */
export function FuelErsPanelView({
  fuelErs,
  compact = false,
}: FuelErsPanelViewProps) {
  const fuelColor = fuelErs.fuelStatus
    ? FUEL_STATUS_COLORS[fuelErs.fuelStatus]
    : palette.muted;
  const ersLow =
    fuelErs.ersPercent !== null && fuelErs.ersPercent < ERS_LOW_PERCENT;

  return (
    <PanelView compact={compact}>
      <View
        accessibilityLabel={
          fuelErs.fuelStatus
            ? `Fuel margin ${fuelErs.fuelText}, ${fuelErs.fuelStatusLabel.toLowerCase()}`
            : "Fuel margin, no data"
        }
      >
        <Text
          style={[
            s.fuelValue,
            compact && s.fuelValueCompact,
            { color: fuelColor },
          ]}
          numberOfLines={1}
        >
          {fuelErs.fuelText}
        </Text>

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
      </View>

      <View
        style={[s.ersRow, compact && s.ersRowCompact]}
        accessibilityLabel={
          fuelErs.ersPercent === null
            ? "ERS, no data"
            : `ERS ${fuelErs.ersText}`
        }
      >
        <View style={[s.track, s.ersTrack]}>
          <View
            style={[
              s.ersFill,
              {
                width: `${fuelErs.ersPercent ?? 0}%`,
                backgroundColor: ersLow ? palette.warn : palette.accent,
              },
            ]}
          />
        </View>
        {ersLow ? <Text style={s.ersLow}>{fuelErs.ersText}</Text> : null}
      </View>
    </PanelView>
  );
}

export const FuelErsPanel = memo(FuelErsPanelView);

const s = StyleSheet.create({
  fuelValue: {
    ...typeScale.primary,
    ...tabularNums,
  },
  fuelValueCompact: {
    ...typeScale.primaryCompact,
  },
  track: {
    height: 10,
    backgroundColor: palette.panelRaised,
    borderRadius: radii.sm,
    position: "relative",
    marginTop: spacing.sm,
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
    height: 6,
    marginTop: 0,
  },
  ersFill: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: radii.sm,
  },
  ersLow: {
    color: palette.warn,
    fontSize: 14,
    fontWeight: "900",
    ...tabularNums,
  },
});
