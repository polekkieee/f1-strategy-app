import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { sendAdviceFeedback } from "../services/strategyApi";
import { LandscapeModal, LANDSCAPE_MODAL_ORIENTATIONS } from "./LandscapeModal";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { sheetPadding, ZERO_INSETS, type EdgeInsets } from "../utils/safeArea";
import { useShallow } from "zustand/react/shallow";
import { useRaceStore } from "../store/useRaceStore";
import { usePostRaceStore } from "../store/usePostRaceStore";
import {
  palette,
  radii,
  spacing,
  tabularNums,
  type as typeScale,
} from "../ui/theme";

const getWearColor = (wearPercentage: number) =>
  wearPercentage >= 70
    ? palette.bad
    : wearPercentage >= 50
      ? palette.warn
      : palette.good;

export interface PostRaceSummaryViewProps {
  isOpen: boolean;
  position: number;
  currentLap: number;
  totalLaps: number;
  totalPenaltySeconds: number;
  tireWearLF: number;
  tireWearRF: number;
  tireWearLR: number;
  tireWearRR: number;
  penalties?: string[];
  trackName?: string;
  sessionType?: string;
  onClose: () => void;
  /** one-tap feedback on the AI calls; omitted = no feedback row */
  onFeedback?: (verdict: "good" | "bad") => void;
  feedbackGiven?: "good" | "bad" | null;
  /** real device safe-area insets; sheet content padding derives from these */
  insets?: EdgeInsets;
}

function renderTyreCorner(label: string, wear: number) {
  const color = getWearColor(wear);
  return (
    <View key={label} style={[s.tyreCorner, { borderColor: color }]}>
      <Text style={s.tyreCornerLabel}>{label}</Text>
      <Text style={[s.tyreCornerVal, { color }]}>{`${wear.toFixed(0)}%`}</Text>
    </View>
  );
}

