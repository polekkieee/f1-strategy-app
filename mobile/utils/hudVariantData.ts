import type { RaceState } from "../store/useRaceStore";
import type { StrategyPlan } from "../models/strategy";

/**
 * Real-data view model for the alternative HUD layouts (thumb-wings,
 * command-deck, hybrid-tiles). Everything here is derived from live
 * telemetry or the AI strategy plan; values the backend does not provide
 * (projected rejoin slot, pit-loss duration, crossover countdown) are
 * shown as "—" instead of invented numbers.
 */
export interface HudTyreCell {
  surf: number | null;
  core: number | null;
  wear: number | null;
}

export interface HudVariantData {
  hasData: boolean;
  positionText: string;
  planText: string;
  targetCompoundText: string;
  gapAheadText: string;
  gapBehindText: string;
  compoundText: string;
  weatherText: string;
  rainText: string;
  crossoverText: string;
  rearWearText: string;
  tyres: { fl: HudTyreCell; fr: HudTyreCell; rl: HudTyreCell; rr: HudTyreCell };
}

export type TacticalPromptKey =
  "BOX_THIS_LAP" | "CROSSOVER" | "REJOIN" | "TYRE_STATUS";

const NO_DATA = "—";

function gapText(
  label: string,
  gap: number,
  compound: string,
  ageLaps: number
): string {
  if (!gap || gap <= 0) return `${label}: ${NO_DATA}`;
  const tyre = compound
    ? ` (${compound}${ageLaps ? ` · ${ageLaps}L` : ""})`
    : "";
  return `${label}: +${gap.toFixed(1)}s${tyre}`;
}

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

export function buildHudVariantData(
  race: HudVariantRaceInput,
  plan: StrategyPlan | null,
  hasData: boolean
): HudVariantData {
  const cell = (surf: number, core: number, wear: number): HudTyreCell =>
    hasData
      ? {
          surf: Math.round(surf),
          core: Math.round(core),
          wear: Math.round(wear),
        }
      : { surf: null, core: null, wear: null };

  const nextRain = (race.weatherForecast ?? []).find(
    (f) => f.RainPercentage > 0
  );

  return {
    hasData,
    positionText:
      hasData && race.playerPosition > 0 ? `P${race.playerPosition}` : NO_DATA,
    planText: !plan
      ? "NO PLAN YET"
      : plan.lapToBox === 0
        ? "NO MORE STOPS"
        : plan.lapToBox <= race.currentLap
          ? "BOX THIS LAP"
          : `BOX LAP ${plan.lapToBox}`,
    targetCompoundText: plan ? plan.newTires.toUpperCase() : NO_DATA,
    gapAheadText: hasData
      ? gapText(
          "Ahead",
          race.gapAhead,
          race.carAheadVisualTyreCompound,
          race.carAheadTireAgeLaps
        )
      : `Ahead: ${NO_DATA}`,
    gapBehindText: hasData
      ? gapText(
          "Behind",
          race.gapBehind,
          race.carBehindVisualTyreCompound,
          race.carBehindTireAgeLaps
        )
      : `Behind: ${NO_DATA}`,
    compoundText:
      hasData && race.visualTyreCompound
        ? `${race.visualTyreCompound.toUpperCase()} · ${race.tireAgeLaps}L`
        : NO_DATA,
    weatherText: hasData && race.weather ? race.weather.toUpperCase() : NO_DATA,
    rainText: !hasData
      ? NO_DATA
      : nextRain
        ? `${nextRain.RainPercentage}% RAIN IN ${nextRain.TimeOffsetMinutes} MIN`
        : "NO RAIN IN FORECAST",
    crossoverText:
      hasData && nextRain ? `+${nextRain.TimeOffsetMinutes} MIN` : NO_DATA,
    rearWearText: hasData
      ? `Rear wear ${Math.round(Math.max(race.tireWearLR, race.tireWearRR))}%`
      : `Rear wear ${NO_DATA}`,
    tyres: {
      fl: cell(race.tyreSurfaceTempLF, race.tyreInnerTempLF, race.tireWearLF),
      fr: cell(race.tyreSurfaceTempRF, race.tyreInnerTempRF, race.tireWearRF),
      rl: cell(race.tyreSurfaceTempLR, race.tyreInnerTempLR, race.tireWearLR),
      rr: cell(race.tyreSurfaceTempRR, race.tyreInnerTempRR, race.tireWearRR),
    },
  };
}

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
        : '📻 "No strategy plan yet — generate one in the Classic HUD."';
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
