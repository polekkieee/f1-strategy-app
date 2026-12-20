import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";

export const DEFAULT_BACKEND_HOST = process.env.DEV_HOST_IP || "localhost:5000";
export const BACKEND_HOST_STORAGE_KEY = "f1_settings_backend_host";
export const SHOW_ACTUAL_TYRE_COMPOUND_STORAGE_KEY =
  "f1_settings_show_actual_tyre_compound";
export const ENABLE_HAPTIC_ALERTS_STORAGE_KEY =
  "f1_settings_enable_haptic_alerts";
export const HUD_LAYOUT_STORAGE_KEY = "f1_settings_hud_layout";
export const AI_TRIGGERS_STORAGE_KEY = "f1_settings_ai_triggers";

/** AI trigger toggles; keys mirror backend/aiTriggers.js. All default on:
 * cooldowns + budget in the backend keep them from spamming. */
export const AI_TRIGGER_OPTIONS: {
  key: string;
  title: string;
  hint: string;
}[] = [
  {
    key: "sessionStart",
    title: "Session start advice",
    hint: "Opening plan when a race or qualifying starts",
  },
  {
    key: "safetyCar",
    title: "Safety car / VSC",
    hint: "Re-plan when a safety car is deployed",
  },
  {
    key: "pitWindow",
    title: "Pit window opens",
    hint: "Advice when the ideal pit lap arrives",
  },
  {
    key: "tyreCliff",
    title: "Tyre cliff",
    hint: "Advice when wear passes 60%",
  },
  {
    key: "undercutGap",
    title: "Undercut gap",
    hint: "Advice when you close to undercut range",
  },
  { key: "penalty", title: "Penalty", hint: "Re-plan after a penalty" },
  { key: "damage", title: "Damage", hint: "Re-plan after damage" },
  {
    key: "finalLaps",
    title: "Final 5 laps",
    hint: "Definitive call near the finish",
  },
  {
    key: "rainChange",
    title: "Rain forecast change",
    hint: "Advice when rain enters or leaves the forecast",
  },
  {
    key: "qualiClock",
    title: "Qualifying clock",
    hint: "Run advice at 5 / 3 / 1 minutes left",
  },
  {
    key: "qualiCut",
    title: "Below the cut",
    hint: "Advice when you drop below the elimination cut",
  },
];

export type AiTriggerSettings = Record<string, boolean>;

export const DEFAULT_AI_TRIGGERS: AiTriggerSettings = Object.fromEntries(
  AI_TRIGGER_OPTIONS.map((o) => [o.key, true])
);

export function normalizeAiTriggers(raw: unknown): AiTriggerSettings {
  const out = { ...DEFAULT_AI_TRIGGERS };
  if (raw && typeof raw === "object") {
    for (const { key } of AI_TRIGGER_OPTIONS) {
      const value = (raw as Record<string, unknown>)[key];
      if (typeof value === "boolean") out[key] = value;
    }
  }
  return out;
}

/** Push trigger settings to the backend; failures are non-fatal (the
 * backend keeps its defaults until the next sync). */
let triggerSyncFetch: typeof fetch | null = null;
/** Tests inject a fake (or null to disable); app uses global fetch. */
export function configureTriggerSyncFetch(fn: typeof fetch | null): void {
  triggerSyncFetch = fn;
}

export async function syncTriggerSettings(
  host: string,
  triggers: AiTriggerSettings,
  fetchFn?: typeof fetch
): Promise<boolean> {
  const doFetch = fetchFn ?? triggerSyncFetch ?? fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    const res = await doFetch(
      `http://${normalizeBackendHost(host)}/api/trigger-settings`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ triggers }),
        signal: ctrl.signal,
      }
    );
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export type HudLayoutType =
  "thumb_wings" | "command_deck" | "hybrid_tiles" | "classic";

export const DEFAULT_HUD_LAYOUT: HudLayoutType = "classic";

export const HUD_LAYOUT_OPTIONS: {
  id: HudLayoutType;
  title: string;
  subtitle: string;
}[] = [
  {
    id: "thumb_wings",
    title: "Thumb-Wings",
    subtitle: "Split outer touch buttons for wheel-rim reach",
  },
  {
    id: "command_deck",
    title: "Command Deck",
    subtitle: "Upper telemetry cluster + bottom button deck",
  },
  {
    id: "hybrid_tiles",
    title: "Hybrid Tiles",
    subtitle: "Dynamic focal hero + widget-as-button pillar",
  },
  {
    id: "classic",
    title: "Classic HUD",
    subtitle: "Standard 3-column telemetry cards",
  },
];

export interface SettingsStorage {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
}

const resolvedAsyncStorage: SettingsStorage =
  "getItem" in AsyncStorage
    ? AsyncStorage
    : (AsyncStorage as unknown as { default: SettingsStorage }).default;

let activeStorage: SettingsStorage = resolvedAsyncStorage;

export function configureSettingsStorage(
  storage: SettingsStorage = resolvedAsyncStorage
): void {
  activeStorage = storage;
}

