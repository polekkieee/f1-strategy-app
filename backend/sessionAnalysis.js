// sessionAnalysis.js — deterministic stint/session analysis (v1).
//
// The engineer analysis layer: per-lap samples are collected from the
// telemetry state the backend already maintains, grouped into stints,
// and reduced to facts with numbers (wear rates, projections, pace
// degradation, fuel use). No AI here: dash, analysis sheet and the
// future voice engineer all read these same fact blocks, so they can
// never disagree. Unknown stays null, never a fake zero.

export const ANALYSIS_CONFIG = {
  // Surface-temp window the dash already uses for its green dot.
  tempWindowC: { min: 85, max: 100 },
  // A corner only gets called out when it wears this much faster than
  // the four-corner mean; below that it is noise, not a finding.
  wearDeviationCalloutPercent: 15,
  // Projection horizon when the session has no lap count (practice):
  // labelled as an assumption wherever it is shown.
  assumedProjectionLaps: 10,
  maxSamples: 120,
};

const CORNERS = [
  {
    key: "LF",
    label: "left front",
    wear: "tireWearLF",
    temp: "tyreSurfaceTempLF",
  },
  {
    key: "RF",
    label: "right front",
    wear: "tireWearRF",
    temp: "tyreSurfaceTempRF",
  },
  {
    key: "LR",
    label: "left rear",
    wear: "tireWearLR",
    temp: "tyreSurfaceTempLR",
  },
  {
    key: "RR",
    label: "right rear",
    wear: "tireWearRR",
    temp: "tyreSurfaceTempRR",
  },
];

function num(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function round(v, digits = 2) {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}
function mean(xs) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}
function slope(points) {
  // Least-squares slope of y over x; null with <2 distinct x values.
  if (points.length < 2) return null;
  const mx = mean(points.map((p) => p.x));
  const my = mean(points.map((p) => p.y));
  let numSum = 0;
  let denSum = 0;
  for (const p of points) {
    numSum += (p.x - mx) * (p.y - my);
    denSum += (p.x - mx) ** 2;
  }
  return denSum > 0 ? numSum / denSum : null;
}

function emptyBook() {
  return {
    samples: [],
    stintId: 0,
    lastHistoryLength: 0,
    lastSampleLap: 0,
    pitSeenSinceSample: false,
    garageSeenSinceSample: false,
    flashbackCount: 0,
    gridSignature: null,
  };
}

/**
 * Everything the analysis grid shows, as one comparable string. The
 * grid is a snapshot inside the analysis, so it must refresh whenever
 * any of these change — not only when the player completes a lap.
 * SessionHistory best laps arrive on their own schedule: a driver who
 * finishes last in quali sets their best lap after their final lap
 * sample, and without this check the grid would keep showing their
 * old time as final while everyone else's last run is already in.
 */
function gridSignature(state) {
  return JSON.stringify(
    (state.fieldCars ?? [])
      .map((car) => [
        car.carIndex ?? null,
        car.position ?? null,
        car.name || null,
        car.visualCompound || car.actualCompound || null,
        car.tyreAgeLaps ?? null,
        state.gridBestLapTimes?.[car.carIndex] || null,
        car.isPlayer === true,
      ])
      .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0))
  );
}

/**
 * Collect a per-lap sample when a lap completes and recompute the
 * analysis. Called at the end of packet dispatch; cheap when nothing
 * changed (recompute only after a new sample, a flashback, or a
 * change in the grid data the analysis snapshot shows).
 */
