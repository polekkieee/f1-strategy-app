// rejoinTraffic.js
// Deterministic rejoin-traffic projection: where does the driver come
// back out after a stop, and into what?
//
// "Box in lap 18" is only half a call. Boxing into a train of three cars
// on old hards can cost more than the stop itself, while boxing into
// clean air (or into an undercut window) is exactly why you stop early.
// The game even predicts a rejoin position (m_pitStopRejoinPosition),
// but not the traffic around it, and not how waiting 1-3 laps changes
// the picture. This module computes that from real field data:
//
//   state.fieldCars — every active car with position, gap to leader,
//   compound, tyre age, stops taken and last lap time (telemetryService).
//
// Method: the driver's race time relative to the leader plus the assumed
// pit loss (same labelled assumption as the guardrails, not measured)
// gives the rejoin slot; cars whose gap to the leader is smaller come
// out ahead. For stops 1/2/3 laps later, gaps are projected with each
// car's last-lap pace versus the driver's recent pace; cars without pace
// data keep their current gap, and that assumption is reported instead
// of hidden. Nobody is projected to stop in the meantime — a car ahead
// that still has to stop is flagged, not simulated away.
//
// The AI prompt, the REJOIN?/CROSSOVER? radio answers and the dash all
// read this projection; the guardrails in strategyGuardrails.js still
// decide whether a stop is allowed at all. Rejoin traffic can make a
// legal stop smarter, never make an illegal stop legal.

import {
  deriveRaceContext,
  STRATEGY_GUARDRAIL_CONFIG,
} from "./strategyGuardrails.js";

export const REJOIN_CONFIG = {
  // Gap to the car ahead at/above which the driver rejoins in clean air
  // (dirty air and DRS trains live well inside this).
  cleanAirGapSeconds: 2.0,
  // Cars chained with gaps at/below this form a train: passing one just
  // delivers you to the next gearbox.
  trainChainGapSeconds: 1.5,
  // Minimum chained cars ahead (including the direct car ahead) before
  // we call it a train instead of ordinary traffic.
  trainMinCars: 2,
  // Gap to the car ahead at/below which an early stop threatens the
  // undercut when that car still has to stop.
  undercutGapSeconds: 2.5,
  // How many laps ahead to project "wait and box later" scenarios for.
  projectionLaps: [0, 1, 2, 3],
};

const finite = (value) => (Number.isFinite(value) ? value : null);

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function driverPaceSeconds(state) {
  const recent = (state.lapTimeHistory ?? []).filter((t) => t > 0);
  return (
    median(recent.slice(-5)) ??
    finite(state.lastLapTime > 0 ? state.lastLapTime : null) ??
    finite(state.bestLapTime > 0 ? state.bestLapTime : null)
  );
}

function describeCar(car, gapSeconds, lapsFromNow) {
  if (!car) return null;
  return {
    position: car.position,
    compound: car.visualCompound || car.actualCompound || "unknown",
    tyreAgeLaps:
      finite(car.tyreAgeLaps) !== null ? car.tyreAgeLaps + lapsFromNow : null,
    numPitStops: finite(car.numPitStops),
    // Heuristic, labelled as such wherever shown: no stop taken yet in a
    // race with a mandatory stop usually means one is still owed. The
    // compound-usage rule can make this wrong, so never state it as fact.
    yetToStop: car.numPitStops === 0,
    inPitLane: (car.pitStatusCode ?? 0) > 0,
    gapSeconds: Math.round(gapSeconds * 10) / 10,
  };
}

/**
 * Project the rejoin slot for boxing now and in 1/2/3 laps.
 * Returns null when the field data cannot support a projection (no field
 * yet, driver not found, gaps missing) — never invent a slot.
 */
