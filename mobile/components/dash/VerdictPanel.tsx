import { memo } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { Pace, Verdict } from "../../utils/dashData";
import {
  palette,
  radii,
  spacing,
  tabularNums,
  type as typeScale,
} from "../../ui/theme";
import { CompoundChipView, PanelView } from "./Panel";
import { PaceBar } from "./PaceBar";

export interface VerdictPanelViewProps {
  verdict: Verdict;
  pace: Pace;
  compact?: boolean;
  onGenerate: () => void;
  onApprovePlan?: () => void;
  onIgnorePlan?: () => void;
}

const HEADLINE_COLORS: Record<Verdict["state"], string> = {
  none: palette.muted,
  stay: palette.accent,
  box: palette.accent,
  urgent: palette.warn,
  outdated: palette.muted,
};

/**
 * Centre zone — the hero, radicaal rustig: headline + one reason +
 * generate/refresh. No header, no confidence/meta row, no game-ideal
 * line; an empty state is one honest sentence, not three. Pace only
 * appears when there is real pace data.
 */
export function VerdictPanelView({
  verdict,
  pace,
  compact = false,
  onGenerate,
  onApprovePlan,
  onIgnorePlan,
}: VerdictPanelViewProps) {
  const headlineColor = HEADLINE_COLORS[verdict.state];
  const reason = verdict.error ?? verdict.explanation;

  return (
    <PanelView
      compact={compact}
      style={verdict.urgent ? s.panelUrgent : undefined}
    >
      <View style={[s.headlineRow, compact && s.headlineRowCompact]}>
        <Text
          style={[
            s.headline,
            compact && s.headlineCompact,
            { color: headlineColor },
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {verdict.headline}
        </Text>
        {verdict.targetCompound ? (
          <View style={s.target}>
            <CompoundChipView
              compound={verdict.targetCompound}
              size={compact ? "md" : "lg"}
            />
            {verdict.lapsToGoText ? (
              <Text style={s.lapsToGo}>{verdict.lapsToGoText}</Text>
            ) : null}
          </View>
        ) : verdict.lapsToGoText ? (
          <Text style={s.lapsToGo}>{verdict.lapsToGoText}</Text>
        ) : null}
      </View>

      {verdict.reason ? (
        <Text style={s.reason} numberOfLines={1}>
          {verdict.reason.toUpperCase()}
        </Text>
      ) : null}
      {reason ? (
        <Text
          style={[
            s.why,
            compact && s.whyCompact,
            verdict.error ? s.error : null,
          ]}
          numberOfLines={verdict.plan ? 1 : 2}
        >
          {reason}
        </Text>
      ) : null}

      {verdict.plan ? (
        <View style={s.planBlock}>
          {verdict.plan.runs.map((run) => (
            <View key={run.role} style={s.planRunRow}>
              <Text
                style={[
                  s.planRunLabel,
                  run.status === "done" && s.planRunDone,
                  run.status === "due" && s.planRunDue,
                ]}
                numberOfLines={1}
              >
                {run.status === "done" ? "✓ " : run.status === "due" ? "▶ " : ""}
                {run.label}
              </Text>
              <Text style={[s.planRunOut, run.status === "done" && s.planRunDone]} numberOfLines={1}>
                OUT {run.departClock}
              </Text>
              <Text style={[s.planRunCompound, run.status === "done" && s.planRunDone]} numberOfLines={1}>
                {run.compound}
              </Text>
            </View>
          ))}
          {verdict.plan.showApprove ? (
            <View style={s.planButtons}>
              <Pressable
                style={s.approveBtn}
                onPress={onApprovePlan}
                accessibilityRole="button"
                accessibilityLabel="Approve quali plan"
              >
                <Text style={s.approveText}>APPROVE</Text>
              </Pressable>
              <Pressable
                style={s.ignoreBtn}
                onPress={onIgnorePlan}
                accessibilityRole="button"
                accessibilityLabel="Ignore quali plan"
              >
                <Text style={s.ignoreText}>IGNORE</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={[s.spacer, verdict.plan ? s.spacerPlan : null]} />
      {verdict.plan ? null : <PaceBar pace={pace} compact={compact} />}

      {verdict.showGenerate ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            verdict.loading
              ? "Generating strategy"
              : verdict.cooldownSeconds > 0
                ? `Strategy on cooldown, wait ${verdict.cooldownSeconds} seconds`
                : verdict.generateLabel
          }
          accessibilityState={{ disabled: verdict.generateDisabled }}
          onPress={onGenerate}
          disabled={verdict.generateDisabled}
          style={({ pressed }) => [
            s.generateBtn,
            compact && s.generateBtnCompact,
            verdict.generateDisabled && s.generateDisabled,
            pressed && !verdict.generateDisabled && s.pressed,
          ]}
        >
          {verdict.loading ? (
            <ActivityIndicator color={palette.onAccent} />
          ) : (
            <Text style={s.generateText}>{verdict.generateLabel}</Text>
          )}
        </Pressable>
      ) : null}
    </PanelView>
  );
}

export const VerdictPanel = memo(VerdictPanelView);

const s = StyleSheet.create({
  panelUrgent: {
    // vertical lines only, same width as the panel border so the
    // content box never shrinks: sides warn, top/bottom stay neutral
    borderLeftColor: palette.warn,
    borderRightColor: palette.warn,
    borderTopColor: palette.border,
    borderBottomColor: palette.border,
  },
  headlineRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.lg,
    minHeight: 44,
  },
  headlineRowCompact: {
    minHeight: 44,
  },
  headline: {
    flex: 1,
    minWidth: 0,
    ...typeScale.verdict,
    letterSpacing: 0.4,
    ...tabularNums,
  },
  headlineCompact: {
    ...typeScale.verdictCompact,
  },
  target: {
    alignItems: "center",
    gap: spacing.xs,
  },
  lapsToGo: {
    color: palette.text,
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0.8,
    ...tabularNums,
  },
  reason: {
    color: palette.accent,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 1,
    marginTop: spacing.xs,
  },
  why: {
    color: palette.text,
    fontSize: 15,
    fontWeight: "600",
    lineHeight: 20,
    marginTop: spacing.xs,
  },
  whyCompact: {
    fontSize: 13,
    lineHeight: 15,
  },
  error: {
    color: palette.bad,
    fontWeight: "800",
  },
  planBlock: {
    marginTop: spacing.sm,
    gap: 2,
    flexShrink: 1,
    minHeight: 0,
  },
  planRunRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.lg,
  },
  planRunLabel: {
    color: palette.text,
    fontSize: 15,
    lineHeight: 19,
    fontWeight: "900",
    letterSpacing: 0.6,
    minWidth: 104,
    ...tabularNums,
  },
  planRunOut: {
    color: palette.accent,
    fontSize: 15,
    lineHeight: 19,
    fontWeight: "900",
    minWidth: 88,
    ...tabularNums,
  },
  planRunCompound: {
    color: palette.muted,
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0.6,
    ...tabularNums,
  },
  planRunDone: {
    color: palette.muted,
    textDecorationLine: "line-through",
  },
  planRunDue: {
    color: palette.warn,
  },
  planButtons: {
    flexDirection: "row",
    gap: spacing.md,
    marginTop: spacing.xs,
    flexShrink: 0,
  },
  approveBtn: {
    flex: 1,
    minHeight: 44,
    backgroundColor: palette.accent,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
  },
  approveText: {
    color: palette.onAccent,
    fontSize: 16,
    fontWeight: "900",
    letterSpacing: 1.2,
  },
  ignoreBtn: {
    flex: 1,
    minHeight: 44,
    borderColor: palette.border,
    borderWidth: 1,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
  },
  ignoreText: {
    color: palette.muted,
    fontSize: 16,
    fontWeight: "900",
    letterSpacing: 1.2,
  },
  spacer: {
    flex: 1,
    minHeight: spacing.sm,
  },
  spacerPlan: {
    minHeight: 0,
  },
  generateBtn: {
    minHeight: 60,
    marginTop: spacing.md,
    backgroundColor: palette.accent,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
  },
  generateBtnCompact: {
    minHeight: 48,
    marginTop: spacing.sm,
  },
  generateDisabled: {
    opacity: 0.4,
  },
  generateText: {
    color: palette.onAccent,
    fontSize: 16,
    fontWeight: "900",
    letterSpacing: 1.2,
    ...tabularNums,
  },
  pressed: {
    opacity: 0.75,
  },
});