export function updateSessionAnalysis(state) {
  // Lazy: a fresh/reset state stays exactly initial until a lap
  // actually completes or a flashback needs handling.
  if (!state._analysisBook) {
    const historyLength = state.lapTimeHistory?.length ?? 0;
    if (historyLength === 0 && !(state.flashbackCount > 0)) return null;
    state._analysisBook = emptyBook();
  }
  const book = state._analysisBook;
  let dirty = false;

  if ((state.flashbackCount ?? 0) !== book.flashbackCount) {
    // Timeline rewound: samples from laps that no longer happened are
    // not facts. Drop everything at/after the rewound lap counter.
    book.flashbackCount = state.flashbackCount ?? 0;
    book.samples = book.samples.filter((s) => s.lap < state.currentLap);
    book.lastSampleLap = book.samples.at(-1)?.lap ?? 0;
    book.lastHistoryLength = state.lapTimeHistory?.length ?? 0;
    dirty = true;
  }

  if ((state.pitStatusCode ?? 0) > 0) book.pitSeenSinceSample = true;
  if (state.driverStatus === 0) book.garageSeenSinceSample = true;

  const historyLength = state.lapTimeHistory?.length ?? 0;
  const lapCompleted =
    historyLength > book.lastHistoryLength &&
    state.currentLap > book.lastSampleLap &&
    state.lastLapTime > 0;
  book.lastHistoryLength = historyLength;

  if (lapCompleted) {
    const prev = book.samples.at(-1);
    const compound = state.visualTyreCompound || state.actualTyreCompound || "";
    const newStint =
      prev &&
      (book.pitSeenSinceSample ||
        book.garageSeenSinceSample ||
        (compound && prev.compound && compound !== prev.compound) ||
        (num(state.tireAgeLaps) !== null &&
          prev.tyreAgeLaps !== null &&
          state.tireAgeLaps < prev.tyreAgeLaps));
    if (newStint) book.stintId += 1;
    book.samples.push({
      lap: state.currentLap - 1 > 0 ? state.currentLap - 1 : state.currentLap,
      stintId: book.stintId,
      lapTimeSeconds: round(state.lastLapTime, 3),
      sectorTimes: (state.lastSectorTimes ?? []).map((t) =>
        t > 0 ? round(t, 3) : null
      ),
      compound: compound || null,
      tyreAgeLaps: num(state.tireAgeLaps),
      wear: Object.fromEntries(CORNERS.map((c) => [c.key, num(state[c.wear])])),
      surfaceTempC: Object.fromEntries(
        CORNERS.map((c) => [c.key, num(state[c.temp]) || null])
      ),
      fuelKg: num(state.fuelInTankKg),
      fuelRemainingLaps: num(state.fuelRemainingLaps),
      ersStorageJ: num(state.ersStorage) || null,
      ersDeployedThisLapJ: num(state.ersDeployedThisLapJ),
    });
    if (book.samples.length > ANALYSIS_CONFIG.maxSamples) book.samples.shift();
    book.lastSampleLap = state.currentLap;
    book.pitSeenSinceSample = false;
    book.garageSeenSinceSample = false;
    dirty = true;
  }

  const signature = gridSignature(state);
  if (signature !== book.gridSignature) {
    book.gridSignature = signature;
    dirty = true;
  }

  if (dirty || (book.samples.length > 0 && !state.sessionAnalysis)) {
    state.sessionAnalysis = computeSessionAnalysis(state, book.samples);
  }
  return state.sessionAnalysis;
}

