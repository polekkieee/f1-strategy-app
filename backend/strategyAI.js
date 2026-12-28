// strategyAI.js
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import dotenv from "dotenv";
import {
  deriveQualiContext,
  deriveRaceContext,
  STRATEGY_GUARDRAIL_CONFIG,
  validateQualiAdvice,
  validateRacePlan,
} from "./strategyGuardrails.js";
import {
  computeRejoinProjection,
  formatRejoinSummary,
} from "./rejoinTraffic.js";
import {
  deriveDamageAdvice,
  formatDamagePenaltyContext,
} from "./damagePenalty.js";

export { STRATEGY_GUARDRAIL_CONFIG };

dotenv.config();

// AI providers. Groq is preferred when configured: its free plan needs no
// credit card (key from https://console.groq.com/keys) and is fast enough
// for a mid-race strategy call. OpenAI remains as a fallback.
// Precedence: AI_PROVIDER=groq|openai forces a provider; otherwise
// GROQ_API_KEY wins over OPENAI_API_KEY. No key at all = AI feature off,
// the rest of the backend (telemetry/WS/health) keeps working.
export const GROQ_BASE_URL = "https://api.groq.com/openai/v1";
// Production model on Groq's free plan with strict structured outputs
// (constrained decoding), per https://console.groq.com/docs/structured-outputs
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
const GROQ_STRICT_MODELS = new Set([
  "openai/gpt-oss-20b",
  "openai/gpt-oss-120b",
]);
// Models with best-effort (strict: false) structured outputs on Groq.
const GROQ_STRUCTURED_MODELS = new Set([
  ...GROQ_STRICT_MODELS,
  "openai/gpt-oss-safeguard-20b",
  "qwen/qwen3.8-27b",
  "meta-models/muse-spark-open",
]);

export function resolveAiProvider(env = process.env) {
  const forced = env.AI_PROVIDER?.trim().toLowerCase();
  if (forced === "groq") return env.GROQ_API_KEY ? "groq" : null;
  if (forced === "openai") return env.OPENAI_API_KEY ? "openai" : null;
  if (env.GROQ_API_KEY) return "groq";
  if (env.OPENAI_API_KEY) return "openai";
  return null;
}

export function isAiConfigured(env = process.env) {
  return resolveAiProvider(env) !== null;
}

