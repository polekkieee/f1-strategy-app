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
}

const HEADLINE_COLORS: Record<Verdict["state"], string> = {
  none: palette.muted,
  stay: palette.accent,
  box: palette.accent,
  urgent: palette.warn,
  outdated: palette.muted,
};

/**
 * Centre zone — the hero. One verdict ("what do I do now"), the reason in
 * at most two lines, pace underneath, and one huge generate/refresh zone.
 */
export function VerdictPanelView({
  verdict,
  pace,
  compact = false,
  onGenerate,
}: VerdictPanelViewProps) {
  const headlineColor = HEADLINE_COLORS[verdict.state];

  return (
    <PanelView
      title="PITAI · NEXT ACTION"
      compact={compact}
      style={verdict.urgent ? s.panelUrgent : undefined}
      right={
        verdict.outdated ? (
          <Text style={s.outdatedTag}>OUTDATED</Text>
        ) : verdict.urgent ? (
          <Text style={s.urgentTag}>BOX WINDOW OPEN</Text>
        ) : null
      }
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

      <Text
        style={[s.why, compact && s.whyCompact]}
        numberOfLines={2}
      >
        {verdict.explanation ?? "Ask PitAI for the next call."}
      </Text>

      {verdict.error ? (
        <Text style={s.error} numberOfLines={1}>
          {verdict.error}
        </Text>
      ) : (
        <View style={s.metaRow}>
          <Text style={s.meta} numberOfLines={1}>
            {verdict.metaText}
          </Text>
          {verdict.gameIdealText ? (
            <Text style={s.meta}>{verdict.gameIdealText}</Text>
          ) : null}
        </View>
      )}

      <View style={s.spacer} />
      <PaceBar pace={pace} compact={compact} />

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
    </PanelView>
  );
}

export const VerdictPanel = memo(VerdictPanelView);

const s = StyleSheet.create({
  panelUrgent: {
    borderColor: palette.warn,
    borderWidth: 1.5,
  },
  headlineRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.lg,
    minHeight: 52,
  },
  headlineRowCompact: {
    minHeight: 44,
  },
  headline: {
    flex: 1,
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
  why: {
    color: palette.text,
    fontSize: 15,
    fontWeight: "600",
    lineHeight: 20,
    minHeight: 40,
    marginTop: spacing.xs,
  },
  whyCompact: {
    fontSize: 13,
    lineHeight: 15,
    minHeight: 30,
  },
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: spacing.md,
    marginTop: spacing.xs,
  },
  meta: {
    color: palette.muted,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.4,
    ...tabularNums,
  },
  error: {
    color: palette.bad,
    fontSize: 12,
    fontWeight: "800",
    marginTop: spacing.xs,
  },
  outdatedTag: {
    ...typeScale.labelCompact,
    color: palette.warn,
  },
  urgentTag: {
    ...typeScale.labelCompact,
    color: palette.warn,
  },
  spacer: {
    flex: 1,
    minHeight: spacing.sm,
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