function analyseStint(samples, totalLaps) {
  const first = samples[0];
  const last = samples.at(-1);
  const lapSpan = last.lap - first.lap;
  const corners = CORNERS.map((c) => {
    const wears = samples
      .map((s) => ({ x: s.lap, y: s.wear[c.key] }))
      .filter((p) => p.y !== null);
    const temps = samples
      .map((s) => s.surfaceTempC[c.key])
      .filter((t) => t !== null);
    const rate = slope(wears);
    const currentWear = last.wear[c.key];
    // Never a 0-lap horizon: when the session lap count is unknown or
    // already reached (practice), project over the assumed horizon and
    // label it as an assumption wherever it is shown.
    const lapsRemaining = totalLaps > last.lap ? totalLaps - last.lap : null;
    const horizon = lapsRemaining ?? ANALYSIS_CONFIG.assumedProjectionLaps;
    return {
      key: c.key,
      label: c.label,
      currentWearPercent: round(currentWear, 1),
      wearRatePerLap: round(rate, 2),
      deviationFromMeanPercent: null, // filled below
      projectedWearPercent:
        rate !== null && currentWear !== null
          ? round(Math.min(100, currentWear + rate * horizon), 1)
          : null,
      projectionHorizonLaps: horizon,
      projectionAssumed: lapsRemaining === null,
      lapsToFullWear:
        rate !== null && rate > 0 && currentWear !== null
          ? round((100 - currentWear) / rate, 1)
          : null,
      avgSurfaceTempC: round(mean(temps), 0),
      tempInWindowPercent: temps.length
        ? round(
            (temps.filter(
              (t) =>
                t >= ANALYSIS_CONFIG.tempWindowC.min &&
                t <= ANALYSIS_CONFIG.tempWindowC.max
            ).length /
              temps.length) *
              100,
            0
          )
        : null,
    };
  });
  const rates = corners.map((c) => c.wearRatePerLap).filter((r) => r !== null);
  const meanRate = mean(rates);
  for (const c of corners) {
    c.deviationFromMeanPercent =
      c.wearRatePerLap !== null && meanRate
        ? round(((c.wearRatePerLap - meanRate) / meanRate) * 100, 0)
        : null;
  }

  const lapTimes = samples.map((s) => s.lapTimeSeconds).filter((t) => t > 0);
  const paceSlope = slope(
    samples.map((s) => ({ x: s.lap, y: s.lapTimeSeconds }))
  );
  const avgLap = mean(lapTimes);
  const consistency =
    lapTimes.length > 1 && avgLap
      ? round(Math.sqrt(mean(lapTimes.map((t) => (t - avgLap) ** 2))), 3)
      : null;

  const fuelRate =
    first.fuelKg !== null && last.fuelKg !== null && lapSpan > 0
      ? (first.fuelKg - last.fuelKg) / lapSpan
      : null;

  return {
    stintId: first.stintId,
    compound: last.compound,
    startLap: first.lap,
    endLap: last.lap,
    laps: samples.length,
    corners,
    meanWearRatePerLap: round(meanRate, 2),
    pace: {
      bestLapSeconds: lapTimes.length ? round(Math.min(...lapTimes), 3) : null,
      avgLapSeconds: round(avgLap, 3),
      degradationSecondsPerLap: round(paceSlope, 3),
      consistencyStdDevSeconds: consistency,
    },
    fuel: {
      kgPerLap: round(fuelRate, 2),
      fuelKgNow: round(last.fuelKg, 1),
      projectedLapsRemaining:
        fuelRate && fuelRate > 0 && last.fuelKg !== null
          ? round(last.fuelKg / fuelRate, 1)
          : round(last.fuelRemainingLaps, 1),
    },
    ers: {
      avgDeployedPerLapJ: round(
        mean(
          samples.map((s) => s.ersDeployedThisLapJ).filter((v) => v !== null)
        ),
        0
      ),
      storagePercentNow:
        last.ersStorageJ !== null
          ? round((last.ersStorageJ / 4_000_000) * 100, 0)
          : null,
    },
    lapsData: samples.map((s) => ({
      lap: s.lap,
      lapTimeSeconds: s.lapTimeSeconds,
      wear: s.wear,
      surfaceTempC: s.surfaceTempC,
      fuelKg: s.fuelKg,
    })),
  };
}

