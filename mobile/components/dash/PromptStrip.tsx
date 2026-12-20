import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { TacticalPromptKey } from "../../utils/hudVariantData";
import { diagonalStrip, palette, radii, spacing } from "../../ui/theme";

const PROMPTS: { key: TacticalPromptKey; label: string; hint: string }[] = [
  { key: "BOX_THIS_LAP", label: "BOX?", hint: "plan" },
  { key: "TYRE_STATUS", label: "TYRES?", hint: "wear and temperature" },
  { key: "CROSSOVER", label: "CROSSOVER?", hint: "weather" },
  { key: "REJOIN", label: "REJOIN?", hint: "gaps" },
];

export interface PromptStripViewProps {
  compact?: boolean;
  portrait?: boolean;
  onPrompt: (key: TacticalPromptKey) => void;
}

/**
 * Bottom strip, radicaal rustig: four huge radio-prompt zones and
 * nothing else. No sublabels, no LAST RADIO block — the answer shows
 * once, as the transient banner above this strip.
 */
export function PromptStripView({
  compact = false,
  portrait = false,
  onPrompt,
}: PromptStripViewProps) {
  return (
    <View style={[s.strip, portrait && s.stripPortrait]}>
      {PROMPTS.map((prompt) => (
        <Pressable
          key={prompt.key}
          accessibilityRole="button"
          accessibilityLabel={`Radio prompt: ${prompt.label} ${prompt.hint}`}
          onPress={() => onPrompt(prompt.key)}
          style={({ pressed }) => [
            s.button,
            compact && s.buttonCompact,
            portrait && s.buttonPortrait,
            pressed && s.buttonPressed,
          ]}
        >
          <View style={[diagonalStrip, s.buttonStrip]} />
          <Text
            style={[s.buttonLabel, compact && s.buttonLabelCompact]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
          >
            {prompt.label}
          </Text>
        </Pressable>
      ))}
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
    flexDirection: "row",
    flexWrap: "wrap",
  },
  button: {
    // basis 0 + minWidth 0: all four prompts (incl. REJOIN?) share the
    // strip equally instead of the last one overflowing off-screen
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
    minHeight: 68,
    paddingHorizontal: spacing.xs,
    backgroundColor: palette.panel,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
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
});
