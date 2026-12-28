import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createAdviceLogger,
  summarizeAdviceContext,
  adviceLogFileName,
} from "../adviceLog.js";

const state = (over = {}) => ({
  sessionUID: "uid-1",
  sessionProfile: { family: "race" },
  sessionType: "Race",
  trackName: "Silverstone",
  racePhase: "racing",
  currentLap: 5,
  totalLaps: 18,
  playerPosition: 7,
  visualTyreCompound: "Medium",
  tireAgeLaps: 5,
  tireWearLF: 20,
  tireWearRF: 22,
  tireWearLR: 18,
  tireWearRR: 19,
  fuelRemainingLaps: 1.2,
  numPitStopsTaken: 0,
  carDamage: [],
  totalPenaltySeconds: 0,
  weather: "Clear",
  safetyCarStatus: "No Safety Car",
  bestLapTime: 90.1,
  lastLapTime: 90.8,
  pitStatus: "",
  pitStatusCode: 0,
  ...over,
});

const raceAdvice = (lapToBox) => ({
  kind: "race",
  strategy: {
    lapToBox,
    newTires: "Hard",
    explanation: "mandatory stop still to make",
    confidence: "medium",
  },
});

function makeLogger() {
  const lines = [];
  const logger = createAdviceLogger({
    dir: "/tmp/pitai-test-logs",
    now: () => Date.parse("2026-12-21T01:00:00Z"),
    appendLine: (line) => lines.push(JSON.parse(line)),
  });
  return { logger, lines };
}

describe("advice log", () => {
  it("logs advice with a whitelisted context summary, no prompts/keys", () => {
    const { logger, lines } = makeLogger();
    logger.recordAdvice({
      source: "trigger",
      trigger: "pitWindow",
      reason: "PIT WINDOW OPEN",
      advice: raceAdvice(9),
      state: state({ GROQ_API_KEY: "secret", prompt: "do not log" }),
    });
    assert.equal(lines.length, 1);
    assert.equal(lines[0].type, "advice");
    assert.equal(lines[0].source, "trigger");
    assert.equal(lines[0].advice.lapToBox, 9);
    assert.equal(lines[0].context.worstTyreWearPercent, 22);
    assert.equal(JSON.stringify(lines[0]).includes("secret"), false);
    assert.equal(JSON.stringify(lines[0]).includes("do not log"), false);
  });

  it("detects an override when the box window passes without a stop", () => {
    const { logger, lines } = makeLogger();
    logger.recordAdvice({
      source: "manual",
      advice: raceAdvice(9),
      state: state(),
    });
    assert.equal(logger.observeState(state({ currentLap: 10 })), null);
    const outcome = logger.observeState(state({ currentLap: 12 }));
    assert.equal(outcome.outcome, "overridden");
    assert.equal(lines.at(-1).type, "outcome");
    // Resolves once only.
    assert.equal(logger.observeState(state({ currentLap: 13 })), null);
  });

  it("detects followed when the driver stops inside the window", () => {
    const { logger } = makeLogger();
    logger.recordAdvice({
      source: "manual",
      advice: raceAdvice(9),
      state: state(),
    });
    const outcome = logger.observeState(
      state({ currentLap: 9, numPitStopsTaken: 1, pitStatus: "pitting" })
    );
    assert.equal(outcome.outcome, "followed");
  });

  it("detects overriding a stay-out call by boxing anyway", () => {
    const { logger } = makeLogger();
    logger.recordAdvice({
      source: "manual",
      advice: raceAdvice(0),
      state: state(),
    });
    const outcome = logger.observeState(
      state({ currentLap: 6, numPitStopsTaken: 1 })
    );
    assert.equal(outcome.outcome, "overridden");
  });

  it("a new session makes pending advice moot, not an override", () => {
    const { logger, lines } = makeLogger();
    logger.recordAdvice({
      source: "manual",
      advice: raceAdvice(9),
      state: state(),
    });
    assert.equal(
      logger.observeState(state({ sessionUID: "uid-2", currentLap: 15 })),
      null
    );
    assert.equal(lines.filter((l) => l.type === "outcome").length, 0);
  });

  it("records one-tap feedback and rejects other verdicts", () => {
    const { logger, lines } = makeLogger();
    assert.equal(logger.recordFeedback({ verdict: "meh" }), null);
    const entry = logger.recordFeedback({
      verdict: "bad",
      sessionUID: "uid-1",
      state: state(),
    });
    assert.equal(entry.verdict, "bad");
    assert.equal(lines.at(-1).type, "feedback");
  });

  it("a failing disk never throws into the race path", () => {
    const logger = createAdviceLogger({
      appendLine: () => {
        throw new Error("disk full");
      },
    });
    logger.recordAdvice({
      source: "manual",
      advice: raceAdvice(9),
      state: state(),
    });
    assert.equal(logger.entriesWritten, 0);
    assert.match(logger.lastError, /disk full/);
  });

  it("entriesThisSession resets when the sessionUID changes", () => {
    const { logger } = makeLogger();
    logger.recordAdvice({ source: "manual", advice: raceAdvice(9), state: state() });
    logger.recordFeedback({ verdict: "good", sessionUID: "uid-1", state: state() });
    assert.equal(logger.entriesThisSession, 2);
    logger.recordAdvice({
      source: "manual",
      advice: raceAdvice(9),
      state: state({ sessionUID: "uid-2" }),
    });
    assert.equal(logger.entriesThisSession, 1);
    assert.equal(logger.entriesWritten, 3);
  });

  it("rotates by month and archives over the size cap without losing entries", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pitai-advice-log-"));
    let clock = Date.parse("2026-12-28T12:00:00Z");
    const logger = createAdviceLogger({ dir, now: () => clock, maxBytes: 10 });
    logger.recordFeedback({ verdict: "good", sessionUID: "uid-1", state: state() });
    // Second write: file already over cap, archived first, entry still lands.
    logger.recordFeedback({ verdict: "bad", sessionUID: "uid-1", state: state() });
    clock = Date.parse("2027-01-05T12:00:00Z");
    logger.recordFeedback({ verdict: "good", sessionUID: "uid-2", state: state({ sessionUID: "uid-2" }) });

    const files = fs.readdirSync(dir).sort();
    assert.equal(files.filter((f) => f.startsWith("advice-log-2026-12")).length, 2);
    assert.ok(files.includes("advice-log-2027-01.jsonl"));
    const totalLines = files.reduce(
      (n, f) => n + fs.readFileSync(path.join(dir, f), "utf8").trim().split("\n").length,
      0
    );
    assert.equal(totalLines, 3);
    assert.equal(logger.filePath, path.join(dir, "advice-log-2027-01.jsonl"));
    assert.equal(adviceLogFileName(clock), "advice-log-2027-01.jsonl");
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("context summary keeps unknowns null instead of inventing", () => {
    const ctx = summarizeAdviceContext({});
    assert.equal(ctx.currentLap, null);
    assert.equal(ctx.worstTyreWearPercent, null);
    assert.equal(ctx.family, "unknown");
  });
});