export function PostRaceSummaryView({
  isOpen,
  position,
  currentLap,
  totalLaps,
  totalPenaltySeconds,
  tireWearLF,
  tireWearRF,
  tireWearLR,
  tireWearRR,
  penalties = [],
  trackName,
  sessionType,
  onClose,
  onFeedback,
  feedbackGiven = null,
  insets = ZERO_INSETS,
}: PostRaceSummaryViewProps) {
  const posDisplay = position > 0 ? `P${position}` : "—";
  const lapDisplay =
    totalLaps > 0 ? `${currentLap}/${totalLaps}` : `${currentLap}`;
  const penaltyDisplay = `${totalPenaltySeconds}s`;

  return (
    <LandscapeModal
      visible={isOpen}
      animationType="fade"
      supportedOrientations={LANDSCAPE_MODAL_ORIENTATIONS}
      onRequestClose={onClose}
    >
      <View style={s.backdrop}>
        <Pressable style={s.dismissArea} onPress={onClose} />
        <View style={[s.sheet, sheetPadding(insets)]}>
          <View style={s.header}>
            <View>
              <Text style={s.title}>POST-RACE SUMMARY</Text>
              {(trackName || sessionType) && (
                <Text style={s.subtitle}>
                  {trackName || "—"} · {sessionType || "Race"}
                </Text>
              )}
            </View>
            <Pressable onPress={onClose} style={s.closeBtn}>
              <Text style={s.closeText}>DISMISS</Text>
            </Pressable>
          </View>

          <ScrollView style={s.content} showsVerticalScrollIndicator={false}>
            {/* Classification & Finish Position */}
            <View style={s.heroCard}>
              <Text style={s.heroLabel}>FINAL CLASSIFICATION</Text>
              <Text style={s.heroPosition}>{posDisplay}</Text>
            </View>

            {/* Key Session Metrics */}
            <View style={s.metricsRow}>
              <View style={s.metricBox}>
                <Text style={s.metricLabel}>TOTAL LAPS</Text>
                <Text style={s.metricValue}>{lapDisplay}</Text>
              </View>
              <View style={s.metricBox}>
                <Text style={s.metricLabel}>TOTAL PENALTY</Text>
                <Text
                  style={[
                    s.metricValue,
                    totalPenaltySeconds > 0 && { color: palette.bad },
                  ]}
                >
                  {penaltyDisplay}
                </Text>
              </View>
            </View>

            {/* Penalty summary */}
            <View
              style={[
                s.penaltyBox,
                penalties.length === 0 && s.penaltyBoxClean,
              ]}
            >
              <Text style={s.sectionHeader}>PENALTY SUMMARY</Text>
              {penalties.length > 0 ? (
                penalties.map((p, idx) => (
                  <Text key={idx} style={s.penaltyItem}>
                    • {p}
                  </Text>
                ))
              ) : (
                <Text style={s.penaltyCleanText}>CLEAN · NO PENALTIES</Text>
              )}
            </View>

            {/* One-tap feedback on the AI calls (local log only) */}
            {onFeedback && (
              <View style={s.feedbackBox}>
                <Text style={s.sectionHeader}>WERE THE CALLS GOOD?</Text>
                {feedbackGiven ? (
                  <Text style={s.feedbackThanks}>
                    {feedbackGiven === "good"
                      ? "NOTED · GOOD CALLS"
                      : "NOTED · BAD CALLS"}
                  </Text>
                ) : (
                  <View style={s.feedbackRow}>
                    <Pressable
                      style={[s.feedbackBtn, s.feedbackGood]}
                      onPress={() => onFeedback("good")}
                      accessibilityLabel="Good calls"
                    >
                      <Text style={s.feedbackBtnText}>GOOD</Text>
                    </Pressable>
                    <Pressable
                      style={[s.feedbackBtn, s.feedbackBad]}
                      onPress={() => onFeedback("bad")}
                      accessibilityLabel="Bad calls"
                    >
                      <Text style={s.feedbackBtnText}>BAD</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            )}

            {/* Final Tyre Degradation */}
            <View style={s.tyresSection}>
              <Text style={s.sectionHeader}>FINAL TYRE DEGRADATION</Text>
              <View style={s.tyresGrid}>
                {renderTyreCorner("FL", tireWearLF)}
                {renderTyreCorner("FR", tireWearRF)}
                {renderTyreCorner("RL", tireWearLR)}
                {renderTyreCorner("RR", tireWearRR)}
              </View>
            </View>
          </ScrollView>

          <View style={s.footer}>
            <Pressable onPress={onClose} style={s.dismissBtn}>
              <Text style={s.dismissBtnText}>RETURN TO HUD</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </LandscapeModal>
  );
}

export type FeedbackState = {
  sessionUID: string;
  verdict: "good" | "bad";
} | null;

/**
 * Feedback belongs to one session only. The sheet component mounts once
 * and never unmounts, so keying the verdict by sessionUID is what makes
 * every new race ask GOOD/BAD again instead of showing "noted" forever.
 */
export function feedbackForSession(
  feedback: FeedbackState,
  sessionUID: string
): "good" | "bad" | null {
  return feedback && feedback.sessionUID === sessionUID
    ? feedback.verdict
    : null;
}

export function PostRaceSummarySheet() {
  const insets = useSafeAreaInsets();
  const [feedback, setFeedback] = useState<FeedbackState>(null);
  const sessionUID = useRaceStore((s) => s.sessionUID);
  const feedbackGiven = feedbackForSession(feedback, sessionUID);
  const isOpen = usePostRaceStore((s) => s.isSummaryOpen);
  const closeSummary = usePostRaceStore((s) => s.closeSummary);

  const race = useRaceStore(
    useShallow((s) => ({
      position: s.playerPosition,
      currentLap: s.currentLap,
      totalLaps: s.totalLaps,
      totalPenaltySeconds: s.totalPenaltySeconds,
      tireWearLF: s.tireWearLF,
      tireWearRF: s.tireWearRF,
      tireWearLR: s.tireWearLR,
      tireWearRR: s.tireWearRR,
      penalties: s.playerPenalties,
      trackName: s.trackName,
      sessionType: s.sessionType,
    }))
  );

  return (
    <PostRaceSummaryView
      isOpen={isOpen}
      position={race.position}
      currentLap={race.currentLap}
      totalLaps={race.totalLaps}
      totalPenaltySeconds={race.totalPenaltySeconds}
      tireWearLF={race.tireWearLF}
      tireWearRF={race.tireWearRF}
      tireWearLR={race.tireWearLR}
      tireWearRR={race.tireWearRR}
      penalties={race.penalties}
      trackName={race.trackName}
      sessionType={race.sessionType}
      onClose={closeSummary}
      feedbackGiven={feedbackGiven}
      onFeedback={(verdict) => {
        setFeedback({ sessionUID, verdict });
        // Fire-and-forget: feedback must never block the summary.
        sendAdviceFeedback(verdict, sessionUID).catch(() => {});
      }}
      insets={insets}
    />
  );
}

const s = StyleSheet.create({
  backdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    backgroundColor: palette.scrim,
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    width: 440,
    maxWidth: "88%",
    height: "100%",
    alignSelf: "stretch",
    backgroundColor: palette.panel,
    borderLeftWidth: 1,
    borderColor: palette.border,
    // content padding comes from sheetPadding(insets), see SettingsSheet
    justifyContent: "space-between",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 10,
  },
  title: {
    color: palette.text,
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  subtitle: {
    color: palette.muted,
    fontSize: 11,
    fontWeight: "600",
    marginTop: 2,
  },
  closeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: palette.border,
  },
  closeText: {
    color: palette.muted,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
  },
  content: {
    flex: 1,
    marginVertical: 4,
  },
  heroCard: {
    backgroundColor: palette.bg,
    borderWidth: 1,
    borderColor: palette.accent,
    borderRadius: radii.md,
    paddingVertical: 12,
    alignItems: "center",
    marginBottom: 10,
  },
  heroLabel: {
    ...typeScale.labelCompact,
    color: palette.muted,
  },
  heroPosition: {
    color: palette.accent,
    fontSize: 36,
    fontWeight: "900",
    letterSpacing: 1,
    ...tabularNums,
  },
  metricsRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 10,
  },
  metricBox: {
    flex: 1,
    backgroundColor: palette.bg,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.md,
    padding: 8,
    alignItems: "center",
  },
  metricLabel: {
    color: palette.muted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  metricValue: {
    color: palette.text,
    fontSize: 16,
    fontWeight: "800",
    ...tabularNums,
  },
  penaltyBox: {
    backgroundColor: palette.badTint,
    borderWidth: 1,
    borderColor: palette.bad,
    borderRadius: radii.md,
    padding: 8,
    marginBottom: 10,
  },
  penaltyBoxClean: {
    backgroundColor: palette.goodTint,
    borderColor: palette.good,
  },
  penaltyItem: {
    color: palette.bad,
    fontSize: 11,
    fontWeight: "600",
    marginTop: 2,
  },
  penaltyCleanText: {
    color: palette.good,
    fontSize: 11,
    fontWeight: "700",
    marginTop: 2,
    letterSpacing: 0.5,
  },
  tyresSection: {
    marginBottom: 10,
  },
  sectionHeader: {
    ...typeScale.labelCompact,
    color: palette.muted,
    marginBottom: spacing.sm,
  },
  tyresGrid: {
    flexDirection: "row",
    gap: 6,
  },
  tyreCorner: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: radii.md,
    paddingVertical: 6,
    paddingHorizontal: 4,
    alignItems: "center",
    backgroundColor: palette.bg,
  },
  tyreCornerLabel: {
    color: palette.muted,
    fontSize: 9,
    fontWeight: "800",
  },
  tyreCornerVal: {
    fontSize: 14,
    fontWeight: "800",
    marginTop: 2,
    ...tabularNums,
  },
  feedbackBox: {
    marginBottom: 10,
  },
  feedbackRow: {
    flexDirection: "row",
    gap: 8,
  },
  feedbackBtn: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: radii.md,
    paddingVertical: 10,
    alignItems: "center",
    backgroundColor: palette.bg,
  },
  feedbackGood: { borderColor: palette.good },
  feedbackBad: { borderColor: palette.bad },
  feedbackBtnText: {
    color: palette.text,
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 1,
  },
  feedbackThanks: {
    color: palette.muted,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  footer: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderColor: palette.border,
  },
  dismissBtn: {
    backgroundColor: palette.accent,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
  },
  dismissBtnText: {
    color: palette.onAccent,
    fontWeight: "900",
    fontSize: 12,
    letterSpacing: 1,
  },
});
