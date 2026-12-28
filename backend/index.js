import express from "express";
import http from "http";
import {
  start as startTelemetry,
  stop as stopTelemetry,
  getTelemetryDiagnostics,
} from "./telemetryService.js";
import { initializeWebSocket, broadcast } from "./websocketServer.js";
import {
  suggestAiAdvice,
  isAiConfigured,
  resolveAiProvider,
} from "./strategyAI.js";
import { createTriggerEngine, DEFAULT_TRIGGER_SETTINGS } from "./aiTriggers.js";
import { raceStore } from "./raceStateStore.js";
import { applyQualiPlanDecision } from "./qualiPlan.js";
import { createAdviceLogger } from "./adviceLog.js";
import { createCircuitConstantLearner } from "./circuitConstants.js";
import fs from "node:fs";
import path from "node:path";

// Create Express app and HTTP server
const app = express();
const server = http.createServer(app);

// Add middleware
// No CORS: the only client is the native app, which does not need it.
// Leaving CORS open would let any website in a browser on this machine
// call the AI endpoint and read the response.
app.use(express.json({ limit: "16kb" })); // Parse JSON bodies (strategy requests carry no payload)

// Add basic health check endpoint
app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    timestamp: new Date().toISOString(),
    aiProvider: resolveAiProvider(),
    // Grid/menu diagnosis: which packet types actually arrive, and
    // when the last Session/LapData packet landed. Open /health while
    // sitting on the grid to see whether the game is sending at all.
    adviceLog: {
      file: adviceLogger.filePath,
      entriesWritten: adviceLogger.entriesWritten,
      entriesThisSession: adviceLogger.entriesThisSession,
      lastError: adviceLogger.lastError,
    },
    telemetry: {
      ...getTelemetryDiagnostics(),
      racePhase: raceStore.state.racePhase,
      sessionFamily: raceStore.state.sessionProfile?.family ?? "unknown",
      handledPacketCount: raceStore.state.packetCount,
      // Phase A completeness: are the engineer fields actually moving?
      trackLength: raceStore.state.trackLength,
      lapDistance: raceStore.state.lapDistance,
      participantsKnown: raceStore.state.participants?.length ?? 0,
      lobbySettingsKnown: raceStore.state.lobbySettings !== null,
      flashbackCount: raceStore.state.flashbackCount,
      redFlagActive: raceStore.state.redFlagActive,
    },
  });
});

// AI advice: manual GENERATE and deterministic triggers share one
// in-flight/cooldown discipline. Manual always wins: a trigger result
// that lands after a manual request started is discarded.
let lastStrategyRequest = 0;
let strategyInFlight = false;
let manualGeneration = 0;
let lastManualAt = 0;
const COOLDOWN_MS = 15000; // 15 seconds
const triggerEngine = createTriggerEngine();
// Local-only advice/feedback log (backend/logs/advice-log.jsonl,
// override with PITAI_LOG_DIR). Basis for evals and user records;
// nothing leaves this machine.
const adviceLogger = createAdviceLogger();
// Learned per-circuit constants (pit entry/exit, pit-lane time, garage
// overhead) persist next to the advice log; measured beats assumed.
const circuitConstantsFile = path.join(
  path.dirname(adviceLogger.filePath),
  "circuit-constants.json"
);
let circuitLearner;
try {
  circuitLearner = createCircuitConstantLearner(
    JSON.parse(fs.readFileSync(circuitConstantsFile, "utf8"))
  );
} catch {
  circuitLearner = createCircuitConstantLearner();
}
let lastTelemetryAt = 0;

async function runAiAdvice(snapshot) {
  const result = await suggestAiAdvice(snapshot);
  const base = {
    family: snapshot.sessionProfile?.family ?? "unknown",
    sessionUID: snapshot.sessionUID ?? "",
    generatedAtLap: snapshot.currentLap,
    generatedAt: Date.now(),
  };
  return result.kind === "quali"
    ? { ...base, kind: "quali", qualiAdvice: result.advice }
    : { ...base, kind: "race", strategy: { ...result.plan, ...base } };
}