export function computeSessionAnalysis(state, samples = []) {
  const totalLaps = state.totalLaps ?? 0;
  const byStint = new Map();
  for (const s of samples) {
    if (!byStint.has(s.stintId)) byStint.set(s.stintId, []);
    byStint.get(s.stintId).push(s);
  }
  const stints = [...byStint.values()].map((ss) => analyseStint(ss, totalLaps));
  const current = stints.at(-1) ?? null;

  const conclusions = [];
  if (!current || current.laps < 2) {
    conclusions.push({
      kind: "insufficient-data",
      text: "Not enough completed laps yet for a stint analysis. Drive a few laps and come back in.",
    });
  } else {
    // At most three conclusions on the overview: the single biggest
    // wear deviation, one summarised temp finding (not one per
    // corner), then pace and fuel compete for the last slot. Detail
    // per corner lives on the Tyres page.
    const deviating = current.corners
      .filter(
        (c) =>
          c.deviationFromMeanPercent !== null &&
          c.deviationFromMeanPercent >=
            ANALYSIS_CONFIG.wearDeviationCalloutPercent
      )
      .sort(
        (a, b) => b.deviationFromMeanPercent - a.deviationFromMeanPercent
      )[0];
    if (deviating) {
      conclusions.push({
        kind: "tyre-wear-deviation",
        corner: deviating.key,
        text: `${cap(deviating.label)} wears ${deviating.deviationFromMeanPercent}% faster than the average corner (${deviating.wearRatePerLap}%/lap).`,
        value: deviating.deviationFromMeanPercent,
      });
    }
    const coldCorners = current.corners.filter(
      (c) => c.tempInWindowPercent !== null && c.tempInWindowPercent < 50
    );
    if (coldCorners.length > 0) {
      const worst = Math.min(...coldCorners.map((c) => c.tempInWindowPercent));
      conclusions.push({
        kind: "tyre-temp-window",
        text:
          coldCorners.length === 1
            ? `${cap(coldCorners[0].label)} surface temp was in the ${ANALYSIS_CONFIG.tempWindowC.min}–${ANALYSIS_CONFIG.tempWindowC.max}°C window only ${coldCorners[0].tempInWindowPercent}% of sampled laps (avg ${coldCorners[0].avgSurfaceTempC}°C).`
            : `${coldCorners.length} corners spent most sampled laps outside the ${ANALYSIS_CONFIG.tempWindowC.min}–${ANALYSIS_CONFIG.tempWindowC.max}°C surface-temp window (lowest in-window share ${worst}%).`,
        value: worst,
      });
    }
    if (current.pace.degradationSecondsPerLap !== null) {
      conclusions.push({
        kind: "pace-degradation",
        text: `Pace is dropping ${current.pace.degradationSecondsPerLap}s per lap over this stint (best ${formatLapTime(current.pace.bestLapSeconds)}, avg ${formatLapTime(current.pace.avgLapSeconds)}).`,
        value: current.pace.degradationSecondsPerLap,
      });
    }
    if (current.fuel.kgPerLap !== null && conclusions.length < 3) {
      conclusions.push({
        kind: "fuel-use",
        text: `Fuel use is ${current.fuel.kgPerLap} kg/lap; at this rate the tank covers about ${current.fuel.projectedLapsRemaining} more laps.`,
        value: current.fuel.kgPerLap,
      });
    }
  }

  const sectorLoss = [0, 1, 2].map((i) => {
    const last = state.lastSectorTimes?.[i];
    const best = state.bestSectorTimes?.[i];
    return last > 0 && best > 0 ? round(last - best, 3) : null;
  });

  // Best laps come from SessionHistory only (valid laps). Never fall
  // back to state.bestLapTime for the player: LapData counts invalid
  // laps too, so it can show a time that never legally happened.
  const grid = (state.fieldCars ?? [])
    .map((car) => ({
      position: car.position ?? null,
      name: car.name || null,
      compound: car.visualCompound || car.actualCompound || null,
      tyreAgeLaps: car.tyreAgeLaps ?? null,
      bestLapSeconds: round(state.gridBestLapTimes?.[car.carIndex] || null, 3),
      isPlayer: car.isPlayer === true,
    }))
    .filter((car) => car.position !== null);

  return {
    available: samples.length > 0,
    sampleCount: samples.length,
    stints,
    currentStint: current,
    conclusions,
    sectorLossSeconds: sectorLoss,
    bestSectorTimes: (state.bestSectorTimes ?? []).map((t) =>
      t > 0 ? t : null
    ),
    grid: grid.length > 1 ? grid : [],
    setup: {
      available: false,
      known: {
        frontBrakeBiasPercent: num(state.frontBrakeBiasPercent),
        tractionControlCode: num(state.tractionControlCode),
        antiLockBrakesOn:
          typeof state.antiLockBrakesOn === "boolean"
            ? state.antiLockBrakesOn
            : null,
      },
      note: "Full setup packet is not parsed yet; setup advice will come from A/B stint comparison once setup snapshots are recorded.",
    },
  };
}

function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Lap times are always m:ss.mmm (Sam's rule), never decimal seconds. */
export function formatLapTime(seconds) {
  if (seconds === null || seconds === undefined || !(seconds > 0)) return "—";
  const totalMs = Math.round(seconds * 1000);
  const m = Math.floor(totalMs / 60000);
  const s = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${m}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}
