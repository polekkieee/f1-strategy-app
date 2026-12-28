import { create } from "zustand";

/**
 * User decision on the proposed quali session plan (design
 * 2026-12-28): engineer proposes, user approves or ignores.
 * Ignoring is free driving — no blockade, no nagging; the plan
 * line simply goes quiet for that session. A new session (new
 * sessionUID) resets the decision so the next quali proposes again.
 */
export type QualiPlanDecision = "proposed" | "approved" | "ignored";

export interface QualiPlanStore {
  sessionKey: string;
  decision: QualiPlanDecision;
  /** Signature of the plan as approved; material change = updated. */
  approvedSignature: string | null;
  approve: (sessionKey: string, signature: string) => void;
  ignore: (sessionKey: string) => void;
}

export const useQualiPlanStore = create<QualiPlanStore>((set) => ({
  sessionKey: "",
  decision: "proposed",
  approvedSignature: null,
  approve: (sessionKey, signature) =>
    set({ sessionKey, decision: "approved", approvedSignature: signature }),
  ignore: (sessionKey) =>
    set({ sessionKey, decision: "ignored", approvedSignature: null }),
}));

/** Decision for the current session; a different session re-proposes. */
export function decisionForSession(
  store: Pick<QualiPlanStore, "sessionKey" | "decision">,
  sessionKey: string
): QualiPlanDecision {
  return store.sessionKey === sessionKey ? store.decision : "proposed";
}
