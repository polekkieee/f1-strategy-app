import type { RaceState } from "../store/useRaceStore";
import type { QualiAdvice, StrategyPlan } from "../models/strategy";
import type { PromptKey } from "./dashData";
import { formatClock } from "./dashData";

/**
 * Radio prompts for the dash prompt strip. Answers are built only from
 * real telemetry / the AI plan / the backend rejoin projection; values
 * nobody provides are admitted as unavailable instead of invented.
 * Prompts only show the radio banner — they never call the strategy API.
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
  | "rejoinProjection"
  | "qualiRun"
  | "totalLaps"
  | "numPitStopsTaken"
>;

type RejoinScenarioInput = NonNullable<
  HudVariantRaceInput["rejoinProjection"]
>["scenarios"][number];

/**
 * Short rejoin phrase. The car ahead is labelled by the slot it will
 * hold relative to the rejoin position (rejoin P20 means the car ahead
 * is P19 in that picture, whatever its current position is) — the old
 * wording produced "rejoin P20, clean air behind P20".
 */
function describeRejoinScenario(scenario: RejoinScenarioInput): string {
  const traffic =
    scenario.traffic === "clean-air"
      ? "clean air"
      : scenario.traffic === "train"
        ? `train of ${scenario.trainSize}`
        : "traffic";
  return `P${scenario.rejoinPosition}, ${traffic}`;
}

/**
 * Radio-style answer for a tactical prompt, built only from real data.
 * Glanceable by design: max ~12 words, one call. Detail belongs in the
 * verdict/context, not the banner — and short text is exactly what a
 * future TTS radio voice will speak.
 */
export function buildPromptMessage(
  key: TacticalPromptKey,
  race: HudVariantRaceInput,
  plan: StrategyPlan | null,
  hasData: boolean,
  qualiAdvice?: QualiAdvice | null
): string {
  if (!hasData) return '📻 "No telemetry yet."';
  const nextRain = (race.weatherForecast ?? []).find(
    (f) => f.RainPercentage > 0
  );
  switch (key) {
    case "BOX_THIS_LAP":
      return plan
        ? plan.lapToBox === 0
          ? '📻 "Stay out, no stops planned."'
          : `📻 "Box lap ${plan.lapToBox}, ${plan.newTires}."`
        : '📻 "No plan yet, generate one."';
    case "CROSSOVER": {
      if (!nextRain || nextRain.RainPercentage < 60) {
        return nextRain
          ? `📻 "${race.weather || "Dry"} now, ${nextRain.RainPercentage}% rain in ${nextRain.TimeOffsetMinutes} min. Stay out."`
          : '📻 "No rain forecast. Stay out."';
      }
      const now = race.rejoinProjection?.scenarios.find(
        (sc) => sc.lapsFromNow === 0
      );
      return `📻 "Rain likely in ${nextRain.TimeOffsetMinutes} min. Prepare Inters${now ? `, rejoin ${describeRejoinScenario(now)}` : ""}."`;
    }
    case "REJOIN": {
      // Boxing in the opening laps on fresh tyres is not a real option;
      // say so instead of projecting a meaningless last-place rejoin.
      if (race.currentLap <= 2 && race.tireAgeLaps <= 2) {
        return '📻 "Too early to box. Stay out."';
      }
      const projection = race.rejoinProjection;
      const now = projection?.scenarios.find((sc) => sc.lapsFromNow === 0);
      if (!projection || !now) return '📻 "No rejoin projection yet."';
      const later = projection.scenarios.find((sc) => sc.lapsFromNow === 2);
      const wait =
        later && later.traffic !== now.traffic
          ? ` Wait 2 laps: ${describeRejoinScenario(later)}.`
          : "";
      const undercut = projection.undercutOpportunity ? " Undercut open." : "";
      return `📻 "Box now: ${describeRejoinScenario(now)}.${wait}${undercut}"`;
    }
    case "OUT_NOW": {
      const lapType =
        { 1: "flying lap", 2: "in lap", 3: "out lap", 4: "on track" }[
          race.driverStatus
        ] ?? null;
      if (lapType) {
        const action =
          qualiAdvice &&
          ["PUSH", "PREP", "COOL_TYRES", "ABORT_RUN", "BOX_THIS_LAP"].includes(
            qualiAdvice.action
          )
            ? ` ${qualiAdvice.action.replace(/_/g, " ")}.`
            : "";
        return `📻 "Already out, ${lapType}${race.currentLapInvalid ? ", lap invalid" : ""}.${action}"`;
      }
      return qualiAdvice
        ? `📻 "${qualiAdvice.action.replace(/_/g, " ")}${qualiAdvice.inMinutes > 0 ? ` in ${qualiAdvice.inMinutes} min` : ""}."`
        : `📻 "No run plan yet. ${formatClock(race.sessionTimeLeft)} left."`;
    }
    case "RUN": {
      // Deterministic backend calculator; banner is already radio-short.
      return race.qualiRun
        ? `📻 "${race.qualiRun.banner}"`
        : '📻 "No run timing yet."';
    }
    case "TRAFFIC": {
      const cars = race.carsOnFlyingLap ?? 0;
      return `📻 "${cars} cars flying, track ${cars <= 2 ? "clear" : "busy"}."`;
    }
    case "TYRES_LEFT": {
      const sets = race.availableTires ?? [];
      return sets.length > 0
        ? `📻 "${sets.length} sets left: ${sets
            .slice(0, 3)
            .map((t) => t.visualCompound || "?")
            .join(", ")}."`
        : '📻 "No fresh sets left."';
    }
    case "WEATHER":
      return nextRain
        ? `📻 "${race.weather || "Dry"} now, ${nextRain.RainPercentage}% rain in ${nextRain.TimeOffsetMinutes} min."`
        : '📻 "No rain in the forecast."';
    case "TYRE_STATUS":
      return `📻 "${race.visualTyreCompound || "Tyres"}, ${race.tireAgeLaps} laps. Rear wear ${Math.round(
        Math.max(race.tireWearLR, race.tireWearRR)
      )}%, ${Math.round(Math.max(race.tyreInnerTempLR, race.tyreInnerTempRR))}°C."`;
  }
}
