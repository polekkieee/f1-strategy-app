import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { palette } from "../ui/theme";
import { buildDashData, type DashRaceInput } from "../utils/dashData";
import {
  collectNodes,
  countTabularNums,
  findPressables,
  findTexts,
  hasStyleProperty,
  styleObjects,
} from "./jsxHelpers";

const NOW = 1_700_000_000_000;

function race(overrides: Partial<DashRaceInput> = {}): DashRaceInput {
  return {
    timestamp: 1,
    sessionStatus: "active",
    trackName: "Spa",
    sessionType: "Race",
    totalLaps: 44,
    pitStopWindowIdealLap: 24,
    pitStatus: "",
    numPitStopsTaken: 1,
    weather: "Clear",
    weatherForecast: [],
    forecastAccuracy: "",
    safetyCarStatus: "No Safety Car",
    currentLap: 14,
    playerPosition: 3,
    gapAhead: 2.34,
    carAheadLastLapTime: 106.2,
    gapBehind: 1.02,
    carBehindLastLapTime: 106.8,
    lastLapTime: 107.423,
    lapTimeHistory: [108, 108.1, 107.9, 107.5, 107.4, 107.423],
    bestLapTime: 107,
    carAheadActualTyreCompound: "C3",
    carAheadVisualTyreCompound: "Hard",
    carAheadTireCompound: "Hard",
    carAheadTireAgeLaps: 18,
    carBehindActualTyreCompound: "C4",
    carBehindVisualTyreCompound: "Medium",
    carBehindTireCompound: "Medium",
    carBehindTireAgeLaps: 12,
    actualTyreCompound: "C4",
    visualTyreCompound: "Medium",
    tireCompound: "Medium",
    tireWearLF: 20,
    tireWearRF: 22,
    tireWearLR: 30,
    tireWearRR: 33,
    tyreSurfaceTempLF: 90,
    tyreSurfaceTempRF: 92,
    tyreSurfaceTempLR: 95,
    tyreSurfaceTempRR: 97,
    tyreInnerTempLF: 85,
    tyreInnerTempRF: 86,
    tyreInnerTempLR: 88,
    tyreInnerTempRR: 89,
    tireAgeLaps: 14,
    ersStorage: 2_000_000,
    fuelRemainingLaps: 0.8,
    carDamage: [],
    playerPenalties: [],
    totalPenaltySeconds: 0,
    availableTires: [],
    isConnected: true,
    lastUpdateMs: NOW,
    ...overrides,
  };
}

const strategy = {
  plan: {
    lapToBox: 18,
    newTires: "hard",
    explanation: "Undercut the car ahead",
    confidence: "high" as const,
    generatedAtLap: 14,
    generatedAt: NOW,
  },
  status: "idle" as const,
  error: null,
  cooldownUntil: 0,
};

async function dashNode(
  overrides: Partial<DashRaceInput> = {},
  view: { compact?: boolean; portrait?: boolean } = {}
) {
  const { DashView } = await import("../components/dash/Dash");
  return DashView({
    data: buildDashData(race(overrides), strategy, false, NOW),
    compact: view.compact ?? true,
    portrait: view.portrait ?? false,
    lastRadio: null,
    onPrompt: () => {},
    onGenerate: () => {},
    onOpenSettings: () => {},
    onOpenSummary: () => {},
  });
}

describe("Dash layout (single primary HUD, ADR-0004)", () => {
  it("renders status strip, relative, verdict, tyres, fuel/ers and prompts", async () => {
    const node = await dashNode();
    const texts = findTexts(node);
    for (const expected of [
      "LIVE",
      "LAP 14/44",
      "RELATIVE",
      "P3",
      "-2.340",
      "+1.020",
      "PITAI · NEXT ACTION",
      "BOX LAP 18",
      "Undercut the car ahead",
      "LAST VS BEST",
      "+0.423s",
      "TYRES",
      "RR · WORST",
      "FUEL · ERS",
      "+0.8 laps",
      "50%",
      "BOX?",
      "TYRES?",
      "CROSSOVER?",
      "REJOIN?",
      "LAST RADIO",
      "SETTINGS",
    ]) {
      assert.ok(texts.includes(expected), `dash must show ${expected}`);
    }
    assert.ok(!texts.includes("POST-RACE SUMMARY"));
  });

  it("prompt buttons are huge tap zones and fire their prompt keys", async () => {
    const { DashView } = await import("../components/dash/Dash");
    const fired: string[] = [];
    const node = DashView({
      data: buildDashData(race(), strategy, false, NOW),
      compact: true,
      portrait: false,
      lastRadio: null,
      onPrompt: (key) => fired.push(key),
      onGenerate: () => {},
      onOpenSettings: () => {},
      onOpenSummary: () => {},
    });
    const nodes = collectNodes(node);
    const promptButtons = findPressables(node).filter((p) =>
      String(p.props.accessibilityLabel ?? "").startsWith("Radio prompt")
    );
    assert.equal(promptButtons.length, 4);
    promptButtons.forEach((p) => p.props.onPress());
    assert.deepEqual(fired, [
      "BOX_THIS_LAP",
      "TYRE_STATUS",
      "CROSSOVER",
      "REJOIN",
    ]);
    const heights = styleObjects(nodes)
      .map((s) => s.minHeight)
      .filter((h) => typeof h === "number");
    assert.ok(
      heights.filter((h) => h >= 64).length >= 4,
      "prompt tap zones must be at least 64pt tall"
    );
  });

  it("compact tier shrinks type/padding; portrait stacks in priority order", async () => {
    const compact = collectNodes(await dashNode({}, { compact: true }));
    assert.ok(hasStyleProperty(compact, "fontSize", 34), "compact verdict 34pt");
    assert.ok(hasStyleProperty(compact, "paddingHorizontal", 16));

    const regular = collectNodes(await dashNode({}, { compact: false }));
    assert.ok(hasStyleProperty(regular, "fontSize", 44), "regular verdict 44pt");
    assert.ok(hasStyleProperty(regular, "paddingHorizontal", 20));

    const portraitTexts = findTexts(
      await dashNode({}, { compact: false, portrait: true })
    );
    const order = ["BOX LAP 18", "RELATIVE", "TYRES", "FUEL · ERS", "BOX?"];
    const indexes = order.map((t) => portraitTexts.indexOf(t));
    assert.ok(indexes.every((i) => i >= 0), "portrait shows every zone");
    assert.deepEqual(indexes, [...indexes].sort((a, b) => a - b));
  });

  it("dims the main area when stale and frames it amber under safety car", async () => {
    const stale = collectNodes(
      await dashNode({ isConnected: false, lastUpdateMs: NOW - 60_000 })
    );
    assert.ok(hasStyleProperty(stale, "opacity", 0.55), "stale dash dims");
    assert.ok(
      findTexts(await dashNode({ isConnected: false })).some((t) =>
        t.includes("DISCONNECTED")
      )
    );

    const sc = collectNodes(
      await dashNode({ safetyCarStatus: "Full Safety Car" })
    );
    assert.ok(
      hasStyleProperty(sc, "borderColor", palette.warn),
      "safety car frames the dash amber"
    );
    assert.ok(
      styleObjects(sc).some(
        (s) => s.borderWidth !== undefined && Number(s.borderWidth) >= 1.5
      ),
      "safety car frame is high-visibility (>=1.5pt)"
    );
  });

  it("applies tabular-nums across the dash figures", async () => {
    const nodes = collectNodes(await dashNode());
    assert.ok(countTabularNums(nodes) >= 10, "figures must not jitter");
  });
});
