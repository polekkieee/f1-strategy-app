import { getHttpUrl } from "../config";
import { type AiAdvice, AiAdviceSchema } from "../models/strategy";

export type StrategyResult =
  { kind: "ok"; advice: AiAdvice } | { kind: "cooldown"; retryAfterMs: number };

export async function requestStrategy(
  signal?: AbortSignal,
  fetchFn: typeof fetch = fetch
): Promise<StrategyResult> {
  const res = await fetchFn(`${getHttpUrl()}/api/generate-strategy`, {
    method: "POST",
    signal,
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 429) {
    return { kind: "cooldown", retryAfterMs: body.retryAfterMs ?? 15000 };
  }
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return { kind: "ok", advice: AiAdviceSchema.parse(body) }; // validate, never trust
}

/** One-tap post-race feedback; stored locally by the backend only. */
export async function sendAdviceFeedback(
  verdict: "good" | "bad",
  sessionUID: string,
  fetchFn: typeof fetch = fetch
): Promise<void> {
  const res = await fetchFn(`${getHttpUrl()}/api/advice-feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ verdict, sessionUID }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/** Record approve/ignore in backend session state (engineer memory). */
export async function sendQualiPlanDecision(
  decision: "approved" | "ignored",
  fetchFn: typeof fetch = fetch
): Promise<void> {
  const res = await fetchFn(`${getHttpUrl()}/api/quali-plan-decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decision }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}
