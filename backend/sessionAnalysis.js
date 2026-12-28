// sessionAnalysis.js — deterministic stint/session analysis (v1).
//
// The engineer analysis layer: per-lap samples are collected from the
// telemetry state the backend already maintains, grouped into stints,
// and reduced to facts with numbers (wear rates, projections, pace
// degradation, fuel use). No AI here: dash, analysis sheet and the
// future voice engineer all read these same fact blocks, so they can
// never disagree. Unknown stays null, never a fake zero.

export const ANALYSIS_CONFIG = {
  // Surface-temp windows per compound family. Slicks keep the window
  // the dash already uses for its green dot. Inter/Wet windows are
  // ASSUMED broad bands (labelled wherever shown, calibrate from rig
  // data): judging Inters by the slick 85-100C window flags normal
  // wet-running front temps (~60C) as a problem that is not one.
  tempWindowsC: {
    // Calibrated to game surface temps (rig 2026-12-28: Hard stint
    // avg 65-66C all corners, Inter rears 91-98C): the real-world
    // 85-100C slick window flagged every normal game lap as cold.
    slick: { min: 60, max: 105, assumed: true },
    inter: { min: 55, max: 100, assumed: true },
    wet: { min: 45, max: 85, assumed: true },
  },
  // Axle wear ratio (faster axle / slower axle) worth a conclusion.
  axleWearCalloutRatio: 1.5,
  // A single corner is only called out when it wears this much
  // faster than its axle mate (and by a material absolute margin);
  // comparing to the four-corner mean invents single-corner
  // problems when really one whole axle is the limit.
  cornerOutlierPercent: 25,
  cornerOutlierMinRateGapPerLap: 0.5,
  // Wear level projections count down to (assumed cliff reference).
  wearThresholdPercent: 70,
  // Pace laps slower than median + this are outliers (out/in laps,
  // traffic, mistakes) and leave degradation/consistency.
  paceOutlierMarginSeconds: 1.5,
  maxSamples: 120,
};

export function compoundFamily(compound) {
  const c = String(compound ?? "").toLowerCase();
  if (c.includes("inter")) return "inter";
  if (c.includes("wet")) return "wet";
  return "slick";
}
export function tempWindowFor(compound) {
  const family = compoundFamily(compound);
  return { family, ...ANALYSIS_CONFIG.tempWindowsC[family] };
}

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
        car.gapToLeaderSeconds ?? null,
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
    // A stint splits only on evidence of a tyre change. Pit-lane or
    // garage presence alone (formation lap, drive-through, start
    // procedure) split Sam's lap 1 into a fake 1-lap stint.
    const wearDropped = CORNERS.some(
      (c) => num(state[c.wear]) !== null && prev?.wear[c.key] !== null &&
        prev?.wear[c.key] !== undefined && state[c.wear] < prev.wear[c.key] - 2
    );
    const ageDropped =
      num(state.tireAgeLaps) !== null && prev?.tyreAgeLaps !== null &&
      prev?.tyreAgeLaps !== undefined && state.tireAgeLaps < prev.tyreAgeLaps;
    const compoundChanged =
      compound && prev?.compound && compound !== prev.compound;
    const newStint =
      prev &&
      ((book.pitSeenSinceSample || book.garageSeenSinceSample) &&
        (wearDropped || ageDropped || compoundChanged) ||
        (compoundChanged && ageDropped));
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
      pitLap: book.pitSeenSinceSample === true,
      garageLap: book.garageSeenSinceSample === true,
      ersHarvestedThisLapJ:
        num(state.ersHarvestedMgukJ) !== null ||
        num(state.ersHarvestedMguhJ) !== null
          ? (num(state.ersHarvestedMgukJ) ?? 0) +
            (num(state.ersHarvestedMguhJ) ?? 0)
          : null,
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

