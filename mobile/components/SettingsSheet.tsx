import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { LandscapeModal, LANDSCAPE_MODAL_ORIENTATIONS } from "./LandscapeModal";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { sheetPadding, ZERO_INSETS, type EdgeInsets } from "../utils/safeArea";
import { useShallow } from "zustand/react/shallow";
import { testBackendConnection } from "../config";
import {
  AI_TRIGGER_OPTIONS,
  useSettingsStore,
  type AiTriggerSettings,
} from "../store/useSettingsStore";
import { palette, radii, spacing, type as typeScale } from "../ui/theme";

export type TestStatus =
  | { kind: "idle" }
  | { kind: "testing" }
  | { kind: "ok"; host: string }
  | { kind: "error"; error: string };

export interface SettingsSheetViewProps {
  isOpen: boolean;
  activeHost: string;
  draftHost: string;
  testState: TestStatus;
  showActualTyreCompound: boolean;
  enableHapticAlerts: boolean;
  aiTriggers: AiTriggerSettings;
  onDraftHostChange: (text: string) => void;
  onTestConnection: () => void;
  onSave: () => void;
  onToggleActualTyre: (val: boolean) => void;
  onToggleHaptics: (val: boolean) => void;
  onToggleAiTrigger: (key: string, val: boolean) => void;
  onClose: () => void;
  /** real device safe-area insets; sheet content padding derives from these */
  insets?: EdgeInsets;
}

