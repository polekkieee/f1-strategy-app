import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildDashData,
  promptsForFamily,
  type DashRaceInput,
  type StrategyInput,
} from "../utils/dashData";
import { initialRaceState } from "../store/useRaceStore";
import { profileForFamily } from "../utils/sessionProfile";
import { buildPromptMessage } from "../utils/hudVariantData";
import {
  DEFAULT_AI_TRIGGERS,
  normalizeAiTriggers,
  syncTriggerSettings,
} from "../store/useSettingsStore";
import { useStrategyStore } from "../store/useStrategyStore";

const NOW = 1_700_000_000_000;

function race(overrides: Partial<DashRaceInput> = {}): DashRaceInput {
  return {
    ...initialRaceState,
    timestamp: 1,
    sessionStatus: "active",
    sessionUID: "uid-1",
    trackName: "Silverstone",
    sessionType: "Race",
    sessionProfile: profileForFamily("race"),
    sessionTimeLeft: 0,
    sessionDuration: 0,
    totalLaps: 30,
    pitStopWindowIdealLap: 14,
    pitStopWindowLatestLap: 18,
    pitStatus: "",
    pitStatusCode: 0,
    numPitStopsTaken: 0,
    weather: "Clear",
    weatherForecast: [],
    forecastAccuracy: "",
    safetyCarStatus: "No Safety Car",
    currentLap: 5,
    playerPosition: 3,
    gapAhead: 2,
    carAheadLastLapTime: 91,
    gapBehind: 1,
    carBehindLastLapTime: 92,
    lastLapTime: 91.5,
    lapTimeHistory: [92, 91.5],
    bestLapTime: 91,
    bestSectorTimes: [29.5, 31.5, 30],
    lastSectorTimes: [29.8, 31.4, 30.3],
    gridBestLapTimes: [],
    driverStatus: 4,
    currentLapInvalid: false,
    sector: 0,
    carsOnFlyingLap: 0,
    carAheadActualTyreCompound: "C3",
    carAheadVisualTyreCompound: "Hard",
    carAheadTireCompound: "Hard",
    carAheadTireAgeLaps: 5,
    carBehindActualTyreCompound: "C4",
    carBehindVisualTyreCompound: "Medium",
    carBehindTireCompound: "Medium",
    carBehindTireAgeLaps: 5,
    actualTyreCompound: "C5",
    visualTyreCompound: "Soft",
    tireCompound: "Soft",
    tireWearLF: 10,
    tireWearRF: 10,
    tireWearLR: 12,
    tireWearRR: 12,
    tyreSurfaceTempLF: 90,
    tyreSurfaceTempRF: 90,
    tyreSurfaceTempLR: 90,
    tyreSurfaceTempRR: 90,
    tyreInnerTempLF: 90,
    tyreInnerTempRF: 90,
    tyreInnerTempLR: 90,
    tyreInnerTempRR: 90,
    tireAgeLaps: 3,
    ersStorage: 2_000_000,
    ersDeployMode: 1,
    fuelRemainingLaps: 0.5,
    carDamage: [],
    playerPenalties: [],
    totalPenaltySeconds: 0,
    availableTires: [],
    rejoinProjection: null,
    gamePitStopRejoinPosition: 0,
    racePhase: "racing",
    gridPosition: 3,
    resultStatus: 2,
    safetyCarStatusCode: 0,
    startLights: 0,
    lightsOut: true,
    trackTemperature: 32,
    airTemperature: 25,
    packetCount: 10,
    gamePaused: false,
    isConnected: true,
    lastUpdateMs: NOW,
    ...overrides,
  };
}

const strategy: StrategyInput = {
  plan: null,
  qualiAdvice: null,
  adviceReason: null,
  status: "idle",
  error: null,
  cooldownUntil: 0,
};

