import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import {
  AnalysisContentView,
  ANALYSIS_PAGES,
  chartPoints,
  pageFromOffset,
} from "../components/AnalysisSheet";
import { formatLapTime } from "../utils/format";
import { StatusStripView } from "../components/dash/StatusStrip";
import { collectNodes } from "./jsxHelpers";
import type { SessionAnalysis } from "../store/useRaceStore";

const analysis: SessionAnalysis = {
  available: true,
  sampleCount: 3,
  stints: [],
  currentStint: {
    stintId: 0,
    compound: "Soft",
    startLap: 1,
    endLap: 3,
    laps: 3,
    corners: ["LF", "RF", "LR", "RR"].map((key) => ({
      key,
      label: key,
      currentWearPercent: 10,
      wearRatePerLap: 2,
      deviationFromMeanPercent: 0,
      projectedWearPercent: 30,
      projectionHorizonLaps: 10,
      projectionAssumed: true,
      lapsToFullWear: 45,
      avgSurfaceTempC: 92,
      tempInWindowPercent: 100,
    })),
    meanWearRatePerLap: 2,
    pace: {
      bestLapSeconds: 90,
      avgLapSeconds: 90.2,
      degradationSecondsPerLap: 0.1,
      consistencyStdDevSeconds: 0.05,
    },
    fuel: { kgPerLap: 1.8, fuelKgNow: 40, projectedLapsRemaining: 22 },
    ers: { avgDeployedPerLapJ: 1000000, storagePercentNow: 50 },
    lapsData: [1, 2, 3].map((lap) => ({
      lap,
      lapTimeSeconds: 90,
      wear: { LF: lap * 2, RF: lap * 2, LR: lap * 2, RR: lap * 2 },
      surfaceTempC: { LF: 92, RF: 92, LR: 92, RR: 92 },
      fuelKg: 40,
    })),
  },
  conclusions: [{ kind: "fuel-use", text: "Fuel use is 1.8 kg/lap." }],
  sectorLossSeconds: [0.1, null, 0.2],
  bestSectorTimes: [30, 30, 30],
  grid: [
    {
      position: 1,
      name: "Hamilton",
      compound: "Soft",
      tyreAgeLaps: 4,
      bestLapSeconds: 79.998,
      isPlayer: false,
    },
    {
      position: 2,
      name: "Polak",
      compound: "Medium",
      tyreAgeLaps: 6,
      bestLapSeconds: 80.5,
      isPlayer: true,
    },
  ],
  setup: {
    available: false,
    known: {
      frontBrakeBiasPercent: 56,
      tractionControlCode: null,
      antiLockBrakesOn: null,
    },
    note: "Full setup packet is not parsed yet.",
  },
};

function texts(el: unknown): string[] {
  return collectNodes(el as never)
    .filter((n: { text?: string }) => typeof n.text === "string")
    .map((n: { text: string }) => n.text);
}

describe("AnalysisSheet", () => {
  it("renders all six pages with conclusions and honest empty grid", () => {
    const el = createElement(AnalysisContentView, {
      analysis,
      page: 0,
      pageWidth: 700,
      onClose: () => {},
      onPageChange: () => {},
    });
    const all = texts(el).join(" | ");
    for (const page of ANALYSIS_PAGES) assert.ok(all.includes(page), page);
    assert.ok(all.includes("Fuel use is 1.8 kg/lap."));
    assert.ok(all.includes("Hamilton"));
    assert.ok(all.includes("1:19.998"));
    assert.ok(all.includes("Best lap"));
    assert.ok(all.includes("CLOSE"));
  });

  it("renders honest empty state without analysis", () => {
    const el = createElement(AnalysisContentView, {
      analysis: null,
      page: 0,
      pageWidth: 700,
      onClose: () => {},
      onPageChange: () => {},
    });
    assert.ok(texts(el).join(" ").includes("No analysis yet"));
  });
});

describe("ANALYSE button visibility", () => {
  const base = {
    connection: { kind: "live", label: "LIVE" } as never,
    lapText: "LAP 3",
    rainText: null,
    isCompleted: false,
    onOpenSettings: () => {},
    onOpenSummary: () => {},
    onOpenAnalysis: () => {},
  };
  it("shows in practice/garage context, hidden otherwise", () => {
    const shown = texts(
      createElement(StatusStripView, { ...base, showAnalysis: true })
    );
    assert.ok(shown.includes("ANALYSE"));
    const hidden = texts(
      createElement(StatusStripView, { ...base, showAnalysis: false })
    );
    assert.ok(!hidden.includes("ANALYSE"));
  });
});

describe("paging and indicator", () => {
  it("pageFromOffset snaps and clamps to the page range", () => {
    assert.equal(pageFromOffset(0, 700, 6), 0);
    assert.equal(pageFromOffset(699, 700, 6), 1);
    assert.equal(pageFromOffset(1400, 700, 6), 2);
    assert.equal(pageFromOffset(99999, 700, 6), 5);
    assert.equal(pageFromOffset(-50, 700, 6), 0);
    assert.equal(pageFromOffset(100, 0, 6), 0);
  });

  it("chartPoints skips nulls and stays inside the box", () => {
    const pts = chartPoints([10, null, 30], 300, 120);
    assert.equal(pts.length, 2);
    for (const p of pts) {
      assert.ok(p.x >= 0 && p.x <= 300);
      assert.ok(p.y >= 0 && p.y <= 120);
    }
    assert.deepEqual(chartPoints([null], 300, 120), []);
  });
});

describe("formatLapTime", () => {
  it("is always m:ss.mmm with rounding carry", () => {
    assert.equal(formatLapTime(79.998), "1:19.998");
    assert.equal(formatLapTime(79.9996), "1:20.000");
    assert.equal(formatLapTime(90), "1:30.000");
    assert.equal(formatLapTime(null), "--:--.---");
    assert.equal(formatLapTime(0), "--:--.---");
  });
});