export function normalizeBackendHost(raw: string | null | undefined): string {
  if (!raw) return DEFAULT_BACKEND_HOST;
  const cleaned = raw
    .trim()
    .replace(/^(?:https?|wss?):\/\//i, "")
    .replace(/\/+$/, "");
  return cleaned || DEFAULT_BACKEND_HOST;
}

export interface SettingsStore {
  backendHost: string;
  showActualTyreCompound: boolean;
  enableHapticAlerts: boolean;
  aiTriggers: AiTriggerSettings;
  hudLayout: HudLayoutType;
  isHydrated: boolean;
  isSettingsOpen: boolean;
  hasAutoPromptedConnection: boolean;
  connectionEpoch: number;
  loadSettings: () => Promise<string>;
  setBackendHost: (host: string) => Promise<string>;
  setShowActualTyreCompound: (show: boolean) => Promise<boolean>;
  setEnableHapticAlerts: (enabled: boolean) => Promise<boolean>;
  setAiTrigger: (key: string, enabled: boolean) => Promise<AiTriggerSettings>;
  setHudLayout: (layout: HudLayoutType) => Promise<HudLayoutType>;
  openSettings: () => void;
  closeSettings: () => void;
  notifyConnectionFailed: () => void;
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  backendHost: DEFAULT_BACKEND_HOST,
  showActualTyreCompound: false,
  enableHapticAlerts: true,
  aiTriggers: DEFAULT_AI_TRIGGERS,
  hudLayout: DEFAULT_HUD_LAYOUT,
  isHydrated: false,
  isSettingsOpen: false,
  hasAutoPromptedConnection: false,
  connectionEpoch: 0,

  loadSettings: async () => {
    try {
      const savedHost = await activeStorage.getItem(BACKEND_HOST_STORAGE_KEY);
      const normalizedHost = normalizeBackendHost(savedHost);
      const savedActual = await activeStorage.getItem(
        SHOW_ACTUAL_TYRE_COMPOUND_STORAGE_KEY
      );
      const showActualTyreCompound = savedActual === "true";
      const savedHaptics = await activeStorage.getItem(
        ENABLE_HAPTIC_ALERTS_STORAGE_KEY
      );
      const enableHapticAlerts =
        savedHaptics === null ? true : savedHaptics === "true";
      const savedTriggers = await activeStorage.getItem(
        AI_TRIGGERS_STORAGE_KEY
      );
      let aiTriggers = DEFAULT_AI_TRIGGERS;
      try {
        aiTriggers = normalizeAiTriggers(
          savedTriggers ? JSON.parse(savedTriggers) : null
        );
      } catch {
        aiTriggers = DEFAULT_AI_TRIGGERS;
      }
      const savedLayout = await activeStorage.getItem(HUD_LAYOUT_STORAGE_KEY);
      const hudLayout: HudLayoutType =
        savedLayout === "thumb_wings" ||
        savedLayout === "command_deck" ||
        savedLayout === "hybrid_tiles" ||
        savedLayout === "classic"
          ? savedLayout
          : DEFAULT_HUD_LAYOUT;

      set({
        backendHost: normalizedHost,
        showActualTyreCompound,
        enableHapticAlerts,
        aiTriggers,
        hudLayout,
        isHydrated: true,
      });
      void syncTriggerSettings(normalizedHost, aiTriggers);
      return normalizedHost;
    } catch {
      set({
        backendHost: DEFAULT_BACKEND_HOST,
        showActualTyreCompound: false,
        enableHapticAlerts: true,
        hudLayout: DEFAULT_HUD_LAYOUT,
        isHydrated: true,
      });
      return DEFAULT_BACKEND_HOST;
    }
  },

  setBackendHost: async (rawHost: string) => {
    const normalized = normalizeBackendHost(rawHost);
    set((s) => ({
      backendHost: normalized,
      connectionEpoch: s.connectionEpoch + 1,
    }));
    try {
      await activeStorage.setItem(BACKEND_HOST_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage write errors while keeping in-memory host updated
    }
    return normalized;
  },

  setShowActualTyreCompound: async (show: boolean) => {
    set({ showActualTyreCompound: show });
    try {
      await activeStorage.setItem(
        SHOW_ACTUAL_TYRE_COMPOUND_STORAGE_KEY,
        String(show)
      );
    } catch {
      // Ignore storage write errors while keeping in-memory state updated
    }
    return show;
  },

  setEnableHapticAlerts: async (enabled: boolean) => {
    set({ enableHapticAlerts: enabled });
    try {
      await activeStorage.setItem(
        ENABLE_HAPTIC_ALERTS_STORAGE_KEY,
        String(enabled)
      );
    } catch {
      // Ignore storage write errors while keeping in-memory state updated
    }
    return enabled;
  },

  setAiTrigger: async (key: string, enabled: boolean) => {
    const aiTriggers = normalizeAiTriggers({
      ...get().aiTriggers,
      [key]: enabled,
    });
    set({ aiTriggers });
    try {
      await activeStorage.setItem(
        AI_TRIGGERS_STORAGE_KEY,
        JSON.stringify(aiTriggers)
      );
    } catch {
      // Ignore storage write errors while keeping in-memory state updated
    }
    void syncTriggerSettings(get().backendHost, aiTriggers);
    return aiTriggers;
  },

  setHudLayout: async (layout: HudLayoutType) => {
    set({ hudLayout: layout });
    try {
      await activeStorage.setItem(HUD_LAYOUT_STORAGE_KEY, layout);
    } catch {
      // Ignore storage write errors while keeping in-memory state updated
    }
    return layout;
  },

  openSettings: () => set({ isSettingsOpen: true }),

  closeSettings: () => set({ isSettingsOpen: false }),

  notifyConnectionFailed: () => {
    if (!get().hasAutoPromptedConnection) {
      set({ isSettingsOpen: true, hasAutoPromptedConnection: true });
    }
  },
}));