describe("dash per session family", () => {
  it("prompts never ask what the session cannot answer", () => {
    assert.deepEqual(
      promptsForFamily("race").map((p) => p.label),
      ["BOX?", "TYRES?", "CROSSOVER?", "REJOIN?"]
    );
    assert.deepEqual(
      promptsForFamily("qualifying").map((p) => p.label),
      ["RUN?", "TRAFFIC?", "TYRES LEFT?", "WEATHER?"]
    );
    assert.deepEqual(
      promptsForFamily("time-trial").map((p) => p.label),
      ["TYRES?", "WEATHER?"]
    );
    assert.deepEqual(promptsForFamily("unknown"), []);
  });

  it("qualifying: clock, cut margin, run-plan verdict, quali alerts", () => {
    const data = buildDashData(
      race({
        sessionType: "Qualifying 1",
        sessionProfile: profileForFamily("qualifying"),
        sessionTimeLeft: 150,
        bestLapTime: 91,
        gridBestLapTimes: [
          ...Array.from({ length: 14 }, (_, i) => 90 + i * 0.1),
          92,
        ],
        weatherForecast: [
          { TimeOffsetMinutes: 5, Weather: "Light Rain", RainPercentage: 60 },
        ],
      }),
      {
        ...strategy,
        qualiAdvice: {
          action: "OUT_NOW",
          inMinutes: 0,
          compound: "Soft",
          explanation: "rain in 5",
          confidence: "high",
        },
        adviceReason: "Rain expected within 10 min",
      },
      false,
      NOW
    );
    assert.equal(data.family, "qualifying");
    assert.equal(data.lapText, "2:30");
    assert.equal(data.quali.marginText, "-1.000s IN");
    assert.equal(data.verdict.headline, "OUT LAP NOW");
    assert.equal(data.verdict.reason, "Rain expected within 10 min");
    assert.ok(data.alerts.some((a) => a.key === "quali-rain"));
    assert.ok(data.alerts.some((a) => a.key === "quali-last-chance"));
  });

  it("time trial: delta verdict, sectors, no generate, no race alerts", () => {
    const data = buildDashData(
      race({
        sessionType: "Time Trial",
        sessionProfile: profileForFamily("time-trial"),
        safetyCarStatus: "Full Safety Car",
        playerPenalties: ["Drive through"],
      }),
      strategy,
      false,
      NOW
    );
    assert.equal(data.verdict.headline, "+0.500s");
    assert.equal(data.verdict.showGenerate, false);
    assert.equal(data.sectors[0].deltaText, "+0.300");
    assert.equal(data.sectors[1].deltaText, "-0.100");
    assert.deepEqual(data.alerts, []);
  });

  it("practice and unknown stay calm and honest", () => {
    const practice = buildDashData(
      race({
        sessionProfile: profileForFamily("practice"),
        sessionTimeLeft: 900,
      }),
      strategy,
      false,
      NOW
    );
    assert.equal(practice.verdict.headline, "PRACTICE");
    assert.equal(practice.verdict.showGenerate, false);
    assert.equal(practice.lapText, "15:00");
    const unknown = buildDashData(
      race({ sessionProfile: profileForFamily("unknown") }),
      strategy,
      false,
      NOW
    );
    assert.equal(unknown.verdict.headline, "WAITING FOR SESSION");
    assert.match(unknown.verdict.explanation ?? "", /little data in menus/);
    assert.deepEqual(unknown.prompts, []);
  });

  it("quali prompt answers come from real data", () => {
    const input = race({
      sessionProfile: profileForFamily("qualifying"),
      sessionTimeLeft: 420,
      driverStatus: 0, // in garage: OUT NOW? is the right question
      carsOnFlyingLap: 1,
      availableTires: [
        { visualCompound: "Soft", wear: 0, lapsLeft: 5, usableLife: 5 },
      ],
    });
    assert.match(
      buildPromptMessage("TRAFFIC", input, null, true),
      /track clear/
    );
    assert.match(
      buildPromptMessage("TYRES_LEFT", input, null, true),
      /1 sets left: Soft/
    );
    assert.match(
      buildPromptMessage("OUT_NOW", input, null, true),
      /No run plan yet/
    );
  });

  it("qualifying on track: PUSH verdict, OUT NOW? answers about the run", () => {
    const onTrack = race({
      sessionType: "Qualifying 2",
      sessionProfile: profileForFamily("qualifying"),
      sessionTimeLeft: 360,
      driverStatus: 1, // flying lap
      carsOnFlyingLap: 2,
    });
    const data = buildDashData(
      onTrack,
      {
        ...strategy,
        qualiAdvice: {
          action: "PUSH",
          inMinutes: 0,
          compound: "Current",
          explanation: "flying lap, push now",
          confidence: "high",
        },
      },
      false,
      NOW
    );
    assert.equal(data.verdict.headline, "PUSH");
    assert.equal(data.verdict.urgent, true);
    assert.equal(data.verdict.targetCompound, null);

    // Stale garage advice must not be repeated while already out.
    const stale = buildPromptMessage("OUT_NOW", onTrack, null, true, {
      action: "STAY_IN",
      inMinutes: 0,
      compound: "Current",
      explanation: "cut is safe",
      confidence: "high",
    });
    assert.match(stale, /Already out, flying lap/);
    assert.ok(!/STAY IN/.test(stale));

    const invalid = buildPromptMessage(
      "OUT_NOW",
      race({ ...onTrack, currentLapInvalid: true }),
      null,
      true,
      {
        action: "ABORT_RUN",
        inMinutes: 0,
        compound: "Current",
        explanation: "lap invalid, abort run",
        confidence: "medium",
      }
    );
    assert.match(invalid, /lap invalid/);
    assert.match(invalid, /ABORT RUN/);
  });
});

