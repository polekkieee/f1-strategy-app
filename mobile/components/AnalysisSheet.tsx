import { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LandscapeModal } from "./LandscapeModal";
import { useAnalysisStore } from "../store/useAnalysisStore";
import { useRaceStore, type SessionAnalysis } from "../store/useRaceStore";
import { palette, radii, spacing, tabularNums } from "../ui/theme";

export const ANALYSIS_PAGES = [
  "Overview",
  "Tyres",
  "Pace",
  "Fuel & ERS",
  "Grid",
  "Setup",
] as const;

function fmt(v: number | null | undefined, digits = 1, suffix = "") {
  return v === null || v === undefined ? "—" : `${v.toFixed(digits)}${suffix}`;
}

export interface AnalysisSheetViewProps {
  analysis: SessionAnalysis | null;
  visible: boolean;
  onClose: () => void;
}

/**
 * Near-full-screen stint/session analysis. Swipeable pages, opened
 * only from the garage/practice/end-of-session ANALYSE button; the
 * dash itself never changes while driving. All numbers come from the
 * backend fact block (sessionAnalysis.js) — no local maths, no
 * highlight on the worst tyre.
 */
export interface AnalysisContentViewProps {
  analysis: SessionAnalysis | null;
  page: number;
  pageWidth: number;
  onClose: () => void;
  onPageChange: (page: number) => void;
  insets?: { top: number; bottom: number; left: number; right: number };
}

/** Pure content (CODING_STANDARDS §6): hooks live in the wrapper. */
export function AnalysisContentView({
  analysis,
  page,
  pageWidth,
  onClose,
  onPageChange,
  insets = { top: 0, bottom: 0, left: 0, right: 0 },
}: AnalysisContentViewProps) {
  const stint = analysis?.currentStint ?? null;

  const empty = (text: string) => <Text style={s.body}>{text}</Text>;

  const pages = [
    <View key="overview" style={[s.page, { width: pageWidth }]}>
      <Text style={s.h}>Overview</Text>
      {stint ? (
        <Text style={s.sub}>
          {`Stint laps ${stint.startLap}–${stint.endLap} · ${stint.compound ?? "compound unknown"} · ${analysis?.sampleCount ?? 0} sampled laps`}
        </Text>
      ) : null}
      {(analysis?.conclusions ?? []).map((c, i) => (
        <Text key={i} style={s.conclusion}>
          {c.text}
        </Text>
      ))}
      {!analysis ? empty("No analysis yet. Complete a few laps first.") : null}
    </View>,
    <View key="tyres" style={[s.page, { width: pageWidth }]}>
      <Text style={s.h}>Tyres</Text>
      {stint
        ? stint.corners.map((c) => (
            <View key={c.key} style={s.cornerBlock}>
              <Text style={s.row}>
                {`${c.label}: ${fmt(c.currentWearPercent, 0, "%")} · ${fmt(c.wearRatePerLap, 2, "%/lap")} · avg ${fmt(c.avgSurfaceTempC, 0, "°C")} · projected ${fmt(c.projectedWearPercent, 0, "%")} in ${c.projectionHorizonLaps} laps${c.projectionAssumed ? " (assumed horizon)" : ""}`}
              </Text>
              <View style={s.chartRow}>
                {stint.lapsData.map((l) => (
                  <View
                    key={l.lap}
                    style={[
                      s.bar,
                      { height: Math.max(2, (l.wear[c.key] ?? 0) * 0.6) },
                    ]}
                  />
                ))}
              </View>
            </View>
          ))
        : empty("No tyre samples yet.")}
    </View>,
    <View key="pace" style={[s.page, { width: pageWidth }]}>
      <Text style={s.h}>Pace & sectors</Text>
      {stint ? (
        <>
          <Text
            style={s.row}
          >{`Best ${fmt(stint.pace.bestLapSeconds, 3, "s")} · avg ${fmt(stint.pace.avgLapSeconds, 3, "s")}`}</Text>
          <Text
            style={s.row}
          >{`Degradation ${fmt(stint.pace.degradationSecondsPerLap, 3, "s/lap")} · consistency σ ${fmt(stint.pace.consistencyStdDevSeconds, 3, "s")}`}</Text>
          <Text style={s.row}>
            {`Sector loss vs own best: ${(analysis?.sectorLossSeconds ?? []).map((v) => fmt(v, 3, "s")).join(" · ")}`}
          </Text>
          <View style={s.chartRow}>
            {stint.lapsData.map((l) => (
              <View
                key={l.lap}
                style={[
                  s.bar,
                  s.barAccent,
                  {
                    height: l.lapTimeSeconds
                      ? Math.max(4, 120 - (l.lapTimeSeconds - 60))
                      : 2,
                  },
                ]}
              />
            ))}
          </View>
        </>
      ) : (
        empty("No pace samples yet.")
      )}
    </View>,
    <View key="fuel" style={[s.page, { width: pageWidth }]}>
      <Text style={s.h}>Fuel & ERS</Text>
      {stint ? (
        <>
          <Text
            style={s.row}
          >{`Fuel use ${fmt(stint.fuel.kgPerLap, 2, " kg/lap")} · in tank ${fmt(stint.fuel.fuelKgNow, 1, " kg")} · covers ~${fmt(stint.fuel.projectedLapsRemaining, 1)} laps`}</Text>
          <Text
            style={s.row}
          >{`ERS deployed avg ${fmt(stint.ers.avgDeployedPerLapJ, 0, " J/lap")} · storage now ${fmt(stint.ers.storagePercentNow, 0, "%")}`}</Text>
        </>
      ) : (
        empty("No fuel samples yet.")
      )}
    </View>,
    <View key="grid" style={[s.page, { width: pageWidth }]}>
      <Text style={s.h}>Grid</Text>
      {analysis && analysis.grid.length > 0
        ? analysis.grid.slice(0, 10).map((car) => (
            <Text key={car.position} style={s.row}>
              {`P${car.position} ${car.name ?? "—"} · ${car.compound ?? "—"} · age ${fmt(car.tyreAgeLaps, 0)} · best ${fmt(car.bestLapSeconds, 3, "s")}`}
            </Text>
          ))
        : empty("No grid comparison data in this session yet.")}
    </View>,
    <View key="setup" style={[s.page, { width: pageWidth }]}>
      <Text style={s.h}>Setup</Text>
      <Text
        style={s.row}
      >{`Front brake bias ${fmt(analysis?.setup.known.frontBrakeBiasPercent, 0, "%")}`}</Text>
      <Text style={s.body}>
        {analysis?.setup.note ?? "Setup data not available yet."}
      </Text>
      <Text style={s.body}>
        Setup advice will compare your own stints A/B: change one thing, drive a
        stint, and the engineer compares wear, temps and sectors.
      </Text>
    </View>,
  ];

  return (
    <View
      style={[
        s.scrim,
        {
          paddingTop: insets.top + spacing.md,
          paddingBottom: insets.bottom + spacing.md,
          paddingLeft: insets.left + spacing.xl,
          paddingRight: insets.right + spacing.xl,
        },
      ]}
    >
      <View style={s.header}>
        <Text style={s.title}>ANALYSIS</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close analysis"
          onPress={onClose}
          style={({ pressed }) => [s.closeBtn, pressed && s.pressed]}
        >
          <Text style={s.closeText}>CLOSE</Text>
        </Pressable>
      </View>
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) =>
          onPageChange(Math.round(e.nativeEvent.contentOffset.x / pageWidth))
        }
      >
        {pages}
      </ScrollView>
      <View style={s.dots}>
        {ANALYSIS_PAGES.map((name, i) => (
          <View
            key={name}
            accessibilityLabel={name}
            style={[s.dot, i === page && s.dotActive]}
          />
        ))}
      </View>
      <Text style={s.pageName}>{ANALYSIS_PAGES[page]}</Text>
    </View>
  );
}

