import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildHudVariantData,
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
};

describe("buildHudVariantData", () => {
  it("derives variant layouts from real telemetry, not mock values", () => {
    const data = buildHudVariantData(race, null, true);
    assert.equal(data.positionText, "P3");
    assert.equal(data.gapAheadText, "Ahead: +2.3s (Hard · 18L)");
    assert.equal(data.gapBehindText, "Behind: +1.0s (Medium · 12L)");
    assert.equal(data.compoundText, "MEDIUM · 14L");
    assert.equal(data.rainText, "40% RAIN IN 10 MIN");
    assert.equal(data.crossoverText, "+10 MIN");
    assert.equal(data.planText, "NO PLAN YET");
    assert.equal(data.tyres.rr.wear, 33);
  });

  it("shows placeholders instead of invented numbers without data", () => {
    const data = buildHudVariantData(race, null, false);
    assert.equal(data.positionText, "—");
    assert.equal(data.gapAheadText, "Ahead: —");
    assert.equal(data.tyres.fl.wear, null);
    assert.equal(data.crossoverText, "—");
  });

  it("uses the AI plan for plan and target compound", () => {
    const data = buildHudVariantData(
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
    );
    assert.equal(data.planText, "BOX LAP 18");
    assert.equal(data.targetCompoundText, "INTER");
  });
});

describe("buildPromptMessage", () => {
  it("answers from real data and admits missing projections", () => {
    assert.match(buildPromptMessage("REJOIN", race, null, true), /P3/);
    assert.match(
      buildPromptMessage("REJOIN", race, null, true),
      /No rejoin projection/
    );
    assert.match(
      buildPromptMessage("CROSSOVER", race, null, false),
      /No telemetry/
    );
  });
});
