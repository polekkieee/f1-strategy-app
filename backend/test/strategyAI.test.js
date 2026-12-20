import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AiProviderError,
  buildGroqRequest,
  DEFAULT_GROQ_MODEL,
  isAiConfigured,
  mapProviderError,
  parseStrategyContent,
  resolveAiProvider,
  suggestAiRaceStrategy,
} from "../strategyAI.js";

const state = {
  sessionType: "Race",
  trackName: "Silverstone",
  currentLap: 10,
  totalLaps: 30,
  playerPosition: 5,
  pitStatus: "none",
  numPitStopsTaken: 0,
  pitStopWindowIdealLap: 18,
  gapAhead: 2.4,
  gapBehind: 1.1,
  lastLapTime: 91.2,
  bestLapTime: 90.8,
  lapTimeHistory: [91.5, 91.2],
  visualTyreCompound: "Medium",
  actualTyreCompound: "C3",
  tireAgeLaps: 10,
  tireWearLF: 30,
  tireWearRF: 28,
  tireWearLR: 25,
  tireWearRR: 24,
  availableTires: [],
  fuelRemainingLaps: 0.5,
  ersStorage: 2_000_000,
  carDamage: [],
  weather: "Clear",
  weatherForecast: [],
  safetyCarStatus: "none",
  totalPenaltySeconds: 0,
  playerPenalties: [],
};

const plan = {
  lapToBox: 18,
  newTires: "Hard",
  explanation: "undercut ahead",
  confidence: "medium",
};

test("provider precedence: Groq wins, AI_PROVIDER forces, none = null", () => {
  assert.equal(resolveAiProvider({}), null);
  assert.equal(isAiConfigured({}), false);
  assert.equal(resolveAiProvider({ OPENAI_API_KEY: "x" }), "openai");
  assert.equal(resolveAiProvider({ GROQ_API_KEY: "x" }), "groq");
  assert.equal(isAiConfigured({ GROQ_API_KEY: "x" }), true);
  assert.equal(
    resolveAiProvider({ GROQ_API_KEY: "x", OPENAI_API_KEY: "y" }),
    "groq"
  );
  assert.equal(
    resolveAiProvider({
      GROQ_API_KEY: "x",
      OPENAI_API_KEY: "y",
      AI_PROVIDER: "openai",
    }),
    "openai"
  );
  // Forced provider without its key is not configured (no silent fallback).
  assert.equal(
    resolveAiProvider({ OPENAI_API_KEY: "y", AI_PROVIDER: "groq" }),
    null
  );
});

test("Groq request: strict json_schema for the default model", () => {
  const req = buildGroqRequest(state);
  assert.equal(req.model, DEFAULT_GROQ_MODEL);
  assert.equal(req.response_format.type, "json_schema");
  assert.equal(req.response_format.json_schema.strict, true);
  assert.equal(
    req.response_format.json_schema.schema.additionalProperties,
    false
  );
  assert.deepEqual(req.response_format.json_schema.schema.required, [
    "lapToBox",
    "newTires",
    "explanation",
    "confidence",
  ]);
  assert.equal(req.messages[0].role, "system");
  assert.match(req.messages[1].content, /Silverstone/);
});

test("Groq request: unknown model falls back to json_object + schema in prompt", () => {
  const req = buildGroqRequest(state, "some/other-model");
  assert.equal(req.response_format.type, "json_object");
  assert.match(req.messages[0].content, /lapToBox/);
});

test("parseStrategyContent validates against the Zod schema", () => {
  assert.deepEqual(parseStrategyContent(JSON.stringify(plan)), plan);
  assert.throws(() =>
    parseStrategyContent(JSON.stringify({ ...plan, newTires: "Banana" }))
  );
  assert.throws(() => parseStrategyContent("not json"));
  assert.throws(() => parseStrategyContent(""));
});