export function AnalysisSheetView({
  analysis,
  visible,
  onClose,
}: AnalysisSheetViewProps) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState(0);
  return (
    <LandscapeModal visible={visible} onRequestClose={onClose}>
      <AnalysisContentView
        analysis={analysis}
        page={page}
        pageWidth={Math.max(280, width - spacing.xxl * 2)}
        onClose={onClose}
        onPageChange={setPage}
        insets={insets}
      />
    </LandscapeModal>
  );
}

export function AnalysisSheet() {
  const visible = useAnalysisStore((s) => s.isAnalysisOpen);
  const close = useAnalysisStore((s) => s.closeAnalysis);
  const analysis = useRaceStore((s) => s.sessionAnalysis);
  return (
    <AnalysisSheetView analysis={analysis} visible={visible} onClose={close} />
  );
}

const s = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: spacing.md,
  },
  title: {
    color: palette.text,
    fontSize: 20,
    fontWeight: "900",
    letterSpacing: 1,
  },
  closeBtn: {
    minHeight: 44,
    minWidth: 96,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: palette.accent,
    backgroundColor: palette.accentTint,
  },
  closeText: { color: palette.accent, fontWeight: "900", letterSpacing: 0.8 },
  pressed: { opacity: 0.7 },
  page: { paddingRight: spacing.xl, gap: spacing.md },
  h: { color: palette.text, fontSize: 24, fontWeight: "900" },
  sub: { color: palette.muted, fontSize: 14, ...tabularNums },
  body: { color: palette.muted, fontSize: 15, lineHeight: 21 },
  conclusion: {
    color: palette.text,
    fontSize: 17,
    lineHeight: 24,
    ...tabularNums,
  },
  row: { color: palette.text, fontSize: 15, lineHeight: 21, ...tabularNums },
  cornerBlock: { gap: spacing.xs },
  chartRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 3,
    height: 64,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  bar: { width: 10, backgroundColor: palette.good, borderRadius: radii.sm },
  barAccent: { backgroundColor: palette.accent },
  dots: {
    flexDirection: "row",
    justifyContent: "center",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: radii.pill,
    backgroundColor: palette.borderStrong,
  },
  dotActive: { backgroundColor: palette.accent },
  pageName: {
    color: palette.muted,
    textAlign: "center",
    marginTop: spacing.xs,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
});
