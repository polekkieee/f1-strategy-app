import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { FuelErs } from "../../utils/dashData";
import { FUEL_STATUS_COLORS } from "../../utils/fuel";
import { palette, radii, spacing, tabularNums } from "../../ui/theme";
import { PanelView } from "./Panel";

export interface FuelErsPanelViewProps {
  fuelErs: FuelErs;
  compact?: boolean;
}

/** Below this the ERS percentage turns amber: low enough to act on. */
const ERS_LOW_PERCENT = 25;

/**
 * Right zone (bottom), radicaal rustig: fuel margin as one big number
 * beside its gauge on the same row (markers, no scale labels, no
 * status badge — colour and sign carry it), so the panel stays compact
 * and the tyre panel above gets the vertical room. Under it a
 * fixed-height ERS lane that always carries
 * useful info — bar and percentage, no label or deploy-mode text — so
 * the panel never shows a dead empty strip and never shifts layout
 * while racing, whatever the ERS value (or absence of data) is.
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
          style={s.fuelRow}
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

          <View style={[s.track, s.fuelTrack]}>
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
  // One step below the primary scale: tyre percentages are the main
  // numbers in this zone, fuel margin supports them.
  // Value and gauge share one row: the text keeps a fixed minimum
  // width (tabular numerals) so the narrower gauge never jumps
  // sideways when the margin text changes length.
  fuelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  fuelValue: {
    fontSize: 22,
    lineHeight: 26,
    fontWeight: "900",
    minWidth: 96,
    flexShrink: 0,
    ...tabularNums,
  },
  fuelValueCompact: {
    fontSize: 20,
    lineHeight: 24,
    minWidth: 88,
  },
  fuelTrack: {
    flex: 1,
    marginTop: 0,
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
    height: 36,
    justifyContent: "center",
    marginTop: spacing.xs,
  },
  ersRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    height: 24,
  },
  ersTrack: {
    flex: 1,
    height: 14,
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
    fontSize: 18,
    lineHeight: 22,
    fontWeight: "900",
    minWidth: 50,
    textAlign: "right",
    ...tabularNums,
  },
  ersPercentLow: {
    color: palette.warn,
  },
});
