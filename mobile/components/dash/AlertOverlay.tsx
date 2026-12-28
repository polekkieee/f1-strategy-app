import { memo, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { AlertTone, DashAlert } from "../../utils/dashData";
import {
  palette,
  radii,
  spacing,
  tabularNums,
  type as typeScale,
} from "../../ui/theme";

const TONES: Record<
  AlertTone,
  { border: string; tint: string; badgeBg: string; badgeText: string }
> = {
  bad: {
    border: palette.bad,
    tint: palette.badTint,
    badgeBg: palette.bad,
    badgeText: palette.onBad,
  },
  warn: {
    border: palette.warn,
    tint: palette.warnTint,
    badgeBg: palette.warn,
    badgeText: palette.onWarn,
  },
  accent: {
    border: palette.accent,
    tint: palette.accentTint,
    badgeBg: palette.accent,
    badgeText: palette.onAccent,
  },
};

/**
 * Reserved banner lane heights. The lane is always in the layout flow —
 * empty or not — between the dash area and the prompt strip, so a banner
 * can never cover the primary CTA (GENERATE/REFRESH PLAN, GENERATE RUN
 * PLAN) or the headline, and the CTA never jumps when a banner appears
 * or disappears. Trade-off: the lane always costs this height, even
 * when empty; in return nothing is ever covered and nothing shifts.
 * Compact landscape (e.g. 844x390) keeps the lane at one banner line;
 * portrait can afford two lines for longer radio answers.
 */
export function bannerLaneHeight(tier: {
  compact: boolean;
  portrait: boolean;
}): number {
  if (tier.portrait) return 52;
  return tier.compact ? 40 : 44;
}

export interface BannerSelection {
  /** highest-priority fresh alert to show, if any */
  alert: DashAlert | null;
  /** radio answer to show — always wins the lane when present */
  radio: string | null;
}

/**
 * How long an alert banner stays in the lane. A warning is news when
 * it appears; after this it expires from the lane instead of sitting
 * there as permanent wallpaper for a whole session (the quali rain
 * warning that blocked RUN?/TRAFFIC? answers for an entire session).
 * The vertical side lines stay while the condition is active, so the
 * situation remains visible as a compact indicator, and the banner
 * only returns when the alert's signature materially changes.
 */
export const ALERT_BANNER_TTL_MS = 20_000;

export interface AlertBannerRecord {
  signature: string;
  /** when this signature first appeared in the lane */
  shownAtMs: number;
}

export type AlertBannerRecords = ReadonlyMap<string, AlertBannerRecord>;

/**
 * Reconcile banner records with the currently active alerts: a new
 * alert or a materially changed signature starts a fresh TTL window;
 * an unchanged alert keeps its original shownAt (so it expires);
 * alerts that are gone are forgotten, so if the situation returns
 * later it is news again.
 */
export function reconcileAlertBanners(
  records: AlertBannerRecords,
  alerts: DashAlert[],
  nowMs: number
): Map<string, AlertBannerRecord> {
  const next = new Map<string, AlertBannerRecord>();
  for (const alert of alerts) {
    const existing = records.get(alert.key);
    next.set(
      alert.key,
      existing && existing.signature === alert.signature
        ? existing
        : { signature: alert.signature, shownAtMs: nowMs }
    );
  }
  return next;
}

/** Alerts whose banner is still fresh (within its TTL window). */
export function freshAlerts(
  alerts: DashAlert[],
  records: AlertBannerRecords,
  nowMs: number,
  ttlMs: number = ALERT_BANNER_TTL_MS
): DashAlert[] {
  return alerts.filter((alert) => {
    const record = records.get(alert.key);
    return (
      record !== undefined &&
      record.signature === alert.signature &&
      nowMs - record.shownAtMs < ttlMs
    );
  });
}

/** Milliseconds until the next fresh banner expires, or null. */
export function msUntilBannerExpiry(
  alerts: DashAlert[],
  records: AlertBannerRecords,
  nowMs: number,
  ttlMs: number = ALERT_BANNER_TTL_MS
): number | null {
  let earliest: number | null = null;
  for (const alert of freshAlerts(alerts, records, nowMs, ttlMs)) {
    const record = records.get(alert.key);
    if (!record) continue;
    const remaining = record.shownAtMs + ttlMs - nowMs;
    if (earliest === null || remaining < earliest) earliest = remaining;
  }
  return earliest;
}

/**
 * One banner at a time in the lane, no hidden queue:
 * 1. A radio/prompt answer always wins — the driver just asked for
 *    it, so it is the most relevant thing right now. It is never
 *    stacked behind a warning as an invisible "+1".
 * 2. Otherwise the highest-priority fresh alert shows (buildAlerts
 *    pre-sorts: penalties, SC/VSC, pitting; quali rain, then clock).
 *    Expired alerts are filtered out before this by freshAlerts().
 * Anything not shown is simply not shown — no +N badge.
 */
export function selectBanner(
  alerts: DashAlert[],
  radioBanner: string | null
): BannerSelection {
  if (radioBanner) return { alert: null, radio: radioBanner };
  return { alert: alerts[0] ?? null, radio: null };
}

export interface BannerLaneViewProps {
  alerts: DashAlert[];
  /** transient radio answer (null = hidden) */
  radioBanner?: string | null;
  compact?: boolean;
  portrait?: boolean;
}

/**
 * The banner lane: a fixed-height slot in the layout flow. Taps pass
 * through (pointerEvents none) so the CTA and prompt buttons stay
 * tappable while a banner is visible.
 */
export function BannerLaneView({
  alerts,
  radioBanner = null,
  compact = false,
  portrait = false,
}: BannerLaneViewProps) {
  const { alert, radio } = selectBanner(alerts, radioBanner);
  const height = bannerLaneHeight({ compact, portrait });

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden={!alert && !radio}
      importantForAccessibility={
        !alert && !radio ? "no-hide-descendants" : "auto"
      }
      style={[s.lane, { height }]}
    >
      {alert ? (
        <View
          accessibilityLiveRegion={alert.assertive ? "assertive" : "polite"}
          style={[s.banner, { borderColor: TONES[alert.tone].border }]}
        >
          <View style={[s.tint, { backgroundColor: TONES[alert.tone].tint }]} />
          <View
            style={[s.badge, { backgroundColor: TONES[alert.tone].badgeBg }]}
          >
            <Text style={[s.badgeText, { color: TONES[alert.tone].badgeText }]}>
              {alert.badge}
            </Text>
          </View>
          <Text style={s.text} numberOfLines={1}>
            {alert.text}
          </Text>
        </View>
      ) : radio ? (
        <View
          accessibilityLiveRegion="polite"
          style={[s.banner, s.radioBanner]}
        >
          <Text
            style={[s.text, s.radioText]}
            numberOfLines={portrait ? 2 : 1}
            adjustsFontSizeToFit
            minimumFontScale={0.9}
          >
            {radio}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Track banner freshness: records when each alert signature first
 * appeared so banners expire after ALERT_BANNER_TTL_MS and only
 * return on a material change. Returns only the fresh alerts for
 * the lane; side lines keep using the full active list. Note the
 * TTL keeps running while a radio answer preempts the lane (answers
 * show ~4s of the 20s window); the warning returns afterwards if
 * still fresh.
 */
export function useFreshAlerts(alerts: DashAlert[]): DashAlert[] {
  const recordsRef = useRef<AlertBannerRecords>(new Map());
  const [, setExpiryTick] = useState(0);
  const nowMs = Date.now();
  recordsRef.current = reconcileAlertBanners(recordsRef.current, alerts, nowMs);
  const visible = freshAlerts(alerts, recordsRef.current, nowMs);

  useEffect(() => {
    const remaining = msUntilBannerExpiry(
      alerts,
      recordsRef.current,
      Date.now()
    );
    if (remaining === null) return;
    const timer = setTimeout(
      () => setExpiryTick((tick) => tick + 1),
      remaining + 50
    );
    return () => clearTimeout(timer);
  });

  return visible;
}

export const BannerLane = memo(BannerLaneView);

/**
 * Universal alert indication: ONLY vertical lines at the sides, in the
 * top alert's tone colour (penalty red, SC/VSC/rain amber, quali clock
 * red, pitting teal). No full frame around the dash: a border + padding
 * shrank the content box, cramped the panels and clipped the position
 * text ("P12" read as "D12" under the safety-car frame). The lines are
 * an absolute overlay in the gutter beside the main area (negative
 * offsets into the root padding, inside the safe area), pointerEvents
 * none, so panel layout is byte-identical with and without an alert.
 */
export function alertSideLineColor(
  alerts: DashAlert[],
  safetyCarActive = false
): string | null {
  if (alerts.length > 0) return TONES[alerts[0].tone].border;
  return safetyCarActive ? palette.warn : null;
}

export function AlertSideLines({
  alerts,
  safetyCarActive = false,
}: {
  alerts: DashAlert[];
  safetyCarActive?: boolean;
}) {
  const color = alertSideLineColor(alerts, safetyCarActive);
  if (!color) return null;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={s.sideLineGutter}
    >
      <View style={[s.sideLine, s.sideLineLeft, { backgroundColor: color }]} />
      <View style={[s.sideLine, s.sideLineRight, { backgroundColor: color }]} />
    </View>
  );
}

const s = StyleSheet.create({
  sideLine: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: 4,
    borderRadius: 2,
    zIndex: 5,
  },
  sideLineGutter: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: -8,
    right: -8,
    zIndex: 5,
  },
  sideLineLeft: { left: 0 },
  sideLineRight: { right: 0 },
  lane: {
    // fixed height from bannerLaneHeight() at render time; always
    // reserved so the CTA position never depends on banner state
  },
  banner: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    // vertical lines only: no horizontal alert border eating height
    borderLeftWidth: 3,
    borderRightWidth: 3,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: palette.panel,
    overflow: "hidden",
  },
  radioBanner: {
    backgroundColor: palette.panelRaised,
    borderColor: palette.accent,
  },
  tint: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    borderRadius: radii.md,
  },
  badge: {
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xxs,
  },
  badgeText: {
    ...typeScale.label,
  },
  text: {
    flex: 1,
    minWidth: 0,
    color: palette.text,
    fontSize: 17,
    lineHeight: 20,
    fontWeight: "900",
    letterSpacing: 0.8,
    ...tabularNums,
  },
  radioText: {
    fontWeight: "800",
    textAlign: "center",
  },
});
