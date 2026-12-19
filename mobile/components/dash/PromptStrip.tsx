import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { TacticalPromptKey } from "../../utils/hudVariantData";
import {
  diagonalStrip,
  palette,
  radii,
  spacing,
  type as typeScale,
} from "../../ui/theme";

const PROMPTS: { key: TacticalPromptKey; label: string; sub: string }[] = [
  { key: "BOX_THIS_LAP", label: "BOX?", sub: "PLAN" },
  { key: "TYRE_STATUS", label: "TYRES?", sub: "WEAR · TEMP" },
  { key: "CROSSOVER", label: "CROSSOVER?", sub: "WEATHER" },
  { key: "REJOIN", label: "REJOIN?", sub: "GAPS" },
];

export interface PromptStripViewProps {
  lastRadio: string | null;
  compact?: boolean;
  portrait?: boolean;
  onPrompt: (key: TacticalPromptKey) => void;
}

/**
 * Bottom strip: four huge radio-prompt zones (≥64pt tall, no precision
 * taps while driving) plus the last radio call. Prompts only answer on
 * the radio banner — no API call.
 */
export function PromptStripView({
  lastRadio,
  compact = false,
  portrait = false,
  onPrompt,
}: PromptStripViewProps) {
  return (
    <View style={[s.strip, portrait && s.stripPortrait]}>
      <View style={[s.buttons, portrait && s.buttonsPortrait]}>
        {PROMPTS.map((prompt) => (
          <Pressable
            key={prompt.key}
            accessibilityRole="button"
            accessibilityLabel={`Radio prompt: ${prompt.label} ${prompt.sub}`}
            onPress={() => onPrompt(prompt.key)}
            style={({ pressed }) => [
              s.button,
              compact && s.buttonCompact,
              portrait && s.buttonPortrait,
              pressed && s.buttonPressed,
            ]}
          >
            <View style={[diagonalStrip, s.buttonStrip]} />
            <Text style={[s.buttonLabel, compact && s.buttonLabelCompact]}>
              {prompt.label}
            </Text>
            <Text style={s.buttonSub}>{prompt.sub}</Text>
          </Pressable>
        ))}
      </View>
      <View style={[s.radio, portrait && s.radioPortrait]}>
        <Text style={s.radioLabel}>LAST RADIO</Text>
        <Text style={s.radioText} numberOfLines={2}>
          {lastRadio ?? "—"}
        </Text>
      </View>
    </View>
  );
}

export const PromptStrip = memo(PromptStripView);

const s = StyleSheet.create({
  strip: {
    flexDirection: "row",
    gap: spacing.md,
  },
  stripPortrait: {
    flexDirection: "column",
  },
  buttons: {
    flex: 3,
    flexDirection: "row",
    gap: spacing.md,
  },
  buttonsPortrait: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  button: {
    flex: 1,
    minHeight: 68,
    backgroundColor: palette.panel,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xxs,
    paddingVertical: spacing.sm,
  },
  buttonCompact: {
    minHeight: 64,
  },
  buttonPortrait: {
    flexBasis: "48%",
    flexGrow: 1,
  },
  buttonPressed: {
    backgroundColor: palette.accentTint,
    borderColor: palette.accent,
  },
  buttonStrip: {
    backgroundColor: palette.accent,
  },
  buttonLabel: {
    color: palette.text,
    fontSize: 18,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  buttonLabelCompact: {
    fontSize: 16,
  },
  buttonSub: {
    ...typeScale.labelCompact,
    color: palette.muted,
  },
  radio: {
    flex: 1.4,
    backgroundColor: palette.panel,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    justifyContent: "center",
    gap: spacing.xxs,
  },
  radioPortrait: {
    minHeight: 52,
  },
  radioLabel: {
    ...typeScale.labelCompact,
    color: palette.accent,
  },
  radioText: {
    color: palette.text,
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 16,
  },
});