// Lap kinds that never represent pace: out lap (first lap on a set
// after a stop/garage), in/pit lap (pit visit during the lap), and
// the race start lap. Excluded explicitly from every pace stat —
// before this they only left degradation/consistency/avg via the
// first-lap rule + median outlier luck, and an in-lap could stay in.
export function lapKind(sample, indexInStint, stintId) {
  if (sample.pitLap) return "in";
  if (indexInStint === 0 && stintId > 0) return "out";
  if (indexInStint === 0 && sample.lap <= 1) return "start";
  if (sample.garageLap) return "out";
  return "flying";
}

// Sector samples can mix laps (sampled at lap completion, S1/S2 may
// already be the next lap): only trust sectors summing to the lap.
function validSectors(sample) {
  const secs = sample.sectorTimes ?? [];
  if (secs.length < 3 || secs.some((t) => !(t > 0))) return null;
  return Math.abs(secs[0] + secs[1] + secs[2] - sample.lapTimeSeconds) <= 0.5
    ? secs : null;
}
function sectorLossFor(paceUsed) {
  const last = paceUsed.at(-1);
  return [0, 1, 2].map((i) => {
    const best = Math.min(
      ...paceUsed.map((s) => validSectors(s)?.[i]).filter((v) => v > 0),
      Infinity
    );
    const cur = last ? validSectors(last)?.[i] : null;
    return cur > 0 && Number.isFinite(best) ? round(cur - best, 3) : null;
  });
}
function theoreticalBestFor(paceUsed) {
  const bests = [0, 1, 2].map((i) =>
    Math.min(...paceUsed.map((s) => validSectors(s)?.[i]).filter((v) => v > 0), Infinity)
  );
  return bests.every(Number.isFinite) ? round(bests[0] + bests[1] + bests[2], 3) : null;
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
    const window = tempWindowFor(last.compound);
    const threshold = ANALYSIS_CONFIG.wearThresholdPercent;
    return {
      key: c.key,
      label: c.label,
      currentWearPercent: round(currentWear, 1),
      wearRatePerLap: round(rate, 2),
      deviationFromMeanPercent: null, // filled below
      // Countdown to a wear threshold at the current rate — the
      // actionable form of a projection. 0 means already past it.
      wearThresholdPercent: threshold,
      lapsToWearThreshold:
        rate !== null && rate > 0 && currentWear !== null
          ? round(Math.max(0, (threshold - currentWear) / rate), 1)
          : null,
      thresholdLap:
        rate !== null && rate > 0 && currentWear !== null
          ? round(last.lap + Math.max(0, (threshold - currentWear) / rate), 1)
          : null,
      lapsToFullWear:
        rate !== null && rate > 0 && currentWear !== null
          ? round((100 - currentWear) / rate, 1)
          : null,
      avgSurfaceTempC: round(mean(temps), 0),
      tempWindowC: window,
      tempInWindowPercent: temps.length
        ? round(
            (temps.filter((t) => t >= window.min && t <= window.max).length /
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
  // Representative laps only for degradation/consistency: the first
  // lap of a stint (out lap / cold tyres) and laps far off the median
  // (traffic, mistakes, in laps) would otherwise invent a pace trend.
  // Sign convention: degradation + = getting slower per lap.
  const sortedTimes = [...lapTimes].sort((a, b) => a - b);
  const medianLap = sortedTimes.length
    ? sortedTimes[Math.floor(sortedTimes.length / 2)]
    : null;
  const kinds = samples.map((s, i) => lapKind(s, i, s.stintId ?? first.stintId ?? 0));
  const flying = samples.filter((s, i) => kinds[i] === "flying" && s.lapTimeSeconds > 0);
  const paceSamples = flying.filter(
    (s) =>
      medianLap !== null &&
      s.lapTimeSeconds <= medianLap + ANALYSIS_CONFIG.paceOutlierMarginSeconds
  );
  const paceUsed = paceSamples.length >= 2 ? paceSamples : flying;
  const paceSlope = slope(paceUsed.map((s) => ({ x: s.lap, y: s.lapTimeSeconds })));
  const avgLap = mean(paceUsed.map((s) => s.lapTimeSeconds));
  const consistency =
    paceUsed.length > 1 && avgLap
      ? round(
          Math.sqrt(mean(paceUsed.map((s) => (s.lapTimeSeconds - avgLap) ** 2))),
          3
        )
      : null;
  const axleRate = (keys) =>
    mean(corners.filter((c) => keys.includes(c.key)).map((c) => c.wearRatePerLap).filter((r) => r !== null));
  const frontWearRate = axleRate(["LF", "RF"]);
  const rearWearRate = axleRate(["LR", "RR"]);
  const axleTemp = (keys) =>
    mean(corners.filter((c) => keys.includes(c.key)).map((c) => c.avgSurfaceTempC).filter((t) => t !== null));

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
    axleWear: {
      frontRatePerLap: round(frontWearRate, 2),
      rearRatePerLap: round(rearWearRate, 2),
      // >1: rears wear faster; <1: fronts wear faster.
      rearToFrontRatio:
        frontWearRate > 0 && rearWearRate !== null
          ? round(rearWearRate / frontWearRate, 2)
          : null,
      frontAvgTempC: round(axleTemp(["LF", "RF"]), 0),
      rearAvgTempC: round(axleTemp(["LR", "RR"]), 0),
    },
    tempWindowC: tempWindowFor(last.compound),
    pace: {
      // Best lap is a fact over all laps (an out/in lap is never the
      // fastest); avg/degradation/consistency use representative laps.
      bestLapSeconds: lapTimes.length ? round(Math.min(...lapTimes), 3) : null,
      avgLapSeconds: round(avgLap, 3),
      degradationSecondsPerLap: round(paceSlope, 3),
      consistencyStdDevSeconds: consistency,
      lapsUsed: paceUsed.length,
      lapsExcluded: samples.length - paceUsed.length,
      excludedLaps: samples
        .map((s, i) => ({ lap: s.lap, kind: kinds[i] }))
        .filter((l, i) => !paceUsed.includes(samples[i])),
      sectorLossSeconds: sectorLossFor(paceUsed),
      theoreticalBestSeconds: theoreticalBestFor(paceUsed),
    },
    fuel: {
      kgPerLap: round(fuelRate, 2),
      fuelKgNow: round(last.fuelKg, 1),
      projectedLapsRemaining:
        fuelRate && fuelRate > 0 && last.fuelKg !== null
          ? round(last.fuelKg / fuelRate, 1)
          : round(last.fuelRemainingLaps, 1),
    },
    ers: (() => {
      const deployed = mean(
        samples.map((s) => s.ersDeployedThisLapJ).filter((v) => v !== null)
      );
      const rawHarvested = mean(
        samples.map((s) => s.ersHarvestedThisLapJ).filter((v) => v !== null)
      );
      // Raw MGUK+MGUH harvest double-counts in game data (4.33MJ/lap
      // claimed while storage fell 71->46%). Storage delta is ground
      // truth for net; harvest is implied = deploy + net, floored 0.
      const storageDeltaPerLap =
        first.ersStorageJ !== null && last.ersStorageJ !== null && lapSpan > 0
          ? (last.ersStorageJ - first.ersStorageJ) / lapSpan : null;
      const net = storageDeltaPerLap ??
        (deployed !== null && rawHarvested !== null
          ? Math.min(rawHarvested, 2_500_000) - deployed : null);
      const harvested = deployed !== null && net !== null
        ? Math.max(0, deployed + net)
        : rawHarvested !== null ? Math.min(rawHarvested, 2_500_000) : null;
      return {
        avgDeployedPerLapJ: round(deployed, 0),
        avgHarvestedPerLapJ: round(harvested, 0),
        netPerLapJ: round(net, 0),
        netSource: storageDeltaPerLap !== null ? "storage-delta" : "capped-raw-harvest",
        storagePercentNow:
          last.ersStorageJ !== null
            ? round((last.ersStorageJ / 4_000_000) * 100, 0)
            : null,
      };
    })(),
    lapsData: samples.map((s, i) => ({
      lap: s.lap,
      stintId: s.stintId ?? first.stintId ?? 0,
      kind: kinds[i],
      excludedFromPace: !paceUsed.includes(s),
      lapTimeSeconds: s.lapTimeSeconds,
      wear: s.wear,
      surfaceTempC: s.surfaceTempC,
      fuelKg: s.fuelKg,
      ersStoragePercent:
        s.ersStorageJ !== null ? round((s.ersStorageJ / 4_000_000) * 100, 1) : null,
    })),
  };
}

function conclusionsFor(current, isCurrent = true) {
const conclusions = [];
let verdict = null;
if (!current || current.laps < 2) {
  conclusions.push({
    kind: "insufficient-data",
    text: "Not enough completed laps yet for a stint analysis. Drive a few laps and come back in.",
  });
} else {
  // Axle first: when one whole axle is the limit, say that. A
  // single corner is only named when it truly out-wears its mate.
  const ratio = current.axleWear.rearToFrontRatio;
  const fasterAxle =
    ratio !== null && ratio >= ANALYSIS_CONFIG.axleWearCalloutRatio
      ? { name: "Rear", other: "fronts", factor: ratio, rate: current.axleWear.rearRatePerLap }
      : ratio !== null && ratio <= 1 / ANALYSIS_CONFIG.axleWearCalloutRatio
        ? { name: "Front", other: "rears", factor: round(1 / ratio, 2), rate: current.axleWear.frontRatePerLap }
        : null;
  if (fasterAxle) {
    conclusions.push({
      kind: "tyre-wear-axle",
      text: `${fasterAxle.name} tyres wear ${fasterAxle.factor}× as fast as the ${fasterAxle.other} (${fasterAxle.rate}%/lap on that axle).`,
      value: fasterAxle.factor,
    });
  }
  const mates = { LF: "RF", RF: "LF", LR: "RR", RR: "LR" };
  const outlier = current.corners
    .map((c) => {
      const mate = current.corners.find((m) => m.key === mates[c.key]);
      if (!mate || c.wearRatePerLap === null || !(mate.wearRatePerLap > 0)) return null;
      const pct = ((c.wearRatePerLap - mate.wearRatePerLap) / mate.wearRatePerLap) * 100;
      return pct >= ANALYSIS_CONFIG.cornerOutlierPercent &&
        c.wearRatePerLap - mate.wearRatePerLap >= ANALYSIS_CONFIG.cornerOutlierMinRateGapPerLap
        ? { corner: c, mate, pct: round(pct, 0) }
        : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.pct - a.pct)[0];
  if (outlier) {
    conclusions.push({
      kind: "tyre-wear-corner-outlier",
      corner: outlier.corner.key,
      text: `${cap(outlier.corner.label)} wears ${outlier.pct}% faster than ${outlier.mate.label} (${outlier.corner.wearRatePerLap}%/lap vs ${outlier.mate.wearRatePerLap}%/lap).`,
      value: outlier.pct,
    });
  }
  const window = current.tempWindowC;
  const coldCorners = current.corners.filter(
    (c) => c.tempInWindowPercent !== null && c.tempInWindowPercent < 50
  );
  if (coldCorners.length > 0) {
    const worst = Math.min(...coldCorners.map((c) => c.tempInWindowPercent));
    const assumed = window.assumed ? " (assumed window)" : "";
    conclusions.push({
      kind: "tyre-temp-window",
      text:
        coldCorners.length === 1
          ? `${cap(coldCorners[0].label)} surface temp was in the ${window.min}–${window.max}°C ${window.family} window${assumed} only ${coldCorners[0].tempInWindowPercent}% of laps (avg ${coldCorners[0].avgSurfaceTempC}°C).`
          : `${coldCorners.length} corners spent most laps outside the ${window.min}–${window.max}°C ${window.family} surface-temp window${assumed} (lowest in-window share ${worst}%).`,
      value: worst,
    });
  }
  const deg = current.pace.degradationSecondsPerLap;
  if (deg !== null && conclusions.length < 3) {
    const used = `${current.pace.lapsUsed} representative laps`;
    conclusions.push({
      kind: "pace-degradation",
      text:
        deg > 0.02
          ? `Pace is slowing by +${deg}s per lap over ${used} (best ${formatLapTime(current.pace.bestLapSeconds)}, avg ${formatLapTime(current.pace.avgLapSeconds)}).`
          : deg < -0.02
            ? `Pace is improving by ${Math.abs(deg)}s per lap over ${used} — fuel burn-off / track evolution, not tyre gain (best ${formatLapTime(current.pace.bestLapSeconds)}).`
            : `Pace is stable (${deg >= 0 ? "+" : ""}${deg}s per lap over ${used}, best ${formatLapTime(current.pace.bestLapSeconds)}).`,
      value: deg,
    });
  }
  if (current.fuel.kgPerLap !== null && conclusions.length < 3) {
    conclusions.push({
      kind: "fuel-use",
      text: `Fuel use is ${current.fuel.kgPerLap} kg/lap; at this rate the tank covers about ${current.fuel.projectedLapsRemaining} more laps.`,
      value: current.fuel.kgPerLap,
    });
  }
  // One engineer verdict: what limits the stint and what it means.
  const limiting = current.corners
    .filter((c) => c.lapsToWearThreshold !== null)
    .sort((a, b) => a.lapsToWearThreshold - b.lapsToWearThreshold)[0];
  if (fasterAxle && limiting) {
    verdict = `${fasterAxle.name} tyres are the limit: that axle wears ${fasterAxle.factor}× the ${fasterAxle.other} and reaches ${ANALYSIS_CONFIG.wearThresholdPercent}% wear in about ${limiting.lapsToWearThreshold} laps at this rate. Plan the stint around that axle, not the average corner.`;
  } else if (deg !== null && deg > 0.05) {
    verdict = `Pace drop is the story: +${deg}s per lap on representative laps. Shorter stints or a harder compound will beat nursing this set.`;
  } else if (isCurrent && current.fuel.projectedLapsRemaining !== null) {
    const n = current.fuel.projectedLapsRemaining;
    verdict = `No single tyre limit stands out. Fuel covers about ${n} more ${n === 1 ? "lap" : "laps"} at ${current.fuel.kgPerLap} kg/lap; keep the stint plan and watch the next run.`;
  }
}

  return { conclusions: conclusions.slice(0, 3), verdict };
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

  const { conclusions, verdict } = conclusionsFor(current);
  stints.forEach((stint, i) => Object.assign(stint, conclusionsFor(stint, i === stints.length - 1)));

  const sectorLoss = [0, 1, 2].map((i) => {
    const last = state.lastSectorTimes?.[i];
    const best = state.bestSectorTimes?.[i];
    return last > 0 && best > 0 ? round(last - best, 3) : null;
  });

  const bestSectors = (state.bestSectorTimes ?? []).map((t) => (t > 0 ? t : null));
  const rawTheoretical =
    bestSectors.length >= 3 && bestSectors.every((t) => t !== null)
      ? round(bestSectors[0] + bestSectors[1] + bestSectors[2], 3)
      : null;
  const sessionBest = samples.length
    ? Math.min(...samples.map((s) => s.lapTimeSeconds).filter((t) => t > 0), Infinity)
    : null;
  const theoreticalBestSeconds =
    rawTheoretical !== null && sessionBest !== null &&
    rawTheoretical >= sessionBest - 1 ? rawTheoretical : null;

  // Best laps come from SessionHistory only (valid laps). Never fall
  // back to state.bestLapTime for the player: LapData counts invalid
  // laps too, so it can show a time that never legally happened.
  const grid = (state.fieldCars ?? [])
    .map((car) => ({
      carIndex: car.carIndex ?? null,
      position: car.position ?? null,
      name: car.name || null,
      compound: car.visualCompound || car.actualCompound || null,
      tyreAgeLaps: car.tyreAgeLaps ?? null,
      bestLapSeconds: round(state.gridBestLapTimes?.[car.carIndex] || null, 3),
      isPlayer: car.isPlayer === true,
    }))
    .filter((car) => car.position !== null);
  // GAP semantics per session family. Race: the real race gap to
  // the leader from LapData delta (best-lap delta is meaningless —
  // P4 can hold fastest lap, which made P1-P4 all read "leader").
  // Quali/practice: delta to P1's best time. Only P1 is "leader".
  const isRace = state.sessionProfile?.family === "race";
  const leaderBest = grid.find((car) => car.position === 1)?.bestLapSeconds ?? null;
  const rawByIndex = new Map((state.fieldCars ?? []).map((c) => [c.carIndex, c]));
  for (const car of grid) {
    if (car.position === 1) { car.gapToLeaderSeconds = 0; continue; }
    car.gapToLeaderSeconds = isRace
      ? round(num(rawByIndex.get(car.carIndex)?.gapToLeaderSeconds), 3)
      : leaderBest !== null && car.bestLapSeconds !== null
        ? round(Math.max(0, car.bestLapSeconds - leaderBest), 3)
        : null;
  }


  // Whole-session aggregate: every stint retained, pace over all
  // representative laps, stint comparison as the verdict.
  const session = (() => {
    if (!samples.length) return null;
    const all = analyseStint(
      samples.map((s) => ({ ...s })),
      totalLaps
    );
    // analyseStint kinds use index in the full list; recompute kinds
    // per stint so out laps after a stop stay excluded in session pace.
    const perStintKinds = new Map();
    for (const stint of stints)
      for (const l of stint.lapsData) perStintKinds.set(l.lap, l.kind);
    const flyingAll = samples.filter(
      (s) => perStintKinds.get(s.lap) === "flying" && s.lapTimeSeconds > 0
    );
    const sorted = [...flyingAll.map((s) => s.lapTimeSeconds)].sort((a, b) => a - b);
    const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
    const used = flyingAll.filter(
      (s) => median === null || s.lapTimeSeconds <= median + ANALYSIS_CONFIG.paceOutlierMarginSeconds
    );
    const usedSet = new Set(used.map((s) => s.lap));
    const fuelUsedKg = samples.reduce((sum, s, i) => {
      const prev = samples[i - 1];
      return prev && prev.fuelKg !== null && s.fuelKg !== null && prev.fuelKg > s.fuelKg
        ? sum + (prev.fuelKg - s.fuelKg) : sum;
    }, 0);
    const summaries = stints.map((stint, i) => ({
      index: i + 1,
      stintId: stint.stintId,
      compound: stint.compound,
      startLap: stint.startLap,
      endLap: stint.endLap,
      laps: stint.laps,
      bestLapSeconds: stint.pace.bestLapSeconds,
      avgLapSeconds: stint.pace.avgLapSeconds,
      degradationSecondsPerLap: stint.pace.degradationSecondsPerLap,
      endWearPercent: Object.fromEntries(
        stint.corners.map((c) => [c.key, c.currentWearPercent])
      ),
      verdict: stint.verdict ?? null,
    }));
    const cmp = summaries.length > 1
      ? summaries.map((s) => `Stint ${s.index} (${s.compound ?? "?"} laps ${s.startLap}–${s.endLap}): avg ${formatLapTime(s.avgLapSeconds)}, best ${formatLapTime(s.bestLapSeconds)}, degradation ${s.degradationSecondsPerLap !== null ? `${s.degradationSecondsPerLap >= 0 ? "+" : ""}${s.degradationSecondsPerLap}s/lap` : "—"}`).join(". ") + "."
      : current?.verdict ?? null;
    return {
      laps: samples.length,
      stintCount: stints.length,
      startLap: samples[0].lap,
      endLap: samples.at(-1).lap,
      compound: null,
      corners: current?.corners ?? [],
      tempWindowC: current?.tempWindowC ?? null,
      axleWear: current?.axleWear ?? null,
      pace: {
        bestLapSeconds: used.length ? round(Math.min(...used.map((s) => s.lapTimeSeconds)), 3) : null,
        avgLapSeconds: round(mean(used.map((s) => s.lapTimeSeconds)), 3),
        degradationSecondsPerLap: round(slope(used.map((s) => ({ x: s.lap, y: s.lapTimeSeconds }))), 3),
        consistencyStdDevSeconds: used.length > 1 ? round(Math.sqrt(mean(used.map((s) => (s.lapTimeSeconds - mean(used.map((u) => u.lapTimeSeconds))) ** 2))), 3) : null,
        lapsUsed: used.length,
        lapsExcluded: samples.length - used.length,
        excludedLaps: samples.filter((s) => !usedSet.has(s.lap)).map((s) => ({ lap: s.lap, kind: perStintKinds.get(s.lap) ?? "outlier" })),
        sectorLossSeconds: sectorLossFor(used),
        theoreticalBestSeconds: theoreticalBestFor(used),
      },
      fuel: {
        kgPerLap: all.fuel.kgPerLap,
        fuelKgNow: all.fuel.fuelKgNow,
        projectedLapsRemaining: all.fuel.projectedLapsRemaining,
        totalUsedKg: round(fuelUsedKg, 1),
      },
      ers: all.ers,
      lapsData: samples.map((s) => ({
        lap: s.lap,
        stintId: s.stintId ?? 0,
        kind: perStintKinds.get(s.lap) ?? "flying",
        excludedFromPace: !usedSet.has(s.lap),
        lapTimeSeconds: s.lapTimeSeconds,
        wear: s.wear,
        surfaceTempC: s.surfaceTempC,
        fuelKg: s.fuelKg,
        ersStoragePercent: s.ersStorageJ !== null ? round((s.ersStorageJ / 4_000_000) * 100, 1) : null,
      })),
      stintSummaries: summaries,
      conclusions: summaries.length > 1 ? [] : conclusions,
      verdict: cmp,
    };
  })();

  return {
    available: samples.length > 0,
    sampleCount: samples.length,
    stints,
    currentStint: current,
    session,
    conclusions: conclusions.slice(0, 3),
    verdict,
    sectorLossSeconds: sectorLoss,
    bestSectorTimes: bestSectors,
    theoreticalBestSeconds,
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
      balanceProxy: current
        ? {
            rearToFrontWearRatio: current.axleWear.rearToFrontRatio,
            frontAvgTempC: current.axleWear.frontAvgTempC,
            rearAvgTempC: current.axleWear.rearAvgTempC,
            text:
              current.axleWear.rearToFrontRatio !== null &&
              current.axleWear.rearToFrontRatio >= ANALYSIS_CONFIG.axleWearCalloutRatio
                ? `Balance proxy: rears wear ${current.axleWear.rearToFrontRatio}× the fronts (fronts avg ${current.axleWear.frontAvgTempC}°C, rears ${current.axleWear.rearAvgTempC}°C) — the rear axle is doing the work. Change one thing, drive a stint, and compare A/B.`
                : current.axleWear.rearToFrontRatio !== null &&
                    current.axleWear.rearToFrontRatio <= 1 / ANALYSIS_CONFIG.axleWearCalloutRatio
                  ? `Balance proxy: fronts wear faster than rears (fronts avg ${current.axleWear.frontAvgTempC}°C, rears ${current.axleWear.rearAvgTempC}°C) — the front axle is the limit. Change one thing, drive a stint, and compare A/B.`
                  : (() => {
                      const mates = { LF: "RF", RF: "LF", LR: "RR", RR: "LR" };
                      const out = current.corners.map((c) => {
                        const mate = current.corners.find((m) => m.key === mates[c.key]);
                        return mate?.wearRatePerLap > 0 && c.wearRatePerLap !== null
                          ? { c, mate, pct: Math.round(((c.wearRatePerLap - mate.wearRatePerLap) / mate.wearRatePerLap) * 100) } : null;
                      }).filter((x) => x && x.pct >= ANALYSIS_CONFIG.cornerOutlierPercent).sort((a,b)=>b.pct-a.pct)[0];
                      return out
                        ? `Balance proxy: axles are balanced, but ${out.c.label} wears ${out.pct}% faster than ${out.mate.label} — same fact as the overview. Change one thing, drive a stint, and compare A/B.`
                        : "Balance proxy: front and rear wear are in the same range. Change one thing, drive a stint, and the engineer compares wear, temps and sectors A/B.";
                    })(),
          }
        : null,
      note: "Known settings only; advice comes from comparing your own stints A/B.",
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
