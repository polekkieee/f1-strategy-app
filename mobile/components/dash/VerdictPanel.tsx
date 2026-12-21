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
          numberOfLines={2}
        >
          {reason}
        </Text>
      ) : null}

      <View style={s.spacer} />
      <PaceBar pace={pace} compact={compact} />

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
    minHeight: 52,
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