export function SettingsSheetView({
  isOpen,
  activeHost,
  draftHost,
  testState,
  showActualTyreCompound,
  enableHapticAlerts,
  aiTriggers,
  onDraftHostChange,
  onTestConnection,
  onSave,
  onToggleActualTyre,
  onToggleHaptics,
  onToggleAiTrigger,
  onClose,
  insets = ZERO_INSETS,
}: SettingsSheetViewProps) {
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
            <Text style={s.title}>SETTINGS</Text>
            <Pressable onPress={onClose} style={s.closeBtn}>
              <Text style={s.closeText}>CLOSE</Text>
            </Pressable>
          </View>

          <ScrollView
            style={s.scrollBody}
            contentContainerStyle={s.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <Text style={s.label}>BACKEND LAN HOST (IP:PORT)</Text>
            <TextInput
              value={draftHost}
              onChangeText={onDraftHostChange}
              placeholder="192.168.1.50:5000"
              placeholderTextColor={palette.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={s.input}
            />
            <Text style={s.hint}>
              Active telemetry & strategy endpoint: ws://{activeHost}
            </Text>

            {testState.kind === "ok" && (
              <Text style={[s.feedback, { color: palette.good }]}>
                Connected to {testState.host}
              </Text>
            )}
            {testState.kind === "error" && (
              <Text style={[s.feedback, { color: palette.bad }]}>
                Connection failed: {testState.error}
              </Text>
            )}

            <View style={s.divider} />

            <View style={s.toggleRow}>
              <View style={s.toggleInfo}>
                <Text style={s.toggleLabel}>
                  Show Actual Tyre Compound (C1–C5)
                </Text>
                <Text style={s.toggleHint}>
                  Display underlying Pirelli grade alongside tyre age in the
                  tyre panel
                </Text>
              </View>
              <Switch
                value={showActualTyreCompound}
                onValueChange={onToggleActualTyre}
                trackColor={{ false: palette.border, true: palette.accent }}
                thumbColor={palette.text}
                accessibilityLabel="Show Actual Tyre Compound (C1–C5)"
              />
            </View>

            <View style={s.toggleRow}>
              <View style={s.toggleInfo}>
                <Text style={s.toggleLabel}>Enable Haptic Alerts</Text>
                <Text style={s.toggleHint}>
                  Trigger vibration pulses on rig mount for critical race events
                </Text>
              </View>
              <Switch
                value={enableHapticAlerts}
                onValueChange={onToggleHaptics}
                trackColor={{ false: palette.border, true: palette.accent }}
                thumbColor={palette.text}
                accessibilityLabel="Enable Haptic Alerts"
              />
            </View>

            <View style={s.divider} />
            <Text style={s.label}>AI TRIGGERS</Text>
            <Text style={s.hint}>
              PitAI advises on its own at these moments (race & qualifying
              only). Manual GENERATE always wins.
            </Text>
            {AI_TRIGGER_OPTIONS.map((option) => (
              <View key={option.key} style={s.toggleRow}>
                <View style={s.toggleInfo}>
                  <Text style={s.toggleLabel}>{option.title}</Text>
                  <Text style={s.toggleHint}>{option.hint}</Text>
                </View>
                <Switch
                  value={aiTriggers[option.key] !== false}
                  onValueChange={(val) => onToggleAiTrigger(option.key, val)}
                  trackColor={{ false: palette.border, true: palette.accent }}
                  thumbColor={palette.text}
                  accessibilityLabel={`AI trigger: ${option.title}`}
                />
              </View>
            ))}

            <View style={s.actions}>
              <Pressable
                onPress={onTestConnection}
                disabled={testState.kind === "testing"}
                style={[
                  s.secondaryBtn,
                  testState.kind === "testing" && s.disabledBtn,
                ]}
              >
                {testState.kind === "testing" ? (
                  <ActivityIndicator color={palette.text} size="small" />
                ) : (
                  <Text style={s.secondaryBtnText}>TEST CONNECTION</Text>
                )}
              </Pressable>

              <Pressable onPress={onSave} style={s.primaryBtn}>
                <Text style={s.primaryBtnText}>SAVE & CONNECT</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </LandscapeModal>
  );
}

export function SettingsSheet() {
  const insets = useSafeAreaInsets();
  const {
    backendHost,
    showActualTyreCompound,
    enableHapticAlerts,
    aiTriggers,
    isSettingsOpen,
    setBackendHost,
    setShowActualTyreCompound,
    setEnableHapticAlerts,
    setAiTrigger,
    closeSettings,
  } = useSettingsStore(
    useShallow((s) => ({
      backendHost: s.backendHost,
      showActualTyreCompound: s.showActualTyreCompound,
      enableHapticAlerts: s.enableHapticAlerts,
      aiTriggers: s.aiTriggers,
      isSettingsOpen: s.isSettingsOpen,
      setBackendHost: s.setBackendHost,
      setShowActualTyreCompound: s.setShowActualTyreCompound,
      setEnableHapticAlerts: s.setEnableHapticAlerts,
      setAiTrigger: s.setAiTrigger,
      closeSettings: s.closeSettings,
    }))
  );

  const [draftHost, setDraftHost] = useState(backendHost);
  const [testState, setTestState] = useState<TestStatus>({ kind: "idle" });

  useEffect(() => {
    if (isSettingsOpen) {
      setDraftHost(backendHost);
      setTestState({ kind: "idle" });
    }
  }, [backendHost, isSettingsOpen]);

  const handleTestConnection = async () => {
    setTestState({ kind: "testing" });
    const result = await testBackendConnection(draftHost);
    if (result.ok) {
      setDraftHost(result.host);
      setTestState({ kind: "ok", host: result.host });
    } else {
      setTestState({ kind: "error", error: result.error });
    }
  };

  const handleSave = async () => {
    const saved = await setBackendHost(draftHost);
    setDraftHost(saved);
    closeSettings();
  };

  return (
    <SettingsSheetView
      isOpen={isSettingsOpen}
      activeHost={backendHost}
      draftHost={draftHost}
      testState={testState}
      showActualTyreCompound={showActualTyreCompound}
      enableHapticAlerts={enableHapticAlerts}
      aiTriggers={aiTriggers}
      onDraftHostChange={(text) => {
        setDraftHost(text);
        if (testState.kind !== "idle") setTestState({ kind: "idle" });
      }}
      onTestConnection={handleTestConnection}
      onSave={handleSave}
      onToggleActualTyre={(val) => {
        void setShowActualTyreCompound(val);
      }}
      onToggleHaptics={(val) => {
        void setEnableHapticAlerts(val);
      }}
      onToggleAiTrigger={(key, val) => {
        void setAiTrigger(key, val);
      }}
      onClose={closeSettings}
      insets={insets}
    />
  );
}

const s = StyleSheet.create({
  backdrop: {
    // pinned to the full modal frame: the sheet is a right slide-over at
    // full height, never a bottom strip with content below the fold
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    backgroundColor: palette.scrim,
    justifyContent: "flex-end",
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
    // content padding comes from sheetPadding(insets): sheet background
    // bleeds to the edge, content stays inside the safe area
  },
  scrollBody: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 16,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  title: {
    color: palette.text,
    fontSize: 16,
    fontWeight: "900",
    letterSpacing: 1.2,
  },
  closeBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: palette.bg,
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
  label: {
    ...typeScale.label,
    color: palette.muted,
    marginBottom: spacing.sm,
  },
  input: {
    backgroundColor: palette.bg,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.md,
    color: palette.text,
    fontSize: 14,
    fontWeight: "600",
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontFamily: "monospace",
  },
  hint: {
    color: palette.muted,
    fontSize: 11,
    marginTop: 6,
  },
  feedback: {
    fontSize: 12,
    fontWeight: "600",
    marginTop: 8,
  },
  divider: {
    height: 1,
    backgroundColor: palette.border,
    marginVertical: 14,
  },
  toggleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
  },
  toggleInfo: {
    flex: 1,
    marginRight: 16,
  },
  toggleLabel: {
    color: palette.text,
    fontSize: 13,
    fontWeight: "700",
  },
  toggleHint: {
    color: palette.muted,
    fontSize: 10,
    marginTop: 2,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 18,
  },
  secondaryBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: {
    color: palette.text,
    fontWeight: "800",
    fontSize: 11,
    letterSpacing: 0.6,
  },
  primaryBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radii.md,
    backgroundColor: palette.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    color: palette.onAccent,
    fontWeight: "900",
    fontSize: 12,
    letterSpacing: 0.8,
  },
  disabledBtn: {
    opacity: 0.5,
  },
});