export function computeRejoinProjection(
  state,
  config = REJOIN_CONFIG,
  guardrailConfig = STRATEGY_GUARDRAIL_CONFIG
) {
  const s = state ?? {};
  const field = (s.fieldCars ?? []).filter(
    (car) =>
      car &&
      car.position > 0 &&
      // resultStatus 2 = active; retired/finished cars are not traffic.
      (car.resultStatus === undefined || car.resultStatus === 2) &&
      finite(car.gapToLeaderSeconds) !== null
  );
  const driver = field.find((car) => car.isPlayer);
  if (!driver || field.length < 2) return null;

  // Effective loss: a front-wing repair stop runs longer than a
  // tyre-only stop, so the rejoin slot (and any undercut window)
  // must be computed with the repair time included.
  const raceContext = deriveRaceContext(s, guardrailConfig);
  const pitLossSeconds = raceContext.effectivePitLossSeconds;
  const pace = driverPaceSeconds(s);
  const others = field.filter((car) => !car.isPlayer);

  // Undercut window right now: close behind a car that still has to
  // stop. Boxing first forces them to cover or lose the place.
  const carAheadNow =
    others
      .filter((car) => car.position === driver.position - 1)
      .sort((a, b) => b.gapToLeaderSeconds - a.gapToLeaderSeconds)[0] ?? null;
  const gapAheadNow = carAheadNow
    ? driver.gapToLeaderSeconds - carAheadNow.gapToLeaderSeconds
    : null;
  const undercutOpportunity =
    // Never on a repair stop: the wing change eats the undercut.
    !raceContext.repairStop.needed &&
    carAheadNow !== null &&
    carAheadNow.numPitStops === 0 &&
    gapAheadNow !== null &&
    gapAheadNow > 0 &&
    gapAheadNow <= config.undercutGapSeconds;

  let paceAssumed = false;
  const scenarios = config.projectionLaps.map((lapsFromNow) => {
    // Project every other car's gap to the leader forward. A car slower
    // than the driver drifts back towards the rejoin slot and vice versa.
    const projected = others
      .map((car) => {
        let gap = car.gapToLeaderSeconds;
        if (lapsFromNow > 0) {
          if (pace !== null && car.lastLapTime > 0) {
            gap += lapsFromNow * (car.lastLapTime - pace);
          } else {
            paceAssumed = true;
          }
        }
        return { car, gap };
      })
      .sort((a, b) => a.gap - b.gap);

    const rejoinGap = driver.gapToLeaderSeconds + pitLossSeconds;
    const ahead = projected.filter((entry) => entry.gap < rejoinGap);
    const behind = projected.filter((entry) => entry.gap >= rejoinGap);
    const directAhead = ahead[ahead.length - 1] ?? null;
    const directBehind = behind[0] ?? null;
    const gapToAhead = directAhead ? rejoinGap - directAhead.gap : null;
    const gapToBehind = directBehind ? directBehind.gap - rejoinGap : null;

    // Train: walk forward from the direct car ahead while the chain of
    // gaps stays tight.
    let trainSize = 0;
    if (directAhead && gapToAhead <= config.trainChainGapSeconds) {
      trainSize = 1;
      for (let i = ahead.length - 1; i > 0; i--) {
        if (ahead[i].gap - ahead[i - 1].gap <= config.trainChainGapSeconds) {
          trainSize++;
        } else {
          break;
        }
      }
    }

    const traffic =
      directAhead === null || gapToAhead >= config.cleanAirGapSeconds
        ? "clean-air"
        : trainSize >= config.trainMinCars
          ? "train"
          : "traffic";

    return {
      lapsFromNow,
      rejoinPosition: ahead.length + 1,
      traffic,
      trainSize: traffic === "train" ? trainSize : 0,
      ahead: describeCar(directAhead?.car, gapToAhead ?? 0, lapsFromNow),
      behind: describeCar(directBehind?.car, gapToBehind ?? 0, lapsFromNow),
      // Cars that come out ahead of the rejoin slot but still owe a stop:
      // the slot is better than it looks once they pit.
      carsAheadYetToStop: ahead.filter((entry) => entry.car.numPitStops === 0)
        .length,
    };
  });

  return {
    // Labelled assumption, shared with the guardrails; not measured.
    // Effective loss, so it includes wing-repair time when needed.
    assumedPitLossSeconds: pitLossSeconds,
    basePitLossSeconds: raceContext.assumedPitLossSeconds,
    repairStop: raceContext.repairStop,
    // The game's own prediction, when the session packet provided one.
    // A cross-check for our slot, not a replacement for the traffic.
    gameRejoinPosition:
      Number.isInteger(s.gamePitStopRejoinPosition) &&
      s.gamePitStopRejoinPosition > 0
        ? s.gamePitStopRejoinPosition
        : null,
    undercutOpportunity,
    gapAheadSeconds:
      gapAheadNow !== null && gapAheadNow > 0
        ? Math.round(gapAheadNow * 10) / 10
        : null,
    // True when some projected gaps assume current pace holds because a
    // car (or the driver) has no usable lap time yet.
    paceAssumed,
    scenarios,
  };
}

const TRAFFIC_LABEL = {
  "clean-air": "clean air",
  train: "a train",
  traffic: "traffic",
};

function describeScenario(scenario) {
  const when =
    scenario.lapsFromNow === 0
      ? "Box now"
      : `Box in ${scenario.lapsFromNow} lap${scenario.lapsFromNow > 1 ? "s" : ""}`;
  const ahead = scenario.ahead
    ? `behind P${scenario.rejoinPosition - 1} (${scenario.ahead.compound}${
        scenario.ahead.tyreAgeLaps !== null
          ? `, ${scenario.ahead.tyreAgeLaps} laps old`
          : ""
      }${scenario.ahead.yetToStop ? ", no stop yet" : ""}) at ${scenario.ahead.gapSeconds.toFixed(1)}s`
    : "with nobody ahead";
  const behind = scenario.behind
    ? `, P${scenario.behind.position} ${scenario.behind.gapSeconds.toFixed(1)}s behind`
    : "";
  const train =
    scenario.traffic === "train" ? ` of ${scenario.trainSize} cars` : "";
  const yetToStop =
    scenario.carsAheadYetToStop > 0
      ? `; ${scenario.carsAheadYetToStop} car${scenario.carsAheadYetToStop > 1 ? "s" : ""} ahead of the slot still to stop`
      : "";
  return `${when}: rejoin P${scenario.rejoinPosition} in ${TRAFFIC_LABEL[scenario.traffic]}${train}, ${ahead}${behind}${yetToStop}.`;
}

/**
 * Compact prompt summary: now vs later, only the cars that matter.
 * Returns null without a projection so the prompt can say so honestly.
 */
export function formatRejoinSummary(projection) {
  if (!projection) return null;
  const lines = projection.scenarios.map(describeScenario);
  if (projection.undercutOpportunity) {
    lines.push(
      `Undercut window: car ahead ${projection.gapAheadSeconds.toFixed(1)}s away and has not stopped yet; boxing first threatens the undercut.`
    );
  }
  if (projection.gameRejoinPosition !== null) {
    lines.push(
      `Game's own predicted rejoin position: P${projection.gameRejoinPosition}.`
    );
  }
  if (projection.repairStop?.needed) {
    lines.push(
      `Repair stop: front-wing change adds ~${projection.repairStop.extraSeconds}s (assumption), so no undercut on this stop; the reason to box is the damage.`
    );
  }
  lines.push(
    `Rejoin maths assumes ~${projection.assumedPitLossSeconds}s pit loss (assumption, not measured)${
      projection.paceAssumed
        ? " and current gaps holding where lap pace is unknown"
        : " and current pace holding"
    }; nobody else is projected to stop.`
  );
  return lines.join("\n");
}