test("Groq happy path via mock client, lapToBox clamped to race", async () => {
  let seen;
  const client = {
    chat: {
      completions: {
        create: async (req) => {
          seen = req;
          return {
            choices: [
              {
                message: {
                  content: JSON.stringify({ ...plan, lapToBox: 99 }),
                },
              },
            ],
          };
        },
      },
    },
  };
  const result = await suggestAiRaceStrategy(state, {
    provider: "groq",
    client,
    env: {},
  });
  assert.equal(seen.model, DEFAULT_GROQ_MODEL);
  assert.equal(result.lapToBox, 30);
  assert.equal(result.newTires, "Hard");
});

test("Groq invalid JSON gets one repair retry, then succeeds", async () => {
  let calls = 0;
  const client = {
    chat: {
      completions: {
        create: async () => {
          calls++;
          return {
            choices: [
              {
                message: {
                  content: calls === 1 ? "oops" : JSON.stringify(plan),
                },
              },
            ],
          };
        },
      },
    },
  };
  const result = await suggestAiRaceStrategy(state, {
    provider: "groq",
    client,
    env: {},
  });
  assert.equal(calls, 2);
  assert.deepEqual(result, plan);
});

test("no key configured -> 503 AiProviderError", async () => {
  await assert.rejects(
    suggestAiRaceStrategy(state, { env: {} }),
    (error) => error instanceof AiProviderError && error.status === 503
  );
});

test("Groq 429 maps to a readable 429 with retryAfterMs", async () => {
  const client = {
    chat: {
      completions: {
        create: async () => {
          const error = new Error("rate limited");
          error.status = 429;
          error.headers = { "retry-after": "7" };
          throw error;
        },
      },
    },
  };
  await assert.rejects(
    suggestAiRaceStrategy(state, { provider: "groq", client, env: {} }),
    (error) =>
      error instanceof AiProviderError &&
      error.status === 429 &&
      error.retryAfterMs === 7000 &&
      /Groq rate limit/.test(error.message)
  );
});

test("mapProviderError: auth failure -> 503 without leaking details", () => {
  const mapped = mapProviderError({ status: 401 }, "groq");
  assert.equal(mapped.status, 503);
  assert.match(mapped.message, /GROQ_API_KEY/);
  const generic = mapProviderError(new Error("boom"), "groq");
  assert.equal(generic.status, 500);
  assert.equal(generic.message, "Failed to generate strategy");
});

import { suggestAiAdvice, parseQualiContent } from "../strategyAI.js";
import { sessionProfileForTypeId } from "../sessionProfile.js";

test("quali advice: schema-validated run plan via Groq mock", async () => {
  const qualiState = {
    ...state,
    sessionType: "Qualifying 1",
    sessionProfile: sessionProfileForTypeId(5),
    sessionTimeLeft: 420,
    bestLapTime: 91.2,
    gridBestLapTimes: Array.from({ length: 15 }, (_, i) => 90 + i * 0.2),
    carsOnFlyingLap: 3,
    driverStatus: 0,
    availableTires: [
      { visualCompound: "Soft", actualCompound: "C5", wear: 0, usableLife: 5 },
    ],
  };
  const client = {
    chat: {
      completions: {
        create: async (req) => {
          assert.equal(req.response_format.json_schema.name, "quali_advice");
          assert.match(req.messages[1].content, /Time left: 7m 0s/);
          return {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    action: "OUT_NOW",
                    inMinutes: 0,
                    compound: "Soft",
                    explanation: "track clear, rain later",
                    confidence: "high",
                  }),
                },
              },
            ],
          };
        },
      },
    },
  };
  const result = await suggestAiAdvice(qualiState, {
    provider: "groq",
    client,
    env: {},
  });
  assert.equal(result.kind, "quali");
  assert.equal(result.advice.action, "OUT_NOW");
  assert.throws(() => parseQualiContent('{"action":"FLY"}'));
});

test("AI advice refuses practice/time-trial honestly (409)", async () => {
  for (const id of [1, 18, 0]) {
    await assert.rejects(
      suggestAiAdvice(
        { ...state, sessionProfile: sessionProfileForTypeId(id) },
        { provider: "groq", client: {}, env: {} }
      ),
      (error) => error.status === 409
    );
  }
});