// Trigger settings are owned by the mobile app (AsyncStorage) and synced
// here; defaults live in aiTriggers.js.
app.post("/api/trigger-settings", (req, res) => {
  const triggers = req.body?.triggers;
  if (!triggers || typeof triggers !== "object") {
    return res
      .status(400)
      .json({ error: "Expected { triggers: { key: boolean } }" });
  }
  const clean = {};
  for (const key of Object.keys(DEFAULT_TRIGGER_SETTINGS)) {
    if (typeof triggers[key] === "boolean") clean[key] = triggers[key];
  }
  triggerEngine.setSettings(clean);
  res.status(200).json({ status: "ok", triggers: triggerEngine.getSettings() });
});

// One-tap post-race feedback from the app: were the calls good or bad?
app.post("/api/advice-feedback", (req, res) => {
  const verdict = req.body?.verdict;
  if (verdict !== "good" && verdict !== "bad") {
    return res
      .status(400)
      .json({ error: "Expected { verdict: 'good' | 'bad' }" });
  }
  adviceLogger.recordFeedback({
    verdict,
    sessionUID:
      typeof req.body?.sessionUID === "string"
        ? req.body.sessionUID
        : raceStore.state.sessionUID,
    state: raceStore.state,
  });
  res.status(200).json({ status: "ok" });
});

// Quali run-plan decision: the engineer remembers approve/ignore in
// backend session state, so it survives app reload and reconnect
// within the session (snapshot carries qualiPlanMemory). A new
// session resets it and proposes again.
app.post("/api/quali-plan-decision", (req, res) => {
  const decision = req.body?.decision;
  if (decision !== "approved" && decision !== "ignored") {
    return res
      .status(400)
      .json({ error: "Expected { decision: 'approved' | 'ignored' }" });
  }
  const state = raceStore.state;
  const sessionKey = `${state.sessionUID ?? ""}:${state.sessionProfile?.sessionTypeId ?? ""}`;
  state.qualiPlanMemory = applyQualiPlanDecision(state.qualiPlanMemory, {
    decision,
    sessionKey,
    plan: state.qualiPlan,
  });
  broadcast(state);
  res.status(200).json({ status: "ok", qualiPlanMemory: state.qualiPlanMemory });
});

app.post("/api/generate-strategy", async (req, res) => {
  const wait = COOLDOWN_MS - (Date.now() - lastStrategyRequest);
  if (wait > 0) {
    return res
      .status(429)
      .json({ error: "Strategy AI is on cooldown.", retryAfterMs: wait });
  }
  if (!isAiConfigured()) {
    return res.status(503).json({
      error:
        "Strategy AI is not configured (set GROQ_API_KEY or OPENAI_API_KEY in backend/.env).",
    });
  }
  if (strategyInFlight) {
    return res
      .status(429)
      .json({ error: "Strategy AI is already working.", retryAfterMs: 3000 });
  }
  // Do not burn an AI call (or the cooldown) before any session data exists.
  const preStart = ["grid", "formation", "lights"].includes(
    raceStore.state.racePhase
  );
  if (
    !raceStore.state.trackName ||
    (raceStore.state.currentLap < 1 && !preStart)
  ) {
    return res.status(409).json({
      error:
        "No active session telemetry yet. Start a session in the game first.",
    });
  }
  if ((raceStore.state.sessionProfile?.aiMode ?? "none") === "none") {
    return res.status(409).json({
      error: "AI advice is not available in this session type.",
    });
  }
  lastStrategyRequest = Date.now();
  lastManualAt = Date.now();
  manualGeneration += 1;
  strategyInFlight = true;

  try {
    const snapshot = structuredClone(raceStore.state);
    const advice = await runAiAdvice(snapshot);
    adviceLogger.recordAdvice({ source: "manual", advice, state: snapshot });
    res.status(200).json({ status: "ok", ...advice });
  } catch (error) {
    // Log the message only: provider errors can echo request details.
    console.error("Error generating strategy:", error?.message ?? error);
    lastStrategyRequest = Date.now() - COOLDOWN_MS + 3000; // allow a retry after 3 s
    const status = [409, 429, 503].includes(error?.status) ? error.status : 500;
    res.status(status).json({
      error: status === 500 ? "Failed to generate strategy" : error.message,
      ...(error?.retryAfterMs ? { retryAfterMs: error.retryAfterMs } : {}),
    });
  } finally {
    strategyInFlight = false;
  }
});

