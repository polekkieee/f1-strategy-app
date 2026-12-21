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

/** Below this the ERS percentage turns amber: low enough to act on. */
const ERS_LOW_PERCENT = 25;

/**
 * Right zone (bottom), radicaal rustig: fuel margin as one big number
 * on its gauge (markers, no scale labels, no status badge — colour and
 * sign carry it). Under it a fixed-height ERS lane that always carries
 * useful info — label, deploy mode, bar and percentage — so the panel
 * never shows a dead empty strip and never shifts layout while racing,
 * whatever the ERS value (or absence of data) is.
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
      <View style={s.content}>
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
          style={s.ersBlock}
          accessibilityLabel={
            fuelErs.ersPercent === null
              ? "ERS, no data"
              : `ERS ${fuelErs.ersText}, deploy mode ${fuelErs.ersModeText.toLowerCase()}`
          }
        >
          <View style={s.ersHeader}>
            <Text style={s.ersLabel}>ERS</Text>
            <Text style={s.ersMode} numberOfLines={1}>
              {fuelErs.ersModeText}
            </Text>
          </View>
          <View style={s.ersRow}>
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
            <Text
              style={[s.ersPercent, ersLow && s.ersPercentLow]}
              numberOfLines={1}
            >
              {fuelErs.ersText}
            </Text>
          </View>
        </View>
      </View>
    </PanelView>
  );
}

export const FuelErsPanel = memo(FuelErsPanelView);

const s = StyleSheet.create({
  content: {
    flex: 1,
    justifyContent: "space-between",
  },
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
  // Fixed-height lane: identical whether ERS is full, low or missing,
  // so nothing in the dash ever shifts while racing.
  ersBlock: {
    height: 44,
    justifyContent: "space-between",
    marginTop: spacing.sm,
  },
  ersHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: 16,
  },
  ersLabel: {
    ...typeScale.label,
    color: palette.muted,
  },
  ersMode: {
    ...typeScale.label,
    color: palette.text,
    minWidth: 72,
    textAlign: "right",
  },
  ersRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    height: 20,
  },
  ersTrack: {
    flex: 1,
    height: 10,
    marginTop: 0,
  },
  ersFill: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: radii.sm,
  },
  ersPercent: {
    color: palette.text,
    fontSize: 16,
    fontWeight: "900",
    minWidth: 48,
    textAlign: "right",
    ...tabularNums,
  },
  ersPercentLow: {
    color: palette.warn,
  },
});
