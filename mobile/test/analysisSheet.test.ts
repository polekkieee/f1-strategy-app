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
      wearThresholdPercent: 70,
      lapsToWearThreshold: 30,
      thresholdLap: 33,
      lapsToFullWear: 45,
      avgSurfaceTempC: 92,
      tempWindowC: { family: "slick", min: 85, max: 100, assumed: false },
      tempInWindowPercent: 100,
    })),
    meanWearRatePerLap: 2,
    axleWear: {
      frontRatePerLap: 2,
      rearRatePerLap: 2,
      rearToFrontRatio: 1,
      frontAvgTempC: 92,
      rearAvgTempC: 92,
    },
    tempWindowC: { family: "slick", min: 85, max: 100, assumed: false },
    pace: {
      bestLapSeconds: 90,
      avgLapSeconds: 90.2,
      degradationSecondsPerLap: 0.1,
      consistencyStdDevSeconds: 0.05,
      lapsUsed: 3,
      sectorLossSeconds: [0, null, 0.2],
      theoreticalBestSeconds: 90,
      lapsExcluded: 0,
    },
    fuel: { kgPerLap: 1.8, fuelKgNow: 40, projectedLapsRemaining: 22 },
    ers: {
      avgDeployedPerLapJ: 1923121,
      avgHarvestedPerLapJ: 2100000,
      netPerLapJ: 176879,
      storagePercentNow: 83,
    },
    lapsData: [1, 2, 3].map((lap) => ({
      lap,
      lapTimeSeconds: 90,
      wear: { LF: lap * 2, RF: lap * 2, LR: lap * 2, RR: lap * 2 },
      surfaceTempC: { LF: 92, RF: 92, LR: 92, RR: 92 },
      fuelKg: 40,
      ersStoragePercent: 83,
    })),
  },
  conclusions: [{ kind: "fuel-use", text: "Fuel use is 1.8 kg/lap." }],
  verdict: "No single tyre limit stands out.",
  sectorLossSeconds: [0, null, 0.2],
  bestSectorTimes: [30, 30, 30],
  theoreticalBestSeconds: 90,
  grid: [
    {
      position: 1,
      name: "Hamilton",
      compound: "Soft",
      tyreAgeLaps: 4,
      bestLapSeconds: 79.998,
      gapToLeaderSeconds: 0,
      isPlayer: false,
    },
    {
      position: 2,
      name: "Polak",
      compound: "Medium",
      tyreAgeLaps: 6,
      bestLapSeconds: 80.5,
      gapToLeaderSeconds: 0.502,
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
    balanceProxy: {
      rearToFrontWearRatio: 1,
      frontAvgTempC: 92,
      rearAvgTempC: 92,
      text: "Balance proxy: front and rear wear are in the same range.",
    },
    note: "Known settings only; advice comes from comparing your own stints A/B.",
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
    assert.deepEqual([...ANALYSIS_PAGES], [
      "Grid",
      "Overview",
      "Tyres",
      "Pace",
      "Fuel & ERS",
      "Setup",
    ]);
    assert.ok(all.includes("MONITOR"));
    assert.ok(!all.includes("ANALYSIS"));
    assert.ok(all.includes("Fuel use is 1.8 kg/lap."));
    assert.ok(all.includes("Hamilton"));
    assert.ok(all.includes("1:19.998"));
    assert.ok(all.includes("Best lap"));
    assert.ok(all.includes("No single tyre limit stands out."));
    assert.ok(all.includes("Polak (YOU)"));
    assert.ok(all.includes("+0.502"));
    assert.ok(all.includes("S1 best"));
    assert.ok(all.includes("Theoretical best 1:30.000"));
    assert.ok(all.includes("1.92 MJ/lap"));
    assert.ok(!all.includes("1923121"));
    assert.ok(!all.includes("sampled laps"));
    assert.ok(!all.includes("assumed horizon"));
    assert.ok(all.includes("CLOSE"));
  });


  it("stint selector + session view, only P1 is grid leader", () => {
    const two = structuredClone(analysis) as never as Record<string, any>;
    const s1 = structuredClone(two.currentStint);
    s1.compound = "Medium"; s1.startLap = 1; s1.endLap = 10; s1.laps = 10;
    s1.verdict = "Stint one verdict.";
    const s2 = structuredClone(two.currentStint);
    s2.stintId = 1; s2.compound = "Soft"; s2.startLap = 11; s2.endLap = 17; s2.laps = 7;
    s2.pace.excludedLaps = [{ lap: 11, kind: "out" }];
    two.stints = [s1, s2];
    two.currentStint = s2;
    two.session = { ...structuredClone(s2), startLap: 1, endLap: 17, laps: 17, stintCount: 2,
      verdict: "Stint 1 (Medium laps 1–10): avg 1:21.000. Stint 2 (Soft laps 11–17): avg 1:20.500.",
      conclusions: [{ kind: "stint-comparison", text: "comparison" }],
      stintSummaries: [
        { index: 1, compound: "Medium", startLap: 1, endLap: 10, laps: 10, bestLapSeconds: 80.5, avgLapSeconds: 81, degradationSecondsPerLap: 0.1, endWearPercent: { LF: 40, RF: 40, LR: 55, RR: 55 } },
        { index: 2, compound: "Soft", startLap: 11, endLap: 17, laps: 7, bestLapSeconds: 79.864, avgLapSeconds: 80.5, degradationSecondsPerLap: 0.284, endWearPercent: { LF: 30, RF: 30, LR: 45, RR: 45 } },
      ] };
    two.grid = [
      { position: 1, name: "Leclerc", compound: "Hard", tyreAgeLaps: 8, bestLapSeconds: 80.601, gapToLeaderSeconds: 0 },
      { position: 2, name: "Verstappen", compound: "Soft", tyreAgeLaps: 8, bestLapSeconds: 79.864, gapToLeaderSeconds: 2.431, isPlayer: true },
      { position: 4, name: "Norris", compound: "Medium", tyreAgeLaps: 8, bestLapSeconds: 79.648, gapToLeaderSeconds: 5.77 },
    ];
    const sessionEl = createElement(AnalysisContentView, {
      analysis: two as never, page: 1, pageWidth: 700, onClose: () => {}, onPageChange: () => {},
    });
    const all = texts(sessionEl).join(" | ");
    assert.ok(all.includes("Session · 2 stints"));
    assert.ok(all.includes("Stint 1 · Medium · laps 1–10"));
    assert.ok(all.includes("Stint 2 · Soft · laps 11–17"));
    assert.ok(all.includes("Session laps 1–17"));
    assert.equal((all.match(/leader/g) ?? []).length, 1);
    assert.ok(all.includes("+2.431") && all.includes("+5.770"));
    const stintEl = createElement(AnalysisContentView, {
      analysis: two as never, selectedView: "0", page: 1, pageWidth: 700,
      onClose: () => {}, onPageChange: () => {},
    });
    assert.ok(texts(stintEl).join(" | ").includes("Stint one verdict."));
  });

  it("renders old-shape payload without tempWindowC (version skew, Sam rig crash 2026-12-28)", () => {
    const old = structuredClone(analysis) as never as Record<string, any>;
    delete old.currentStint.tempWindowC;
    for (const c of old.currentStint.corners) {
      delete c.tempWindowC;
      delete c.lapsToWearThreshold;
      delete c.wearThresholdPercent;
    }
    delete old.verdict;
    delete old.theoreticalBestSeconds;
    delete old.currentStint.pace.lapsUsed;
    delete old.currentStint.pace.lapsExcluded;
    delete old.currentStint.ers.avgHarvestedPerLapJ;
    delete old.currentStint.ers.netPerLapJ;
    for (const car of old.grid) delete car.gapToLeaderSeconds;
    const el = createElement(AnalysisContentView, {
      analysis: old as never,
      page: 1,
      pageWidth: 700,
      onClose: () => {},
      onPageChange: () => {},
    });
    const all = texts(el).join(" | ");
    assert.ok(all.includes("Tyres"));
    assert.ok(!all.includes("temp window"));
    assert.ok(all.includes("wear countdown to 70%"));
  });

  it("renders empty series and single-lap stint without crashing", () => {
    const emptySeries = structuredClone(analysis) as never as Record<string, any>;
    emptySeries.currentStint.lapsData = [];
    emptySeries.currentStint.corners = [];
    emptySeries.grid = [];
    const single = structuredClone(analysis) as never as Record<string, any>;
    single.currentStint.lapsData = single.currentStint.lapsData.slice(0, 1);
    single.currentStint.laps = 1;
    for (const payload of [emptySeries, single]) {
      const el = createElement(AnalysisContentView, {
        analysis: payload as never,
        page: 0,
        pageWidth: 700,
        onClose: () => {},
        onPageChange: () => {},
      });
      assert.ok(texts(el).join(" ").includes("Overview"));
    }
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

describe("MONITOR button visibility", () => {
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
    assert.ok(shown.includes("MONITOR"));
    const hidden = texts(
      createElement(StatusStripView, { ...base, showAnalysis: false })
    );
    assert.ok(!hidden.includes("MONITOR"));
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

  it("chartPoints honours a shared domain across series", () => {
    // Sam's Inter stint: fronts end at 17%, rears at 46%. On a shared
    // 3-46 domain the front line must end well below the rear line,
    // not normalised up to the same height.
    const domain = { min: 3, max: 46 };
    const fronts = chartPoints([3, 17], 300, 120, false, domain);
    const rears = chartPoints([3, 46], 300, 120, false, domain);
    assert.ok(fronts[1].y > rears[1].y + 40);
    assert.equal(fronts[0].y, rears[0].y);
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
