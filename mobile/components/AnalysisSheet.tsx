import { Component, useState } from "react";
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
import {
  compoundColor,
  compoundLetter,
  palette,
  radii,
  spacing,
  tabularNums,
} from "../ui/theme";
import { formatLapTime } from "../utils/format";

export const ANALYSIS_PAGES = [
  "Grid",
  "Overview",
  "Tyres",
  "Pace",
  "Fuel & ERS",
  "Setup",
] as const;

/** Page index for a horizontal scroll offset, clamped to the page range. */
export function pageFromOffset(
  offsetX: number,
  pageWidth: number,
  pageCount: number
): number {
  if (!(pageWidth > 0) || pageCount <= 0) return 0;
  return Math.min(pageCount - 1, Math.max(0, Math.round(offsetX / pageWidth)));
}

function fmt(v: number | null | undefined, digits = 1, suffix = "") {
  return v === null || v === undefined ? "—" : `${v.toFixed(digits)}${suffix}`;
}

export interface ChartPoint {
  x: number;
  y: number;
}

/**
 * Map values to chart coordinates inside a width×height box. Nulls are
 * skipped (a gap, never a fake zero). `invert` puts the smallest
 * value at the top (lap times: best lap highest).
 */
export function chartPoints(
  values: (number | null | undefined)[],
  width: number,
  height: number,
  invert = false,
  domain?: { min: number; max: number }
): ChartPoint[] {
  const present = values.filter(
    (v): v is number => v !== null && v !== undefined && Number.isFinite(v)
  );
  if (present.length === 0 || width <= 0 || height <= 0) return [];
  // Shared domain across series: without it each line normalises to
  // its own min/max and every tyre line ends at the same height.
  let min = domain ? domain.min : Math.min(...present);
  let max = domain ? domain.max : Math.max(...present);
  if (max - min < 1e-9) {
    min -= 0.5;
    max += 0.5;
  }
  const pad = 6;
  const innerW = Math.max(1, width - pad * 2);
  const innerH = Math.max(1, height - pad * 2);
  const points: ChartPoint[] = [];
  values.forEach((v, i) => {
    if (v === null || v === undefined || !Number.isFinite(v)) return;
    const x =
      values.length <= 1
        ? pad + innerW / 2
        : pad + (i / (values.length - 1)) * innerW;
    const frac = (v - min) / (max - min);
    const y = pad + (invert ? frac : 1 - frac) * innerH;
    points.push({ x, y });
  });
  return points;
}

interface LineSeries {
  key: string;
  color: string;
  values: (number | null | undefined)[];
}

/**
 * Minimal line chart without a chart library: dots plus rotated
 * segment views, axis labels supplied by the caller. All series get
 * the same line weight — no series is highlighted over another.
 */
function LineChart({
  series,
  width,
  height = 120,
  invert = false,
  topLabel,
  bottomLabel,
  leftLabel,
  rightLabel,
}: {
  series: LineSeries[];
  width: number;
  height?: number;
  invert?: boolean;
  topLabel: string;
  bottomLabel: string;
  leftLabel: string;
  rightLabel: string;
}) {
  const chartWidth = Math.max(120, width - 64);
  const allValues = series.flatMap((line) =>
    line.values.filter(
      (v): v is number => v !== null && v !== undefined && Number.isFinite(v)
    )
  );
  const domain = allValues.length
    ? { min: Math.min(...allValues), max: Math.max(...allValues) }
    : undefined;
  return (
    <View style={s.chartWrap}>
      <View style={s.chartAxisY}>
        <Text style={s.axisText}>{topLabel}</Text>
        <Text style={s.axisText}>{bottomLabel}</Text>
      </View>
      <View>
        <View
          style={[s.chartBox, { width: chartWidth, height }]}
          accessibilityLabel={`Chart from ${leftLabel} to ${rightLabel}`}
        >
          {series.map((line) => {
            const points = chartPoints(line.values, chartWidth, height, invert, domain);
            return (
              <View key={line.key} style={StyleSheet.absoluteFill}>
                {points.slice(1).map((p, i) => {
                  const prev = points[i];
                  const dx = p.x - prev.x;
                  const dy = p.y - prev.y;
                  const length = Math.hypot(dx, dy);
                  const angle = Math.atan2(dy, dx);
                  return (
                    <View
                      key={`seg-${i}`}
                      style={{
                        position: "absolute",
                        left: prev.x,
                        top: prev.y - 1,
                        width: length,
                        height: 2,
                        borderRadius: 1,
                        backgroundColor: line.color,
                        transform: [{ rotate: `${angle}rad` }],
                        transformOrigin: "left center",
                      }}
                    />
                  );
                })}
                {points.map((p, i) => (
                  <View
                    key={`dot-${i}`}
                    style={{
                      position: "absolute",
                      left: p.x - 3,
                      top: p.y - 3,
                      width: 6,
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: line.color,
                    }}
                  />
                ))}
              </View>
            );
          })}
        </View>
        <View style={[s.chartAxisX, { width: chartWidth }]}>
          <Text style={s.axisText}>{leftLabel}</Text>
          <Text style={s.axisText}>{rightLabel}</Text>
        </View>
      </View>
    </View>
  );
}