// Attach WebSocket server to HTTP server
initializeWebSocket(server, { getSnapshot: () => raceStore.state });

// Start the UDP listener
try {
  startTelemetry();
  console.log("🔊 UDP listener started");

  // 10Hz broadcast loop that reads from the isolated store
  let dirty = true;
  raceStore.subscribe(() => {
    dirty = true;
    lastTelemetryAt = Date.now();
    // Override/followed detection for the last advice; cheap and
    // self-limiting (resolves once, then pending is cleared).
    adviceLogger.observeState(raceStore.state);
    if (circuitLearner.observe(raceStore.state)) {
      try {
        fs.mkdirSync(path.dirname(circuitConstantsFile), { recursive: true });
        fs.writeFileSync(
          circuitConstantsFile,
          JSON.stringify(circuitLearner.serialize()),
          "utf8"
        );
      } catch {
        // Learning is best-effort; a full disk must not break the race.
      }
    }
    // Inject learned constants for the current track (also on session
    // start, before any new stop teaches anything).
    const learned = circuitLearner.constantsFor(raceStore.state.trackName);
    if (
      JSON.stringify(learned) !==
      JSON.stringify(raceStore.state.circuitConstants)
    ) {
      // Mutating inside the subscribe callback would recurse; queue it
      // after this notification settles.
      queueMicrotask(() =>
        raceStore.mutate((state) => {
          state.circuitConstants = circuitLearner.constantsFor(state.trackName);
        })
      );
    }
  });

  // Deterministic AI triggers, evaluated on the broadcast cadence.
  // Advice is pushed over the same WebSocket as telemetry.
  setInterval(() => {
    if (!isAiConfigured() || strategyInFlight) return;
    const trigger = triggerEngine.observe(raceStore.state, {
      now: Date.now(),
      lastTelemetryAt,
      manualBusy: Date.now() - lastManualAt < COOLDOWN_MS,
    });
    if (!trigger) return;
    const generationAtStart = manualGeneration;
    const snapshot = structuredClone(raceStore.state);
    strategyInFlight = true;
    runAiAdvice(snapshot)
      .then((advice) => {
        // Manual GENERATE started while this ran: manual wins, drop ours.
        if (manualGeneration !== generationAtStart) return;
        adviceLogger.recordAdvice({
          source: "trigger",
          trigger: trigger.key,
          reason: trigger.reason,
          advice,
          state: snapshot,
        });
        broadcast({
          type: "aiAdvice",
          payload: { ...advice, trigger: trigger.key, reason: trigger.reason },
        });
      })
      .catch((error) => {
        console.error("Trigger AI advice failed:", error?.message ?? error);
      })
      .finally(() => {
        strategyInFlight = false;
      });
  }, 500);

  setInterval(() => {
    if (!dirty) return;
    dirty = false;
    broadcast({ type: "telemetryUpdate", payload: raceStore.state });
  }, 100);
} catch (error) {
  console.error("❌ Failed to start UDP listener:", error);
}

// Set up error handling for the Express app
app.use((err, req, res, next) => {
  console.error("❌ Express error:", err);
  res.status(500).json({ error: "Internal server error" });
});

// Set environment variables with defaults
const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || "0.0.0.0";

// Start the server
server.listen(PORT, HOST, () => {
  console.log(
    `🌐 Express + WebSocket server listening on http://${HOST}:${PORT}`
  );
});

// Handle graceful shutdown
process.on("SIGINT", () => {
  console.log("🛑 Shutting down server...");

  // Close the UDP listener
  stopTelemetry();
  console.log("🔇 UDP listener stopped");

  setTimeout(() => process.exit(0), 2000).unref();

  // Close the HTTP server
  server.close(() => {
    console.log("🔒 HTTP server closed");
    process.exit(0);
  });
});