describe("AI trigger settings + advice invalidation", () => {
  it("normalize keeps defaults and honours explicit toggles", () => {
    assert.deepEqual(normalizeAiTriggers(null), DEFAULT_AI_TRIGGERS);
    const merged = normalizeAiTriggers({ safetyCar: false, bogus: true });
    assert.equal(merged.safetyCar, false);
    assert.equal(merged.sessionStart, true);
    assert.equal("bogus" in merged, false);
  });

  it("sync posts triggers to the backend", async () => {
    let seenUrl = "";
    let seenBody = "";
    const ok = await syncTriggerSettings(
      "192.168.1.5:5000",
      { ...DEFAULT_AI_TRIGGERS, damage: false },
      (async (url: string, init: { body: string }) => {
        seenUrl = url;
        seenBody = init.body;
        return { ok: true };
      }) as typeof fetch
    );
    assert.equal(ok, true);
    assert.match(seenUrl, /\/api\/trigger-settings$/);
    assert.equal(JSON.parse(seenBody).triggers.damage, false);
  });

  it("advice clears when session or family changes; manual wins", () => {
    const store = useStrategyStore.getState();
    store.applyAdvice(
      {
        kind: "race",
        family: "race",
        sessionUID: "uid-1",
        generatedAtLap: 5,
        generatedAt: 1000,
        strategy: {
          lapToBox: 14,
          newTires: "Hard",
          explanation: "undercut",
          confidence: "medium",
          generatedAtLap: 5,
          generatedAt: 1000,
        },
      },
      "manual"
    );
    assert.ok(useStrategyStore.getState().plan);
    // older trigger advice must not overwrite the manual plan
    store.applyAdvice(
      {
        kind: "race",
        family: "race",
        sessionUID: "uid-1",
        generatedAtLap: 5,
        generatedAt: 500,
        reason: "Safety car deployed",
        strategy: {
          lapToBox: 6,
          newTires: "Soft",
          explanation: "sc",
          confidence: "high",
          generatedAtLap: 5,
          generatedAt: 500,
        },
      },
      "trigger"
    );
    assert.equal(useStrategyStore.getState().plan?.lapToBox, 14);
    store.clearForSession("uid-2", "qualifying");
    assert.equal(useStrategyStore.getState().plan, null);
  });
});

describe("pre-start dash (grid / formation / lights)", () => {
  it("grid shows slot, tyre window and conditions, generate available", () => {
    const data = buildDashData(
      race({
        racePhase: "grid",
        gridPosition: 7,
        playerPosition: 7,
        currentLap: 0,
        lightsOut: false,
        tyreInnerTempLF: 80,
      }),
      strategy,
      false,
      NOW
    );
    assert.equal(data.verdict.headline, "GRID P7");
    assert.match(data.verdict.explanation ?? "", /Tyres 3\/4 in window/);
    assert.match(data.verdict.explanation ?? "", /Track 32°C/);
    assert.equal(data.verdict.showGenerate, true);
    assert.equal(data.lapText, "ON THE GRID");
  });

  it("formation lap and lights get their own calm states", () => {
    const formation = buildDashData(
      race({ racePhase: "formation", currentLap: 0, lightsOut: false }),
      strategy,
      false,
      NOW
    );
    assert.equal(formation.verdict.headline, "FORMATION LAP");
    assert.equal(formation.lapText, "FORMATION LAP");
    const lights = buildDashData(
      race({
        racePhase: "lights",
        startLights: 4,
        currentLap: 0,
        lightsOut: false,
      }),
      strategy,
      false,
      NOW
    );
    assert.equal(lights.verdict.headline, "LIGHTS 4/5");
    assert.equal(lights.verdict.urgent, true);
  });

  it("pre-start headline stands, existing plan shown as plan", () => {
    const data = buildDashData(
      race({ racePhase: "grid", currentLap: 0, lightsOut: false }),
      {
        ...strategy,
        plan: {
          lapToBox: 14,
          newTires: "Hard",
          explanation: "one stop",
          confidence: "high",
          generatedAtLap: 0,
        } as StrategyInput["plan"],
      },
      false,
      NOW
    );
    assert.match(data.verdict.headline, /GRID/);
    assert.match(data.verdict.explanation ?? "", /Plan: box lap 14 Hard/);
  });
});