const CORNER_COLORS = [
  palette.accent,
  palette.good,
  palette.warn,
  palette.blue,
] as const;

export interface AnalysisSheetViewProps {
  analysis: SessionAnalysis | null;
  visible: boolean;
  onClose: () => void;
}

export interface AnalysisContentViewProps {
  analysis: SessionAnalysis | null;
  /** "session" or a stintId; undefined = session when >1 stint. */
  selectedView?: string;
  onSelectView?: (view: string) => void;
  page: number;
  pageWidth: number;
  onClose: () => void;
  onPageChange: (page: number) => void;
  insets?: { top: number; bottom: number; left: number; right: number };
}

/**
 * Near-full-screen stint/session analysis. Swipeable pages, opened
 * only from the garage/practice/end-of-session MONITOR button; the
 * dash itself never changes while driving. All numbers come from the
 * backend fact block (sessionAnalysis.js) — no local maths, no
 * highlight on the worst tyre, lap times always m:ss.mmm.
 *
 * Paging: every page is exactly `pageWidth` wide and the ScrollView
 * snaps to that same interval, so a neighbouring page can never
 * bleed into the current one. The indicator follows onScroll live,
 * not only momentum end.
 */
/**
 * One swipeable page with its own vertical scroll. A subtle
 * "More below" hint sits at the bottom only while content actually
 * continues below the fold — vertical scroll next to horizontal
 * swipe is otherwise undiscoverable.
 */
class AnalysisPage extends Component<
  { title: string; pageWidth: number; children: React.ReactNode },
  { moreBelow: boolean }
> {
  state = { moreBelow: false };
  private viewH = 0;
  private offsetY = 0;
  private measure = (contentH: number, viewH: number, offsetY: number) => {
    const moreBelow = contentH - viewH - offsetY > 24;
    if (moreBelow !== this.state.moreBelow) this.setState({ moreBelow });
  };
  render() {
    const { title, pageWidth, children } = this.props;
    return (
      <View style={[s.page, { width: pageWidth }]}>
        <ScrollView
          style={s.pageScroll}
          contentContainerStyle={s.pageContent}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onContentSizeChange={(_, h) =>
            this.measure(h, this.viewH, this.offsetY)
          }
          onLayout={(e) => {
            this.viewH = e.nativeEvent.layout.height;
          }}
          onScroll={(e) => {
            this.offsetY = e.nativeEvent.contentOffset.y;
            this.measure(
              e.nativeEvent.contentSize.height,
              e.nativeEvent.layoutMeasurement.height,
              e.nativeEvent.contentOffset.y
            );
          }}
        >
          <Text style={s.h}>{title}</Text>
          {children}
        </ScrollView>
        {this.state.moreBelow ? (
          <View pointerEvents="none" style={s.scrollHint}>
            <Text style={s.scrollHintText}>More below ↓</Text>
          </View>
        ) : null}
      </View>
    );
  }
}

