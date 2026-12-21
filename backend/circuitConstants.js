// circuitConstants.js
// Learn per-circuit constants for the quali run calculator from the
// driver's own stops instead of inventing them: pit entry/exit track
// positions, pit-lane time, garage/menu overhead, fuel burn per lap.
//
// Provenance is the point: every learned value is labelled "measured"
// with a sample count, and the calculator's answer may only sound as
// certain as its weakest term. Nothing here is seeded with made-up
// per-track numbers; unmeasured circuits fall back to the calculator's
// labelled global assumptions.
//
// The learner observes race-state snapshots (index.js subscribes it to
// the store and persists the result next to the advice log). It is
// deliberately conservative:
// - pit entry/exit positions are medians of observed transitions;
// - pit-lane seconds use the max in-lane timer seen during a stop,
//   split evenly in/out (the split is an assumption, the total is
//   measured — provenance stays "measured" for the total's halves only
//   when both entry and exit were observed);
// - garage overhead is the *minimum* observed garage stay: sitting in
//   the garage thinking is not menu time, the fastest turnaround is
//   the closest proxy for it;
// - flashback stops never teach: a stop that gets rewound is dropped.

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function measured(values, value = median(values)) {
  return { value, provenance: "measured", samples: values.length };
}

export function createCircuitConstantLearner(initial = {}) {
  // trackName -> { pitEntry: [], pitExit: [], pitLaneTotal: [],
  //                garageStays: [], fuelBurnPerLap: [] }
  const samples = structuredClone(initial?.samples ?? {});
  let prev = null;
  let stopInProgress = null; // { trackName, maxPitLaneMs, flashbackCount }
  let garageSinceMs = null;
  let lastFuel = null; // { lap, kg }

  function trackSamples(trackName) {
    if (!samples[trackName]) {
      samples[trackName] = {
        pitEntry: [],
        pitExit: [],
        pitLaneTotal: [],
        garageStays: [],
        fuelBurnPerLap: [],
      };
    }
    return samples[trackName];
  }

  function observe(state, nowMs = Date.now()) {
    if (!state?.trackName) return false;
    const track = trackSamples(state.trackName);
    let changed = false;
    const pitCode = state.pitStatusCode ?? 0;
    const prevPitCode = prev?.pitStatusCode ?? 0;
    const lapDistance = num(state.lapDistance);

    if (prevPitCode === 0 && pitCode > 0 && lapDistance !== null) {
      track.pitEntry.push(lapDistance);
      stopInProgress = {
        trackName: state.trackName,
        maxPitLaneMs: 0,
        flashbackCount: state.flashbackCount ?? 0,
      };
      changed = true;
    }
    if (stopInProgress && num(state.pitLaneTimeInLaneMs) !== null) {
      stopInProgress.maxPitLaneMs = Math.max(
        stopInProgress.maxPitLaneMs,
        state.pitLaneTimeInLaneMs
      );
    }
    if (
      stopInProgress &&
      (state.flashbackCount ?? 0) > stopInProgress.flashbackCount
    ) {
      // Rewound stop: it never happened, it teaches nothing. Also drop
      // the entry position recorded on the way in.
      track.pitEntry.pop();
      stopInProgress = null;
      changed = true;
    }
    if (prevPitCode > 0 && pitCode === 0 && stopInProgress) {
      if (lapDistance !== null) track.pitExit.push(lapDistance);
      if (stopInProgress.maxPitLaneMs > 0) {
        track.pitLaneTotal.push(stopInProgress.maxPitLaneMs / 1000);
      }
      stopInProgress = null;
      changed = true;
    }

    // Garage/menu overhead: fastest observed turnaround.
    if (state.driverStatus === 0 && prev?.driverStatus !== 0) {
      garageSinceMs = nowMs;
    }
    if (state.driverStatus !== 0 && prev?.driverStatus === 0 && garageSinceMs) {
      const staySeconds = (nowMs - garageSinceMs) / 1000;
      if (staySeconds >= 2 && staySeconds <= 180) {
        track.garageStays.push(staySeconds);
        changed = true;
      }
      garageSinceMs = null;
    }

    // Fuel burn per lap from kg deltas across a lap boundary.
    const fuelKg = num(state.fuelInTankKg);
    if (fuelKg !== null && num(state.currentLap) !== null) {
      if (
        lastFuel &&
        state.currentLap === lastFuel.lap + 1 &&
        lastFuel.kg > fuelKg
      ) {
        track.fuelBurnPerLap.push(lastFuel.kg - fuelKg);
        changed = true;
      }
      if (!lastFuel || state.currentLap !== lastFuel.lap) {
        lastFuel = { lap: state.currentLap, kg: fuelKg };
      }
    }

    prev = {
      pitStatusCode: pitCode,
      driverStatus: state.driverStatus,
      trackName: state.trackName,
    };
    return changed;
  }

  /** Constants for one circuit in calculator shape ({} = unmeasured). */
  function constantsFor(trackName) {
    const track = samples[trackName];
    if (!track) return {};
    const out = {};
    if (track.pitEntry.length) out.pitEntryDistance = measured(track.pitEntry);
    if (track.pitExit.length) out.pitExitDistance = measured(track.pitExit);
    if (track.pitLaneTotal.length) {
      const total = measured(track.pitLaneTotal);
      // Total is measured; the in/out split is even by assumption.
      out.pitLaneInSeconds = { ...total, value: total.value / 2 };
      out.pitLaneOutSeconds = { ...total, value: total.value / 2 };
    }
    if (track.garageStays.length) {
      out.garageSeconds = measured(
        track.garageStays,
        Math.min(...track.garageStays)
      );
    }
    if (track.fuelBurnPerLap.length) {
      out.fuelBurnKgPerLap = measured(track.fuelBurnPerLap);
    }
    return out;
  }

  return {
    observe,
    constantsFor,
    serialize: () => ({ samples }),
  };
}
