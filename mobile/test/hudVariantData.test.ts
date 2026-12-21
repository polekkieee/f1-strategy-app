import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildPromptMessage,
  type HudVariantRaceInput,
} from "../utils/hudVariantData";

const race: HudVariantRaceInput = {
  playerPosition: 3,
  currentLap: 14,
  gapAhead: 2.34,
  gapBehind: 1.02,
  carAheadVisualTyreCompound: "Hard",
  carAheadTireAgeLaps: 18,
  carBehindVisualTyreCompound: "Medium",
  carBehindTireAgeLaps: 12,
  visualTyreCompound: "Medium",
  tireAgeLaps: 14,
  weather: "Light Rain",
  weatherForecast: [
    { TimeOffsetMinutes: 5, Weather: "Clear", RainPercentage: 0 },
    { TimeOffsetMinutes: 10, Weather: "Light Rain", RainPercentage: 40 },
  ],
  tireWearLF: 20,
  tireWearRF: 22,
  tireWearLR: 30,
  tireWearRR: 33,
  tyreSurfaceTempLF: 90,
  tyreSurfaceTempRF: 92,
  tyreSurfaceTempLR: 95,
  tyreSurfaceTempRR: 97,
  tyreInnerTempLF: 85,
  tyreInnerTempRF: 86,
  tyreInnerTempLR: 88,
  tyreInnerTempRR: 89,
  sessionTimeLeft: 420,
  driverStatus: 4,
  pitStatus: "none",
  currentLapInvalid: false,
  carsOnFlyingLap: 2,
  availableTires: [],
  bestLapTime: 107,
  rejoinProjection: null,
  qualiRun: null,
  totalLaps: 44,
  numPitStopsTaken: 1,
};

describe("buildPromptMessage", () => {
  it("answers from real data and admits missing projections", () => {
    assert.match(
      buildPromptMessage("REJOIN", race, null, true),
      /No rejoin projection/
    );
    assert.match(
      buildPromptMessage("CROSSOVER", race, null, false),
      /No telemetry/
    );
  });

  it("box prompt follows the AI plan, or says there is none", () => {
    assert.match(
      buildPromptMessage("BOX_THIS_LAP", race, null, true),
      /No plan yet/
    );
    assert.match(
      buildPromptMessage(
        "BOX_THIS_LAP",
        race,
        {
          lapToBox: 18,
          newTires: "Inter",
          explanation: "rain coming",
          confidence: "high",
          generatedAtLap: 14,
          generatedAt: 0,
        },
        true
      ),
      /Box lap 18, Inter/
    );
    assert.match(
      buildPromptMessage(
        "BOX_THIS_LAP",
        race,
        {
          lapToBox: 0,
          newTires: "Hard",
          explanation: "stay out",
          confidence: "medium",
          generatedAtLap: 14,
          generatedAt: 0,
        },
        true
      ),
      /Stay out/
    );
  });

  it("rejoin and crossover prompts use the backend projection", () => {
    const withProjection: HudVariantRaceInput = {
      ...race,
      rejoinProjection: {
        assumedPitLossSeconds: 22,
        gameRejoinPosition: 6,
        undercutOpportunity: true,
        gapAheadSeconds: 1.5,
        paceAssumed: false,
        scenarios: [
          {
            lapsFromNow: 0,
            rejoinPosition: 6,
            traffic: "train",
            trainSize: 3,
            ahead: {
              position: 5,
              compound: "Hard",
              tyreAgeLaps: 18,
              numPitStops: 1,
              yetToStop: false,
              inPitLane: false,
              gapSeconds: 1.4,
            },
            behind: null,
            carsAheadYetToStop: 1,
          },
          {
            lapsFromNow: 2,
            rejoinPosition: 5,
            traffic: "clean-air",
            trainSize: 0,
            ahead: null,
            behind: null,
            carsAheadYetToStop: 1,
          },
        ],
      },
    };
    const rejoin = buildPromptMessage("REJOIN", withProjection, null, true);
    assert.match(rejoin, /Box now: P6, train of 3/);
    assert.match(rejoin, /Wait 2 laps: P5, clean air/);
    assert.match(rejoin, /Undercut open/);
    const crossover = buildPromptMessage(
      "CROSSOVER",
      withProjection,
      null,
      true
    );
    // 40% rain is not a crossover: no rejoin story in the answer.
    assert.match(crossover, /40% rain in 10 min\. Stay out/);
    assert.ok(!/rejoin/i.test(crossover));
  });

  it("crossover and tyre prompts use forecast and rear wear", () => {
    assert.match(
      buildPromptMessage("CROSSOVER", race, null, true),
      /40% rain in 10 min/
    );
    assert.match(
      buildPromptMessage(
        "CROSSOVER",
        { ...race, weatherForecast: [] },
        null,
        true
      ),
      /No rain forecast/
    );
    assert.match(
      buildPromptMessage("TYRE_STATUS", race, null, true),
      /Medium, 14 laps\. Rear wear 33%/
    );
  });

  it("answers stay glanceable: max ~12 words, early rejoin refused", () => {
    const keys = [
      "BOX_THIS_LAP",
      "CROSSOVER",
      "REJOIN",
      "OUT_NOW",
      "RUN",
      "TRAFFIC",
      "TYRES_LEFT",
      "WEATHER",
      "TYRE_STATUS",
    ] as const;
    for (const key of keys) {
      const msg = buildPromptMessage(key, race, null, true);
      const words = msg.replace(/[📻"]/g, "").trim().split(/\s+/).length;
      assert.ok(words <= 12, `${key}: ${words} words: ${msg}`);
    }
    const early = buildPromptMessage(
      "REJOIN",
      { ...race, currentLap: 1, tireAgeLaps: 0 },
      null,
      true
    );
    assert.match(early, /Too early to box/);
  });

  it("RUN? speaks the backend calculator banner verbatim", () => {
    const msg = buildPromptMessage(
      "RUN",
      {
        ...race,
        qualiRun: {
          available: true,
          reason: null,
          zone: "green",
          slackSeconds: 38,
          neededSeconds: 180,
          banner: "RUN OK — 38s slack, box now.",
        },
      },
      null,
      true
    );
    assert.match(msg, /RUN OK — 38s slack, box now/);
    assert.match(buildPromptMessage("RUN", race, null, true), /No run timing/);
  });
});
