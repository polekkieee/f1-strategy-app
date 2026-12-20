import type { RaceState } from "../store/useRaceStore";
import type { QualiAdvice, StrategyPlan } from "../models/strategy";
import type { PromptKey } from "./dashData";
import { formatClock } from "./dashData";

/**
 * Radio prompts for the dash prompt strip. Answers are built only from
 * real telemetry / the AI plan; values the backend does not provide
 * (projected rejoin slot, pit-loss duration, crossover countdown) are
 * admitted as unavailable instead of invented. Prompts only show the
 * radio banner — they never call the strategy API.
 */
export type TacticalPromptKey = PromptKey;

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
  | "sessionTimeLeft"
  | "driverStatus"
  | "pitStatus"
  | "currentLapInvalid"
  | "carsOnFlyingLap"
  | "availableTires"
  | "bestLapTime"
>;

/** Radio-style answer for a tactical prompt, built only from real data. */
export function buildPromptMessage(
  key: TacticalPromptKey,
  race: HudVariantRaceInput,
  plan: StrategyPlan | null,
  hasData: boolean,
  qualiAdvice?: QualiAdvice | null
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
    case "OUT_NOW": {
      // Already on track: "out now?" is the wrong question, answer about
      // the current run instead of repeating a stale garage call.
      const lapType =
        { 1: "flying lap", 2: "in lap", 3: "out lap", 4: "on track" }[
          race.driverStatus
        ] ?? null;
      if (lapType) {
        const trackAdvice =
          qualiAdvice &&
          ["PUSH", "PREP", "COOL_TYRES", "ABORT_RUN", "BOX_THIS_LAP"].includes(
            qualiAdvice.action
          )
            ? ` ${qualiAdvice.action.replace(/_/g, " ")}. ${qualiAdvice.explanation}`
            : "";
        return `📻 "You're already out — ${lapType}${
          race.currentLapInvalid ? ", lap invalid" : ""
        }.${trackAdvice} ${formatClock(race.sessionTimeLeft)} left."`;
      }
      return qualiAdvice
        ? `📻 "${qualiAdvice.action.replace(/_/g, " ")}${
            qualiAdvice.inMinutes > 0 ? ` in ${qualiAdvice.inMinutes} min` : ""
          }. ${qualiAdvice.explanation}"`
        : `📻 "No run plan yet — generate one. ${formatClock(race.sessionTimeLeft)} left, ${race.carsOnFlyingLap ?? 0} cars on flying laps."`;
    }
    case "TRAFFIC":
      return `📻 "${race.carsOnFlyingLap ?? 0} cars on flying laps. ${
        (race.carsOnFlyingLap ?? 0) <= 2 ? "Track is clear." : "Track is busy."
      }"`;
    case "TYRES_LEFT": {
      const sets = race.availableTires ?? [];
      return sets.length > 0
        ? `📻 "${sets.length} sets left: ${sets
            .map((t) => t.visualCompound || "unknown")
            .join(", ")}."`
        : '📻 "No fresh sets left."';
    }
    case "WEATHER": {
      const nextRain = (race.weatherForecast ?? []).find(
        (f) => f.RainPercentage > 0
      );
      return nextRain
        ? `📻 "Weather now: ${race.weather}. ${nextRain.RainPercentage}% rain expected in ${nextRain.TimeOffsetMinutes} min."`
        : `📻 "Weather now: ${race.weather || "unknown"}. No rain in the forecast."`;
    }
    case "TYRE_STATUS":
      return `📻 "${race.visualTyreCompound || "Tyres"} ${race.tireAgeLaps} laps old. Rear wear ${Math.round(
        Math.max(race.tireWearLR, race.tireWearRR)
      )}%, rear carcass ${Math.round(
        Math.max(race.tyreInnerTempLR, race.tyreInnerTempRR)
      )}°C."`;
  }
}
