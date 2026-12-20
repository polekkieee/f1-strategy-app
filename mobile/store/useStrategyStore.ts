import { create } from "zustand";
import type { AiAdvice, QualiAdvice, StrategyPlan } from "../models/strategy";
import { requestStrategy } from "../services/strategyApi";

interface StrategyStore {
  plan: StrategyPlan | null;
  qualiAdvice: QualiAdvice | null;
  /** why this advice arrived: trigger reason, or null for manual */
  adviceReason: string | null;
  adviceSessionUID: string;
  adviceFamily: string;
  adviceGeneratedAt: number;
  status: "idle" | "loading" | "error";
  error: string | null;
  cooldownUntil: number;
  generate: () => Promise<void>;
  applyAdvice: (advice: AiAdvice, source: "manual" | "trigger") => void;
  clearForSession: (sessionUID: string, family: string) => void;
}

const COOLDOWN_MS = 15000; // mirrors the backend; a 429 response overrides it

export const useStrategyStore = create<StrategyStore>((set, get) => ({
  plan: null,
  qualiAdvice: null,
  adviceReason: null,
  adviceSessionUID: "",
  adviceFamily: "",
  adviceGeneratedAt: 0,
  status: "idle",
  error: null,
  cooldownUntil: 0,

  applyAdvice: (advice, source) => {
    const current = get();
    // Manual GENERATE wins: trigger advice never overwrites a manual
    // plan that is newer, and stale advice never overwrites fresh.
    if (
      source === "trigger" &&
      advice.generatedAt < current.adviceGeneratedAt
    ) {
      return;
    }
    set({
      plan: advice.kind === "race" ? (advice.strategy ?? null) : null,
      qualiAdvice:
        advice.kind === "quali" ? (advice.qualiAdvice ?? null) : null,
      adviceReason: source === "trigger" ? (advice.reason ?? null) : null,
      adviceSessionUID: advice.sessionUID,
      adviceFamily: advice.family,
      adviceGeneratedAt: advice.generatedAt,
      error: null,
    });
  },

  // A plan from a previous session/family is meaningless in the new one.
  clearForSession: (sessionUID, family) => {
    const current = get();
    if (
      current.adviceSessionUID &&
      (current.adviceSessionUID !== sessionUID ||
        current.adviceFamily !== family)
    ) {
      set({
        plan: null,
        qualiAdvice: null,
        adviceReason: null,
        adviceSessionUID: "",
        adviceFamily: "",
        adviceGeneratedAt: 0,
        error: null,
      });
    }
  },

  generate: async () => {
    const { status, cooldownUntil } = get();
    if (status === "loading" || Date.now() < cooldownUntil) return;
    set({ status: "loading", error: null });

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const r = await requestStrategy(ctrl.signal);
      if (r.kind === "ok") {
        get().applyAdvice(r.advice, "manual");
        set({ status: "idle", cooldownUntil: Date.now() + COOLDOWN_MS });
      } else
        set({ status: "idle", cooldownUntil: Date.now() + r.retryAfterMs });
    } catch (e) {
      const msg =
        e instanceof Error
          ? e.name === "AbortError"
            ? "Timed out"
            : e.message
          : "Request failed";
      set({ status: "error", error: msg });
    } finally {
      clearTimeout(timer);
    }
  },
}));
