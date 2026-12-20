import { useEffect, useRef } from "react";
import { getWsUrl } from "../config";
import { useRaceStore } from "../store/useRaceStore";
import { useSettingsStore } from "../store/useSettingsStore";
import { useStrategyStore } from "../store/useStrategyStore";
import { AiAdviceSchema } from "../models/strategy";

export function useTelemetry() {
  const updateTelemetry = useRaceStore((state) => state.updateTelemetry);
  const setConnectionStatus = useRaceStore(
    (state) => state.setConnectionStatus
  );
  const backendHost = useSettingsStore((state) => state.backendHost);
  const connectionEpoch = useSettingsStore((state) => state.connectionEpoch);
  const isHydrated = useSettingsStore((state) => state.isHydrated);
  const loadSettings = useSettingsStore((state) => state.loadSettings);
  const notifyConnectionFailed = useSettingsStore(
    (state) => state.notifyConnectionFailed
  );
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!isHydrated) {
      void loadSettings();
    }
  }, [isHydrated, loadSettings]);

  useEffect(() => {
    if (!isHydrated) return;

    let stopped = false;
    let connectedOnce = false;
    let reconnectAttempt = 0;
    let reconnectTimeout: ReturnType<typeof setTimeout>;
    const wsUrl = getWsUrl(backendHost);

    const connect = () => {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        connectedOnce = true;
        reconnectAttempt = 0;
        setConnectionStatus(true);
      };

      ws.onmessage = (event) => {
        try {
          const message: unknown = JSON.parse(event.data);
          if (
            typeof message === "object" &&
            message !== null &&
            (message as { type?: unknown }).type === "telemetryUpdate" &&
            typeof (message as { payload?: unknown }).payload === "object" &&
            (message as { payload?: unknown }).payload !== null
          ) {
            updateTelemetry(
              (message as { payload: Record<string, unknown> }).payload
            );
          } else if (
            typeof message === "object" &&
            message !== null &&
            (message as { type?: unknown }).type === "aiAdvice"
          ) {
            // Backend AI trigger advice: validate, never trust the wire.
            const parsed = AiAdviceSchema.safeParse(
              (message as { payload?: unknown }).payload
            );
            if (parsed.success) {
              useStrategyStore.getState().applyAdvice(parsed.data, "trigger");
            }
          }
        } catch (error) {
          console.error("Failed to parse telemetry", error);
        }
      };

      ws.onclose = () => {
        setConnectionStatus(false);
        if (!stopped) {
          if (!connectedOnce) {
            notifyConnectionFailed();
          }
          // Exponential backoff (3s → 30s cap) so a dead backend is not
          // hammered; reset on a successful connection.
          const delay = Math.min(30000, 3000 * 2 ** reconnectAttempt);
          reconnectAttempt += 1;
          reconnectTimeout = setTimeout(connect, delay);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      stopped = true;
      clearTimeout(reconnectTimeout);
      wsRef.current?.close();
    };
  }, [
    backendHost,
    connectionEpoch,
    isHydrated,
    notifyConnectionFailed,
    setConnectionStatus,
    updateTelemetry,
  ]);
}
