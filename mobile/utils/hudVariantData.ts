import type { RaceState } from "../store/useRaceStore";
import type { StrategyPlan } from "../models/strategy";

/**
 * Radio prompts for the dash prompt strip. Answers are built only from
 * real telemetry / the AI plan; values the backend does not provide
 * (projected rejoin slot, pit-loss duration, crossover countdown) are
 * admitted as unavailable instead of invented. Prompts only show the
 * radio banner — they never call the strategy API.
 */
export type TacticalPromptKey =
  "BOX_THIS_LAP" | "CROSSOVER" | "REJOIN" | "TYRE_STATUS";

export type HudVariantRaceInput = Pick<
  RaceState,
  | "playerPosition"
  | "currentLap"
  | "gapAhead"
  | "gapBehind"
  | "carAheadVisualTyreCompound"
  | "carAheadTireAgeLaps"
  | "carBehindVisualTyreCompound"
  | "carBehindTireAgeLaps"
  | "visualTyreCompound"
  | "tireAgeLaps"
  | "weather"
  | "weatherForecast"
  | "tireWearLF"
  | "tireWearRF"
  | "tireWearLR"
  | "tireWearRR"
  | "tyreSurfaceTempLF"
  | "tyreSurfaceTempRF"
  | "tyreSurfaceTempLR"
  | "tyreSurfaceTempRR"
  | "tyreInnerTempLF"
  | "tyreInnerTempRF"
  | "tyreInnerTempLR"
  | "tyreInnerTempRR"
>;

/** Radio-style answer for a tactical prompt, built only from real data. */
export function buildPromptMessage(
  key: TacticalPromptKey,
  race: HudVariantRaceInput,
  plan: StrategyPlan | null,
  hasData: boolean
): string {
  if (!hasData) return '📻 "No telemetry yet — check the backend connection."';
  switch (key) {
    case "BOX_THIS_LAP":
      return plan
        ? plan.lapToBox === 0
          ? '📻 "Stay out. No further stops planned."'
          : `📻 "Plan: box lap ${plan.lapToBox} for ${plan.newTires}. ${plan.explanation}"`
        : '📻 "No strategy plan yet — generate one on the dash."';
    case "CROSSOVER": {
      const nextRain = (race.weatherForecast ?? []).find(
        (f) => f.RainPercentage > 0
      );
      return nextRain
        ? `📻 "Weather now: ${race.weather}. ${nextRain.RainPercentage}% rain expected in ${nextRain.TimeOffsetMinutes} min."`
        : `📻 "Weather now: ${race.weather || "unknown"}. No rain in the forecast."`;
    }
    case "REJOIN":
      return `📻 "P${race.playerPosition || "–"}, gap ahead ${
        race.gapAhead > 0 ? `+${race.gapAhead.toFixed(1)}s` : "none"
      }, gap behind ${
        race.gapBehind > 0 ? `+${race.gapBehind.toFixed(1)}s` : "none"
      }. No rejoin projection available."`;
    case "TYRE_STATUS":
      return `📻 "${race.visualTyreCompound || "Tyres"} ${race.tireAgeLaps} laps old. Rear wear ${Math.round(
        Math.max(race.tireWearLR, race.tireWearRR)
      )}%, rear carcass ${Math.round(
        Math.max(race.tyreInnerTempLR, race.tyreInnerTempRR)
      )}°C."`;
  }
}