// Error shape the HTTP layer can map without leaking provider internals,
// prompts or keys to the mobile client.
export class AiProviderError extends Error {
  constructor(message, { status = 500, retryAfterMs } = {}) {
    super(message);
    this.name = "AiProviderError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export function mapProviderError(error, provider) {
  if (error instanceof AiProviderError) return error;
  const status = error?.status ?? error?.response?.status;
  if (status === 429) {
    const retryAfter = Number(
      error?.headers?.["retry-after"] ??
        error?.response?.headers?.["retry-after"]
    );
    return new AiProviderError(
      provider === "groq"
        ? "Groq rate limit reached (free plan). Try again shortly."
        : "Strategy AI rate limit reached. Try again shortly.",
      {
        status: 429,
        retryAfterMs:
          Number.isFinite(retryAfter) && retryAfter > 0
            ? retryAfter * 1000
            : 15000,
      }
    );
  }
  if (status === 401 || status === 403) {
    return new AiProviderError(
      provider === "groq"
        ? "Groq rejected the API key. Check GROQ_API_KEY in backend/.env."
        : "Strategy AI rejected the API key. Check OPENAI_API_KEY in backend/.env.",
      { status: 503 }
    );
  }
  return new AiProviderError("Failed to generate strategy", { status: 500 });
}

// Lazy clients: a missing key must not crash the whole backend.
const clients = { groq: null, openai: null };
function getClient(provider, env = process.env) {
  if (!clients[provider]) {
    clients[provider] = new OpenAI({
      apiKey: provider === "groq" ? env.GROQ_API_KEY : env.OPENAI_API_KEY,
      ...(provider === "groq" ? { baseURL: GROQ_BASE_URL } : {}),
      timeout: 20_000, // match the mobile client's 20s abort
      maxRetries: 1,
    });
  }
  return clients[provider];
}

const ERS_MAX_JOULES = 4_000_000;

const SuggestRaceStrategyOutput = z.object({
  lapToBox: z.number().int(), // 0 = no further stop needed
  newTires: z.enum(["Soft", "Medium", "Hard", "Inter", "Wet"]),
  explanation: z.string(),
  confidence: z.enum(["low", "medium", "high"]),
});

const SYSTEM_PROMPT = `You are a world-class Formula 1 race strategist advising a driver in a racing game.
Rules:
- lapToBox is an absolute lap number between the current lap and the final lap. Use 0 if no further stop is needed.
- newTires must be a compound that appears under "Available tyre sets" (if the list is unknown, any compound).
- Fuel margin is a surplus (+) or deficit (-) in laps versus race distance, NOT fuel remaining.
- A short race (sprint) has NO mandatory stop: advise a stop only for damage or a real rain crossover, never for tyre life alone.
- Rain percentages are probabilities, not certainties. Only treat rain as coming when the context says a crossover is likely, and never stop for rain that arrives after the estimated finish.
- A slick compound (Soft/Medium/Hard) is never the answer to rain; rain means Inter/Wet or staying out.
- Before lights out (race phase grid/formation/lights) there is no lap to box on: give a plan for after the start (lapToBox at least 2), never an immediate stop.
- Do not stop immediately on fresh tyres without another reason; a planned future stop is fine.
- Weigh the assumed pit loss against the laps remaining: a stop that cannot be earned back is wrong.
- Weigh damage and penalty numbers when given: if damage costs more to the finish than the assumed pit loss, stopping to repair is right even on fresh tyres; if a penalty can be served at a coming stop, do not rush a stop just for the penalty. Name the number in the explanation when it drives the call (e.g. "damage 0.4s/lap").
- Weigh rejoin traffic: boxing into a train can cost more than waiting 1-3 laps for clean air, and boxing into clean air or an undercut window is a reason to stop early. Name it in the explanation when it drives the call (e.g. "clean air now", "avoid train, wait").
- A stop that repairs front-wing damage takes longer than a tyre-only stop (the context gives the effective pit loss). Never call a repair stop an undercut; the reason is the damage.
- explanation: at most 8 words (e.g. "undercut ahead", "rain in 5 min").
- confidence: low when data is sparse (few laps completed), high when the data clearly supports the call.`;

// --- Qualifying run-plan -------------------------------------------------
export const SuggestQualiAdviceOutput = z.object({
  // Garage actions (OUT_NOW/WAIT/FINAL_RUN/STAY_IN) only fit in the
  // garage; on track the call is about the current run (PUSH/PREP/
  // COOL_TYRES/ABORT_RUN/BOX_THIS_LAP). Guardrails enforce the fit.
  action: z.enum([
    "OUT_NOW",
    "WAIT",
    "FINAL_RUN",
    "STAY_IN",
    "PUSH",
    "PREP",
    "COOL_TYRES",
    "ABORT_RUN",
    "BOX_THIS_LAP",
  ]),
  inMinutes: z.number().int().min(0).max(60), // 0 = now / not applicable
  compound: z.enum(["Soft", "Medium", "Hard", "Inter", "Wet", "Current"]),
  explanation: z.string(),
  confidence: z.enum(["low", "medium", "high"]),
});

const QUALI_SYSTEM_PROMPT = `You are a world-class Formula 1 race engineer calling qualifying run timing for a driver in a racing game.
Rules:
- The context states where the driver is and which actions are allowed there. Choose ONLY an allowed action: garage actions (OUT_NOW = leave now; WAIT = go in inMinutes; FINAL_RUN = last run that fits; STAY_IN = no more runs) are nonsense on track, and track actions (PUSH = flying lap, go; PREP = out lap, prepare tyres/gap; COOL_TYRES = cool down between runs; ABORT_RUN = abandon this lap; BOX_THIS_LAP = come in) are nonsense in the garage.
- Never advise PUSH on a lap that is already invalid; abort or cool instead.
- Base the call on session time left, the elimination cut margin, traffic (cars on flying laps), tyre sets left and rain timing. Never invent a cut time when it is unknown.
- A flying lap needs an out lap plus the timed lap; if time left cannot fit that, say STAY_IN or FINAL_RUN honestly.
- explanation: at most 8 words (e.g. "track clear, rain in 6").
- confidence: low when data is sparse, high when the call is clear.`;

const QUALI_JSON_SCHEMA = {
  type: "object",
  properties: {
    action: {
      type: "string",
      enum: [
        "OUT_NOW",
        "WAIT",
        "FINAL_RUN",
        "STAY_IN",
        "PUSH",
        "PREP",
        "COOL_TYRES",
        "ABORT_RUN",
        "BOX_THIS_LAP",
      ],
    },
    inMinutes: { type: "integer" },
    compound: {
      type: "string",
      enum: ["Soft", "Medium", "Hard", "Inter", "Wet", "Current"],
    },
    explanation: { type: "string" },
    confidence: { type: "string", enum: ["low", "medium", "high"] },
  },
  required: ["action", "inMinutes", "compound", "explanation", "confidence"],
  additionalProperties: false,
};

function buildQualiPrompt(s) {
  const context = deriveQualiContext(s);
  const cut = context.cut;
  const setsByCompound = {};
  for (const t of s.availableTires ?? []) {
    const name = t.visualCompound || t.actualCompound || "?";
    setsByCompound[name] = (setsByCompound[name] ?? 0) + 1;
  }
  const setsText = Object.entries(setsByCompound)
    .map(([name, count]) => `${count}x ${name}`)
    .join(", ");
  return `
Session: ${s.sessionType} at ${s.trackName}
Time left: ${s.sessionTimeLeft > 0 ? `${Math.floor(s.sessionTimeLeft / 60)}m ${s.sessionTimeLeft % 60}s` : "unknown"}
Position: P${s.playerPosition || "?"}
Your best lap: ${s.bestLapTime > 0 ? `${fmt(s.bestLapTime, 3)}s` : "no time set yet"}
Elimination cut: ${
    cut
      ? `P${cut.cutPosition} at ${fmt(cut.cutTime, 3)}s, you are ${
          cut.marginSeconds === null
            ? "without a time"
            : `${fmt(Math.abs(cut.marginSeconds), 3)}s ${cut.insideCut ? "inside" : "outside"}`
        }`
      : "none or not enough times set yet"
  }
Driver location: ${context.location}; lap type: ${context.lapType}${
    context.inPitLane && context.location === "track" ? " (in pit lane)" : ""
  }; current lap: ${
    context.currentLapValid === null
      ? "validity unknown"
      : context.currentLapValid
        ? "valid"
        : "INVALID"
  }${context.sector ? `; sector ${context.sector}` : ""}
Allowed actions here: ${context.allowedActions.join(", ")}
Cars on flying laps: ${context.carsOnFlyingLap ?? "unknown"}
Current tyres: ${formatCompound(s.visualTyreCompound, s.actualTyreCompound)}, ${s.tireAgeLaps} laps old
Tyre sets left: ${setsText || "unknown"}
Weather now: ${s.weather} (forecast accuracy: ${s.forecastAccuracy || "unknown"})
Forecast: ${formatForecast(s.weatherForecast)}
`.trim();
}

export function parseQualiContent(content) {
  if (!content) throw new Error("AI returned no advice");
  return SuggestQualiAdviceOutput.parse(JSON.parse(content));
}

const fmt = (n, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : "n/a");

const formatForecast = (samples = []) =>
  samples.length
    ? samples
        .slice(0, 6)
        .map(
          (s) =>
            `+${s.TimeOffsetMinutes}min ${s.Weather} (${s.RainPercentage}% rain)`
        )
        .join("; ")
    : "none available";

const formatCompound = (visual, actual) =>
  visual && actual && visual !== actual
    ? `${visual} (${actual})`
    : visual || actual || "?";

// NOTE: only wear and usableLife are used. I haven't verified what `laps` (m_lifeSpan) means yet.
const formatTyreSets = (sets = []) =>
  sets.length
    ? sets
        .map(
          (t) =>
            `${formatCompound(t.visualCompound, t.actualCompound)}${t.fitted ? " (fitted)" : ""} (${t.wear}% worn, usable life ${t.usableLife} laps)`
        )
        .join("; ")
    : "unknown";

const formatRival = (gap, visualCompound, actualCompound, age, lastLap) =>
  gap > 0
    ? `${fmt(gap)}s away, ${formatCompound(visualCompound, actualCompound)} tyres ${age} laps old, last lap ${fmt(lastLap, 3)}s`
    : "none";

const formatAlignedForecast = (context) =>
  context.forecast.length
    ? context.forecast
        .slice(0, 6)
        .map(
          (f) =>
            `+${f.offsetMinutes}min ${f.weather} (${f.rainPercentage ?? "?"}% rain chance${
              f.beforeFinish === null
                ? ""
                : f.beforeFinish
                  ? ", before finish"
                  : ", AFTER estimated finish"
            })`
        )
        .join("; ")
    : "none available";

function buildPrompt(s) {
  const context = deriveRaceContext(s);
  const lapsRemaining = context.lapsRemaining;
  const recent = (s.lapTimeHistory ?? [])
    .filter((t) => t > 0)
    .slice(-8)
    .map((t) => fmt(t, 3));
  const margin = s.fuelRemainingLaps;

  return `
Session: ${s.sessionType} at ${s.trackName} (family: ${context.family})
Race format: ${
    context.isShortRace
      ? "short race / sprint (heuristic from total laps; no mandatory stop)"
      : "standard race"
  }
Lap ${s.currentLap} of ${s.totalLaps || "?"}${lapsRemaining !== null ? ` (${lapsRemaining} remaining)` : ""}${
    context.estimatedMinutesRemaining !== null
      ? `, estimated ${fmt(context.estimatedMinutesRemaining, 1)} minutes to the finish`
      : ""
  }
Assumed pit loss: ~${context.effectivePitLossSeconds}s (assumption, not measured)${
    context.repairStop.needed
      ? `, including ~${context.repairStop.extraSeconds}s front-wing repair`
      : ""
  }
Race phase: ${s.racePhase ?? "unknown"}${
    s.gridPosition > 0 ? `, grid slot P${s.gridPosition}` : ""
  }
Position: P${s.playerPosition}
Pit status: ${s.pitStatus || "none"}, stops made: ${s.numPitStopsTaken}${context.mandatoryStopPending ? " — MANDATORY STOP still owed (compound change required); lapToBox 0 is not allowed" : ""}
Game's own suggested pit lap (a hint only): ${s.pitStopWindowIdealLap > 0 ? s.pitStopWindowIdealLap : "none"}

Car ahead: ${formatRival(s.gapAhead, s.carAheadVisualTyreCompound, s.carAheadActualTyreCompound, s.carAheadTireAgeLaps, s.carAheadLastLapTime)}
Car behind: ${formatRival(s.gapBehind, s.carBehindVisualTyreCompound, s.carBehindActualTyreCompound, s.carBehindTireAgeLaps, s.carBehindLastLapTime)}

Rejoin traffic if you stop (deterministic projection, not a guess):
${formatRejoinSummary(s.rejoinProjection ?? computeRejoinProjection(s)) ?? "unknown (not enough field data yet)"}

Last lap: ${fmt(s.lastLapTime, 3)}s | Best lap: ${fmt(s.bestLapTime, 3)}s
Recent laps (oldest to newest): ${recent.length ? recent.join(", ") : "none yet"}

Current tyres: ${formatCompound(s.visualTyreCompound, s.actualTyreCompound)}, ${s.tireAgeLaps} laps old${context.tyresFresh ? " (fresh)" : ""}
Tyre wear (% worn): FL ${s.tireWearLF}, FR ${s.tireWearRF}, RL ${s.tireWearLR}, RR ${s.tireWearRR}${
    context.paceDropSecondsPerLap !== null
      ? `; pace drop vs best lap: ${fmt(context.paceDropSecondsPerLap, 2)}s/lap`
      : ""
  }
Available tyre sets: ${formatTyreSets(s.availableTires)}
Fuel margin: ${margin >= 0 ? "+" : ""}${fmt(margin)} laps (positive = surplus, negative = will run short)
ERS: ${fmt(Math.min(100, (s.ersStorage / ERS_MAX_JOULES) * 100), 0)}% charged
Damage: ${s.carDamage?.length ? s.carDamage.join(", ") : "none"}
${formatDamagePenaltyContext(s) ?? "Damage/penalty cost: none"}.

Weather now: ${s.weather} (forecast accuracy: ${s.forecastAccuracy || "unknown"})
Forecast aligned to remaining race time: ${formatAlignedForecast(context)}
Rain crossover likely before finish: ${context.rainCrossoverLikely ? "yes" : "no"}${
    context.maxRainChanceBeforeFinish !== null
      ? ` (max ${context.maxRainChanceBeforeFinish}% chance before finish)`
      : ""
  }
Safety car: ${s.safetyCarStatus || "unknown"}
Penalties: ${s.totalPenaltySeconds}s added; ${s.playerPenalties?.length ? s.playerPenalties.join(", ") : "none pending"}
`.trim();
}

// Post-validation: a plan that breaks a hard guardrail (see
// strategyGuardrails.js) is replaced by a deterministic stay-out fallback
// and never shown. Violations are logged by code only, no prompt/state.
function sanitize(plan, s) {
  if (!plan) throw new Error("AI returned no plan");
  const { plan: validated, violations } = validateRacePlan(plan, s);
  // Deterministic damage call: when carrying the damage to the flag
  // costs clearly more than stopping, a "no stop" plan is wrong even
  // if it breaks no hard guardrail. Numbers, not vibes.
  const damage = deriveDamageAdvice(s);
  const preStart = ["grid", "formation", "lights"].includes(s.racePhase);
  if (
    !preStart &&
    damage?.recommendation === "box-now" &&
    damage.lossSecondsPerLap !== null &&
    (validated.lapToBox === 0 || validated.lapToBox > (s.currentLap || 1) + 1)
  ) {
    console.warn("Strategy AI plan overridden by damage cost maths");
    return {
      ...validated,
      lapToBox: Math.max(1, s.currentLap || 1),
      explanation: `damage ${damage.lossSecondsPerLap.toFixed(2)}s/lap, box now`,
    };
  }
  if (violations.length > 0) {
    console.warn(
      `Strategy AI plan rejected by guardrails: ${violations.join(", ")}`
    );
  }
  return validated;
}

const STRATEGY_JSON_SCHEMA = {
  type: "object",
  properties: {
    lapToBox: { type: "integer" },
    newTires: {
      type: "string",
      enum: ["Soft", "Medium", "Hard", "Inter", "Wet"],
    },
    explanation: { type: "string" },
    confidence: { type: "string", enum: ["low", "medium", "high"] },
  },
  required: ["lapToBox", "newTires", "explanation", "confidence"],
  additionalProperties: false,
};

export function buildGroqRequest(
  state,
  model = DEFAULT_GROQ_MODEL,
  kind = "race"
) {
  const structured = GROQ_STRUCTURED_MODELS.has(model);
  const systemPrompt = kind === "quali" ? QUALI_SYSTEM_PROMPT : SYSTEM_PROMPT;
  const schema = kind === "quali" ? QUALI_JSON_SCHEMA : STRATEGY_JSON_SCHEMA;
  return {
    model,
    messages: [
      {
        role: "system",
        content: structured
          ? systemPrompt
          : `${systemPrompt}\nRespond with a single JSON object matching this schema: ${JSON.stringify(schema)}`,
      },
      {
        role: "user",
        content:
          kind === "quali" ? buildQualiPrompt(state) : buildPrompt(state),
      },
    ],
    response_format: structured
      ? {
          type: "json_schema",
          json_schema: {
            name: kind === "quali" ? "quali_advice" : "strategy",
            strict: GROQ_STRICT_MODELS.has(model),
            schema,
          },
        }
      : { type: "json_object" },
    // gpt-oss reasoning models: keep thinking short for a mid-race call.
    ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
    max_completion_tokens: 1024,
    temperature: 0.2,
  };
}

export function parseStrategyContent(content) {
  if (!content) throw new Error("AI returned no plan");
  return SuggestRaceStrategyOutput.parse(JSON.parse(content));
}

async function suggestWithGroq(state, client, model, kind = "race") {
  const request = buildGroqRequest(state, model, kind);
  const parse = kind === "quali" ? parseQualiContent : parseStrategyContent;
  let lastError;
  // One repair retry max: strict models should never need it, best-effort
  // or json_object models occasionally return schema-invalid JSON.
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await client.chat.completions.create(
      attempt === 0
        ? request
        : {
            ...request,
            messages: [
              ...request.messages,
              {
                role: "user",
                content:
                  "Your previous reply was not valid JSON matching the schema. Reply with only the JSON object.",
              },
            ],
          }
    );
    try {
      return parse(response.choices?.[0]?.message?.content);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error("AI returned no plan");
}

export async function suggestAiRaceStrategy(state, deps = {}) {
  const env = deps.env ?? process.env;
  const provider = deps.provider ?? resolveAiProvider(env);
  if (!provider) {
    throw new AiProviderError(
      "Strategy AI is not configured (set GROQ_API_KEY or OPENAI_API_KEY).",
      { status: 503 }
    );
  }
  const client = deps.client ?? getClient(provider, env);
  try {
    const plan =
      provider === "groq"
        ? await suggestWithGroq(
            state,
            client,
            deps.model ?? env.GROQ_MODEL ?? DEFAULT_GROQ_MODEL
          )
        : SuggestRaceStrategyOutput.parse(
            (
              await client.responses.parse({
                model: deps.model ?? env.OPENAI_MODEL ?? "gpt-4o-mini",
                input: [
                  { role: "system", content: SYSTEM_PROMPT },
                  { role: "user", content: buildPrompt(state) },
                ],
                text: {
                  format: zodTextFormat(SuggestRaceStrategyOutput, "strategy"),
                },
              })
            ).output_parsed
          );
    return sanitize(plan, state);
  } catch (error) {
    throw mapProviderError(error, provider);
  }
}

/**
 * Session-aware advice entry point. Race keeps the existing pit-plan
 * schema; qualifying gets the run-plan schema; practice / time-trial /
 * unknown have no AI mode (Sam's call) and fail honestly with 409.
 */
export async function suggestAiAdvice(state, deps = {}) {
  const aiMode = state?.sessionProfile?.aiMode ?? "race";
  if (aiMode === "race") {
    return { kind: "race", plan: await suggestAiRaceStrategy(state, deps) };
  }
  if (aiMode !== "quali") {
    throw new AiProviderError(
      "AI advice is not available in this session type.",
      { status: 409 }
    );
  }
  const env = deps.env ?? process.env;
  const provider = deps.provider ?? resolveAiProvider(env);
  if (!provider) {
    throw new AiProviderError(
      "Strategy AI is not configured (set GROQ_API_KEY or OPENAI_API_KEY).",
      { status: 503 }
    );
  }
  const client = deps.client ?? getClient(provider, env);
  try {
    const advice =
      provider === "groq"
        ? await suggestWithGroq(
            state,
            client,
            deps.model ?? env.GROQ_MODEL ?? DEFAULT_GROQ_MODEL,
            "quali"
          )
        : SuggestQualiAdviceOutput.parse(
            (
              await client.responses.parse({
                model: deps.model ?? env.OPENAI_MODEL ?? "gpt-4o-mini",
                input: [
                  { role: "system", content: QUALI_SYSTEM_PROMPT },
                  { role: "user", content: buildQualiPrompt(state) },
                ],
                text: {
                  format: zodTextFormat(
                    SuggestQualiAdviceOutput,
                    "quali_advice"
                  ),
                },
              })
            ).output_parsed
          );
    const { advice: validated, violations } = validateQualiAdvice(
      advice,
      state
    );
    if (violations.length > 0) {
      console.warn(
        `Quali AI advice rejected by guardrails: ${violations.join(", ")}`
      );
    }
    return { kind: "quali", advice: validated };
  } catch (error) {
    throw mapProviderError(error, provider);
  }
}