export function AnalysisContentView({
  analysis,
  selectedView,
  onSelectView,
  page,
  pageWidth,
  onClose,
  onPageChange,
  insets = { top: 0, bottom: 0, left: 0, right: 0 },
}: AnalysisContentViewProps) {
  const stints = Array.isArray(analysis?.stints) ? analysis.stints : [];
  const view =
    selectedView ?? (stints.length > 1 ? "session" : "current");
  const isSession = view === "session" && !!analysis?.session;
  const stint = isSession
    ? (analysis!.session as unknown as SessionAnalysis["currentStint"])
    : (stints.find((s) => String(s.stintId) === view) ??
      analysis?.currentStint ??
      null);
  // Version-skew tolerance: a not-yet-restarted backend (or a cached
  // snapshot) can send an older analysis shape missing newer fields
  // (tempWindowC crashed the sheet on Sam's rig, 2026-12-28). Every
  // page reads through these defaults; missing data renders as
  // unknown, never as a render error.
  const corners = Array.isArray(stint?.corners) ? stint.corners : [];
  const lapsData = Array.isArray(stint?.lapsData) ? stint.lapsData : [];
  const tempWindow = stint?.tempWindowC ?? null;
  const pace = stint?.pace ?? null;
  const fuel = stint?.fuel ?? null;
  const ers = stint?.ers ?? null;
  const conclusions = Array.isArray(stint?.conclusions)
    ? stint.conclusions
    : Array.isArray(analysis?.conclusions)
      ? analysis.conclusions
      : [];
  const verdict = stint?.verdict ?? analysis?.verdict ?? null;
  const grid = Array.isArray(analysis?.grid) ? analysis.grid : [];
  const setupKnown = analysis?.setup?.known ?? null;
  const contentWidth = Math.max(200, pageWidth - spacing.lg * 2);
  const empty = (text: string) => <Text style={s.body}>{text}</Text>;

  const pageShell = (key: string, title: string, children: React.ReactNode) => (
    <AnalysisPage key={key} title={title} pageWidth={pageWidth}>
      {children}
    </AnalysisPage>
  );

  const wearValues = stint
    ? corners.flatMap((c) =>
        lapsData.map((l) => l.wear?.[c.key] ?? null)
      )
    : [];
  const wearPresent = wearValues.filter((v): v is number => v !== null);
  const lapTimes = stint
    ? lapsData.map((l) => (l.excludedFromPace ? null : l.lapTimeSeconds))
    : [];
  const lapPresent = lapTimes.filter((v): v is number => v !== null && v > 0);
  const fuelValues = stint ? lapsData.map((l) => l.fuelKg) : [];
  const fuelPresent = fuelValues.filter((v): v is number => v !== null);
  const firstLap = lapsData[0]?.lap;
  const lastLap = lapsData.at(-1)?.lap;

  const pages = [
    pageShell(
      "grid",
      "Grid",
      grid.length > 0 ? (
        <View>
          <View style={[s.gridRow, s.gridHeader]}>
            <Text style={[s.gridCell, s.colPos, s.gridHeaderText]}>Pos</Text>
            <Text style={[s.gridCell, s.colName, s.gridHeaderText]}>Name</Text>
            <Text style={[s.gridCell, s.colTyre, s.gridHeaderText]}>Tyre</Text>
            <Text style={[s.gridCell, s.colAge, s.gridHeaderText]}>Age</Text>
            <Text style={[s.gridCell, s.colBest, s.gridHeaderText]}>
              Best lap
            </Text>
            <Text style={[s.gridCell, s.colGap, s.gridHeaderText]}>Gap</Text>
          </View>
          {[...grid]
            .sort((a, b) => (a.position ?? 99) - (b.position ?? 99))
            .map((car) => (
              <View
                key={`${car.position ?? "car"}-${car.name ?? ""}`}
                style={[s.gridRow, car.isPlayer && s.gridRowPlayer]}
              >
                <Text style={[s.gridCell, s.colPos]}>
                  {car.position !== null ? `P${car.position}` : "—"}
                </Text>
                <Text style={[s.gridCell, s.colName]} numberOfLines={1}>
                  {car.isPlayer ? `${car.name ?? "You"} (YOU)` : car.name ?? "—"}
                </Text>
                <View style={[s.colTyre, s.tyreCell]}>
                  <View
                    style={[
                      s.compoundCircle,
                      { borderColor: compoundColor(car.compound) },
                    ]}
                  >
                    <Text
                      style={[
                        s.compoundLetter,
                        { color: compoundColor(car.compound) },
                      ]}
                    >
                      {compoundLetter(car.compound)}
                    </Text>
                  </View>
                </View>
                <Text style={[s.gridCell, s.colAge]}>
                  {fmt(car.tyreAgeLaps, 0)}
                </Text>
                <Text style={[s.gridCell, s.colBest]}>
                  {formatLapTime(car.bestLapSeconds)}
                </Text>
                <Text style={[s.gridCell, s.colGap]}>
                  {car.gapToLeaderSeconds == null
                    ? "—"
                    : car.position === 1
                      ? "leader"
                      : `+${Math.max(0, car.gapToLeaderSeconds).toFixed(3)}`}
                </Text>
              </View>
            ))}
        </View>
      ) : (
        empty("No grid comparison data in this session yet.")
      )
    ),
    pageShell(
      "overview",
      "Overview",
      <>
        {stint ? (
          <Text style={s.sub}>
            {isSession
              ? `Session laps ${stint.startLap}–${stint.endLap} · ${analysis?.session?.stintCount ?? stints.length} stints · ${stint.laps} ${stint.laps === 1 ? "lap" : "laps"}`
              : `Stint laps ${stint.startLap}–${stint.endLap} · ${stint.compound ?? "compound unknown"} · ${stint.laps} ${stint.laps === 1 ? "lap" : "laps"}`}
          </Text>
        ) : null}
        {verdict ? (
          <View style={s.verdictBox}>
            <Text style={s.verdictText}>{verdict}</Text>
          </View>
        ) : null}
        {conclusions.slice(0, 3).map((c, i) => (
          <Text key={i} style={s.conclusion}>
            {c?.text ?? ""}
          </Text>
        ))}
        {!analysis
          ? empty("No analysis yet. Complete a few laps first.")
          : null}
      </>
    ),
    pageShell(
      "tyres",
      "Tyres",
      stint ? (
        <>
          <Text style={s.sub}>
            {tempWindow
              ? `${stint.compound ?? "Tyre"} temp window ${tempWindow.min}–${tempWindow.max}°C${tempWindow.assumed ? " (assumed)" : ""} · wear countdown to ${corners[0]?.wearThresholdPercent ?? 70}%`
              : `${stint.compound ?? "Tyre"} · wear countdown to ${corners[0]?.wearThresholdPercent ?? 70}%`}
          </Text>
          {isSession
            ? (analysis?.session?.stintSummaries ?? []).map((sm) => (
                <Text key={sm.index} style={s.row}>
                  {`Stint ${sm.index} ${sm.compound ?? ""} laps ${sm.startLap}–${sm.endLap}: end wear LF ${fmt(sm.endWearPercent.LF, 0, "%")} RF ${fmt(sm.endWearPercent.RF, 0, "%")} LR ${fmt(sm.endWearPercent.LR, 0, "%")} RR ${fmt(sm.endWearPercent.RR, 0, "%")}`}
                </Text>
              ))
            : null}
          <LineChart
            width={contentWidth}
            series={corners.map((c, i) => ({
              key: c.key,
              color: CORNER_COLORS[i % CORNER_COLORS.length],
              values: lapsData.map((l) => l.wear?.[c.key] ?? null),
            }))}
            topLabel={
              wearPresent.length
                ? `${Math.max(...wearPresent).toFixed(0)}%`
                : "—"
            }
            bottomLabel={
              wearPresent.length
                ? `${Math.min(...wearPresent).toFixed(0)}%`
                : "—"
            }
            leftLabel={firstLap !== undefined ? `Lap ${firstLap}` : "—"}
            rightLabel={lastLap !== undefined ? `Lap ${lastLap}` : "—"}
          />
          {corners.map((c, i) => (
            <View key={c.key} style={s.cornerRow}>
              <View
                style={[
                  s.legendDot,
                  { backgroundColor: CORNER_COLORS[i % CORNER_COLORS.length] },
                ]}
              />
              <Text style={[s.row, s.cornerText]}>
                {`${c.label}: ${fmt(c.currentWearPercent, 0, "%")} · ${fmt(c.wearRatePerLap, 2, "%/lap")} · avg ${fmt(c.avgSurfaceTempC, 0, "°C")} · in window ${fmt(c.tempInWindowPercent, 0, "%")}`}
                {c.lapsToWearThreshold !== null && c.lapsToWearThreshold !== undefined
                  ? c.lapsToWearThreshold <= 0
                    ? ` · past ${c.wearThresholdPercent ?? 70}% wear`
                    : ` · ${c.wearThresholdPercent ?? 70}% wear in ~${fmt(c.lapsToWearThreshold, 1)} laps`
                  : ""}
              </Text>
            </View>
          ))}
        </>
      ) : (
        empty("No tyre samples yet.")
      )
    ),
    pageShell(
      "pace",
      "Pace & sectors",
      stint ? (
        <>
          <Text style={s.row}>
            {`Best ${formatLapTime(pace?.bestLapSeconds)} · avg ${formatLapTime(pace?.avgLapSeconds)}`}
          </Text>
          <Text style={s.row}>
            {`Degradation ${pace?.degradationSecondsPerLap != null && pace.degradationSecondsPerLap >= 0 ? "+" : ""}${fmt(pace?.degradationSecondsPerLap, 3, "s/lap")} (+ = slower) · consistency σ ${fmt(pace?.consistencyStdDevSeconds, 3, "s")} · ${pace?.lapsUsed ?? lapsData.length} laps used${(pace?.lapsExcluded ?? 0) > 0 ? `, ${pace?.lapsExcluded} excluded` : ""}`}
          </Text>
          <Text style={s.row}>
            {`Sector loss vs own best: ${(pace?.sectorLossSeconds ?? []).map((v, i) => `S${i + 1} ${v === null ? "—" : v <= 0.0005 ? "best" : `+${v.toFixed(3)}s`}`).join(" · ")}`}
          </Text>
          {pace?.theoreticalBestSeconds ? (
            <Text style={s.row}>
              {`Theoretical best ${formatLapTime(pace.theoreticalBestSeconds)} (sum of best sectors)`}
            </Text>
          ) : null}
          {(pace?.excludedLaps?.length ?? 0) > 0 ? (
            <Text style={s.sub}>
              {`Excluded from pace: ${pace!.excludedLaps!.map((l) => `lap ${l.lap} (${l.kind})`).join(" · ")}`}
            </Text>
          ) : null}
          {lapPresent.length > 0 && lapPresent.length < 4 ? (
            <Text style={s.sub}>{`Only ${lapPresent.length} representative ${lapPresent.length === 1 ? "lap" : "laps"} — too few for a trend.`}</Text>
          ) : null}
          <LineChart
            width={contentWidth}
            invert
            series={[{ key: "lap", color: palette.accent, values: lapTimes }]}
            topLabel={
              lapPresent.length ? formatLapTime(Math.min(...lapPresent)) : "—"
            }
            bottomLabel={
              lapPresent.length ? formatLapTime(Math.max(...lapPresent)) : "—"
            }
            leftLabel={firstLap !== undefined ? `Lap ${firstLap}` : "—"}
            rightLabel={lastLap !== undefined ? `Lap ${lastLap}` : "—"}
          />
        </>
      ) : (
        empty("No pace samples yet.")
      )
    ),
    pageShell(
      "fuel",
      "Fuel & ERS",
      stint ? (
        <>
          <Text style={s.row}>
            {`Fuel use ${fmt(fuel?.kgPerLap, 2, " kg/lap")}${fuel?.totalUsedKg != null ? ` · total used ${fmt(fuel.totalUsedKg, 1, " kg")}` : ""} · in tank ${fmt(fuel?.fuelKgNow, 1, " kg")} · covers ~${fmt(fuel?.projectedLapsRemaining, 1)} laps`}
          </Text>
          <Text style={s.row}>
            {`ERS deploy ${fmt(ers?.avgDeployedPerLapJ != null ? ers.avgDeployedPerLapJ / 1e6 : null, 2, " MJ/lap")} · harvest ${fmt(ers?.avgHarvestedPerLapJ != null ? ers.avgHarvestedPerLapJ / 1e6 : null, 2, " MJ/lap")} · net ${ers?.netPerLapJ != null ? `${ers.netPerLapJ >= 0 ? "+" : ""}${(ers.netPerLapJ / 1e6).toFixed(2)} MJ/lap (${ers.netPerLapJ >= 0 ? "charging" : "draining"})` : "—"} · storage now ${fmt(ers?.storagePercentNow, 0, "%")}`}
          </Text>
          <LineChart
            width={contentWidth}
            series={[{ key: "fuel", color: palette.good, values: fuelValues }]}
            topLabel={
              fuelPresent.length
                ? `${Math.max(...fuelPresent).toFixed(1)} kg`
                : "—"
            }
            bottomLabel={
              fuelPresent.length
                ? `${Math.min(...fuelPresent).toFixed(1)} kg`
                : "—"
            }
            leftLabel={firstLap !== undefined ? `Lap ${firstLap}` : "—"}
            rightLabel={lastLap !== undefined ? `Lap ${lastLap}` : "—"}
          />
          <Text style={s.sub}>ERS storage % per lap</Text>
          <LineChart
            width={contentWidth}
            series={[
              {
                key: "ers",
                color: palette.blue,
                values: lapsData.map((l) => l.ersStoragePercent),
              },
            ]}
            topLabel={`${Math.max(0, ...lapsData.map((l) => l.ersStoragePercent ?? 0)).toFixed(0)}%`}
            bottomLabel={`${Math.min(100, ...lapsData.map((l) => l.ersStoragePercent ?? 100)).toFixed(0)}%`}
            leftLabel={firstLap !== undefined ? `Lap ${firstLap}` : "—"}
            rightLabel={lastLap !== undefined ? `Lap ${lastLap}` : "—"}
          />
        </>
      ) : (
        empty("No fuel samples yet.")
      )
    ),
    pageShell(
      "setup",
      "Setup",
      <>
        <Text style={s.row}>
          {`Front brake bias ${fmt(setupKnown?.frontBrakeBiasPercent, 0, "%")}${setupKnown?.antiLockBrakesOn != null ? ` · ABS ${setupKnown.antiLockBrakesOn ? "on" : "off"}` : ""}`}
        </Text>
        {analysis?.setup.balanceProxy ? (
          <Text style={s.conclusion}>{analysis.setup.balanceProxy.text}</Text>
        ) : (
          <Text style={s.body}>
            Drive a stint first; balance shows up in wear and temps.
          </Text>
        )}
        <Text style={s.body}>
          {analysis?.setup.note ??
            "Advice comes from comparing your own stints A/B."}
        </Text>
      </>
    ),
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
        <Text style={s.title}>MONITOR</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close monitor"
          onPress={onClose}
          style={({ pressed }) => [s.closeBtn, pressed && s.pressed]}
        >
          <Text style={s.closeText}>CLOSE</Text>
        </Pressable>
      </View>
      {stints.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={s.selector}
          contentContainerStyle={s.selectorContent}
        >
          {[
            ...(analysis?.session
              ? [{ key: "session", label: `Session · ${stints.length} stint${stints.length === 1 ? "" : "s"}` }]
              : []),
            ...stints.map((st, i) => ({
              key: String(st.stintId),
              label: `Stint ${i + 1} · ${st.compound ?? "?"} · laps ${st.startLap}–${st.endLap}`,
            })),
          ].map((opt) => (
            <Pressable
              key={opt.key}
              accessibilityRole="button"
              accessibilityLabel={`Show ${opt.label}`}
              onPress={() => onSelectView?.(opt.key)}
              style={[s.chip, view === opt.key && s.chipActive]}
            >
              <Text style={[s.chipText, view === opt.key && s.chipTextActive]}>
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      <ScrollView
        horizontal
        pagingEnabled
        snapToInterval={pageWidth}
        decelerationRate="fast"
        disableIntervalMomentum
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={(e) =>
          onPageChange(
            pageFromOffset(
              e.nativeEvent.contentOffset.x,
              pageWidth,
              ANALYSIS_PAGES.length
            )
          )
        }
        onMomentumScrollEnd={(e) =>
          onPageChange(
            pageFromOffset(
              e.nativeEvent.contentOffset.x,
              pageWidth,
              ANALYSIS_PAGES.length
            )
          )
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
  const [selectedView, setSelectedView] = useState<string | undefined>(undefined);
  // The page is exactly as wide as the ScrollView viewport: window
  // minus safe-area insets minus the sheet's own horizontal padding.
  // Anything else makes paging snap to a different width than the
  // pages, which is what let neighbouring pages bleed in.
  const pageWidth = Math.max(
    280,
    width - insets.left - insets.right - spacing.xl * 2
  );
  return (
    <LandscapeModal
      visible={visible}
      onRequestClose={onClose}
      transparent={false}
      animationType="slide"
    >
      <AnalysisContentView
        analysis={analysis}
        selectedView={selectedView}
        onSelectView={setSelectedView}
        page={page}
        pageWidth={pageWidth}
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
  page: { flex: 1 },
  pageScroll: { flex: 1 },
  pageContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    gap: spacing.md,
  },
  h: { color: palette.text, fontSize: 24, fontWeight: "900" },
  sub: { color: palette.muted, fontSize: 14, ...tabularNums },
  body: { color: palette.muted, fontSize: 15, lineHeight: 21, flexShrink: 1 },
  conclusion: {
    color: palette.text,
    fontSize: 17,
    lineHeight: 24,
    flexShrink: 1,
    ...tabularNums,
  },
  row: {
    color: palette.text,
    fontSize: 15,
    lineHeight: 21,
    flexShrink: 1,
    ...tabularNums,
  },
  cornerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: radii.pill,
    marginTop: 5,
  },
  cornerText: { flex: 1 },
  chartWrap: { flexDirection: "row", gap: spacing.sm },
  chartAxisY: {
    width: 52,
    justifyContent: "space-between",
    alignItems: "flex-end",
    paddingVertical: spacing.xs,
  },
  chartBox: {
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderColor: palette.border,
    overflow: "hidden",
  },
  chartAxisX: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: spacing.xs,
  },
  axisText: { color: palette.muted, fontSize: 12, ...tabularNums },
  gridRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 40,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
    gap: spacing.sm,
  },
  gridHeader: { minHeight: 32 },
  gridRowPlayer: {
    backgroundColor: palette.accentTint,
    borderLeftWidth: 3,
    borderLeftColor: palette.accent,
  },
  gridCell: { color: palette.text, fontSize: 15, ...tabularNums },
  gridHeaderText: {
    color: palette.muted,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  colPos: { width: 48 },
  colName: { flex: 1 },
  colTyre: { width: 52 },
  colAge: { width: 48, textAlign: "right" },
  colBest: { width: 96, textAlign: "right" },
  tyreCell: { alignItems: "center" },
  compoundCircle: {
    width: 28,
    height: 28,
    borderRadius: radii.pill,
    borderWidth: 2,
    justifyContent: "center",
    alignItems: "center",
  },
  compoundLetter: { fontSize: 13, fontWeight: "900" },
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
  scrollHint: {
    position: "absolute",
    bottom: spacing.sm,
    alignSelf: "center",
    backgroundColor: palette.accentTint,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  scrollHintText: { color: palette.accent, fontSize: 12, fontWeight: "800" },
  verdictBox: {
    borderLeftWidth: 3,
    borderLeftColor: palette.accent,
    backgroundColor: palette.accentTint,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  verdictText: { color: palette.text, fontSize: 17, lineHeight: 24, fontWeight: "700" },
  colGap: { width: 84, textAlign: "right" },
  selector: { flexGrow: 0, marginBottom: spacing.sm },
  selectorContent: { gap: spacing.sm, paddingRight: spacing.sm },
  chip: {
    minHeight: 36, justifyContent: "center", paddingHorizontal: spacing.md,
    borderRadius: radii.pill, borderWidth: 1, borderColor: palette.border,
  },
  chipActive: { borderColor: palette.accent, backgroundColor: palette.accentTint },
  chipText: { color: palette.muted, fontSize: 13, fontWeight: "800" },
  chipTextActive: { color: palette.accent },
  pageName: {
    color: palette.muted,
    textAlign: "center",
    marginTop: spacing.xs,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
});
