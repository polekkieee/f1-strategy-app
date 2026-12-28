import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { QualiData, SectorData } from "../../utils/dashData";
import { palette, spacing, tabularNums } from "../../ui/theme";
import { PanelView } from "./Panel";

const TONE_COLORS = {
  good: palette.good,
  warn: palette.warn,
  bad: palette.bad,
  neutral: palette.muted,
} as const;

/** Qualifying left zone: clock is the scarce resource, cut is relative. */
export function QualiPanelView({
  quali,
  compact = false,
  onApprovePlan,
  onIgnorePlan,
}: {
  quali: QualiData;
  compact?: boolean;
  onApprovePlan?: () => void;
  onIgnorePlan?: () => void;
}) {
  return (
    <PanelView compact={compact}>
      <Text
        style={[
          s.clock,
          compact && s.clockCompact,
          { color: TONE_COLORS[quali.clockTone] },
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {quali.clockText}
      </Text>
      <View style={s.row}>
        <Text style={s.position}>{quali.positionText}</Text>
        <Text style={s.best}>{quali.bestText}</Text>
      </View>
      <Text style={s.cut} numberOfLines={1} adjustsFontSizeToFit>
        {quali.cutText}
      </Text>
      <Text
        style={[s.margin, { color: TONE_COLORS[quali.marginTone] }]}
        numberOfLines={1}
      >
        {quali.marginText}
      </Text>
      <View style={s.spacer} />
      {/* Session plan: fixed-height reserved line, always present in
          quali so the panel never shifts when a plan appears. */}
      <View style={s.planRow}>
        <Text
          style={[s.plan, { color: TONE_COLORS[quali.planTone] }]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {quali.planText ?? " "}
        </Text>
        {quali.planShowApprove ? (
          <>
            <Pressable
              style={s.planButton}
              onPress={onApprovePlan}
              accessibilityLabel="Approve quali plan"
            >
              <Text style={s.planButtonText}>APPROVE</Text>
            </Pressable>
            <Pressable
              style={s.planButtonGhost}
              onPress={onIgnorePlan}
              accessibilityLabel="Ignore quali plan"
            >
              <Text style={s.planButtonGhostText}>IGNORE</Text>
            </Pressable>
          </>
        ) : null}
      </View>
      <Text style={s.meta} numberOfLines={1}>
        {quali.trafficText}
      </Text>
      <Text style={s.meta} numberOfLines={1}>
        {quali.setsText}
      </Text>
    </PanelView>
  );
}

export const QualiPanel = memo(QualiPanelView);

/** Time-trial / practice left zone: sector deltas vs your own best. */
export function SectorPanelView({
  sectors,
  compact = false,
}: {
  sectors: SectorData[];
  compact?: boolean;
}) {
  return (
    <PanelView compact={compact}>
      {sectors.map((sector) => (
        <View
          key={sector.label}
          style={[s.sectorRow, compact && s.sectorRowCompact]}
        >
          <Text style={s.sectorLabel}>{sector.label}</Text>
          <Text style={s.sectorLast}>{sector.lastText}</Text>
          <Text
            style={[s.sectorDelta, { color: TONE_COLORS[sector.deltaTone] }]}
          >
            {sector.deltaText}
          </Text>
        </View>
      ))}
      <Text style={s.meta}>LAST VS BEST SECTOR</Text>
    </PanelView>
  );
}

export const SectorPanel = memo(SectorPanelView);

const s = StyleSheet.create({
  clock: {
    color: palette.text,
    fontSize: 56,
    fontWeight: "900",
    letterSpacing: 0.4,
    ...tabularNums,
  },
  clockCompact: { fontSize: 42 },
  row: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  position: {
    color: palette.text,
    fontSize: 34,
    fontWeight: "900",
    ...tabularNums,
  },
  best: {
    color: palette.muted,
    fontSize: 16,
    fontWeight: "800",
    ...tabularNums,
  },
  cut: {
    color: palette.text,
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: 0.4,
    marginTop: spacing.sm,
    ...tabularNums,
  },
  margin: {
    fontSize: 20,
    fontWeight: "900",
    marginTop: spacing.xs,
    ...tabularNums,
  },
  spacer: { flex: 1, minHeight: spacing.sm },
  meta: {
    color: palette.muted,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.6,
    marginTop: spacing.xs,
    ...tabularNums,
  },
  planRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 34,
  },
  plan: {
    flex: 1,
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0.4,
    ...tabularNums,
  },
  planButton: {
    backgroundColor: palette.accent,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  planButtonText: {
    color: palette.bg,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  planButtonGhost: {
    borderColor: palette.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  planButtonGhostText: {
    color: palette.muted,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  sectorRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  sectorRowCompact: { paddingVertical: spacing.sm },
  sectorLabel: {
    color: palette.muted,
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  sectorLast: {
    color: palette.text,
    fontSize: 24,
    fontWeight: "900",
    ...tabularNums,
  },
  sectorDelta: {
    fontSize: 18,
    fontWeight: "900",
    minWidth: 76,
    textAlign: "right",
    ...tabularNums,
  },
});
