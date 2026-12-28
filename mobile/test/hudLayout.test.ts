import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { palette } from "../ui/theme";
import { buildDashData, type DashRaceInput } from "../utils/dashData";
import { initialRaceState } from "../store/useRaceStore";
import { profileForFamily } from "../utils/sessionProfile";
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
    ...initialRaceState,
    timestamp: 1,
    sessionStatus: "active",
    sessionUID: "",
    trackName: "Spa",
    sessionType: "Race",
    sessionProfile: profileForFamily("race"),
    sessionTimeLeft: 0,
    sessionDuration: 0,
    totalLaps: 44,
    pitStopWindowIdealLap: 24,
    pitStopWindowLatestLap: 28,
    pitStatus: "",
    pitStatusCode: 0,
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
    bestSectorTimes: [0, 0, 0],
    lastSectorTimes: [0, 0, 0],
    gridBestLapTimes: [],
    driverStatus: 4,
    currentLapInvalid: false,
    sector: 0,
    carsOnFlyingLap: 0,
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
    ersDeployMode: 1,
    fuelRemainingLaps: 0.8,
    carDamage: [],
    playerPenalties: [],
    totalPenaltySeconds: 0,
    availableTires: [],
    rejoinProjection: null,
    gamePitStopRejoinPosition: 0,
    racePhase: "racing",
    gridPosition: 3,
    resultStatus: 2,
    safetyCarStatusCode: 0,
    startLights: 0,
    lightsOut: true,
    trackTemperature: 32,
    airTemperature: 25,
    packetCount: 10,
    gamePaused: false,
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
      "P3",
      "-2.340",
      "+1.020",
      "BOX LAP 18",
      "Undercut the car ahead",
      "+0.423s",
      "+0.8 laps",
      "BOX?",
      "TYRES?",
      "CROSSOVER?",
      "REJOIN?",
      "SETTINGS",
    ]) {
      assert.ok(texts.includes(expected), `dash must show ${expected}`);
    }
    // radicaal rustig: headers, sublabels and chatter are gone
    for (const gone of [
      "RELATIVE",
      "PITAI · NEXT ACTION",
      "LAST VS BEST",
      "TYRES",
      "FUEL · ERS",
      "LAST RADIO",
      "PLAN",
      "WEAR · TEMP",
      "WEATHER",
      "GAPS",
      "SURF",
      "CARC",
      "Spa",
      "NO RAIN FCST",
    ]) {
      assert.ok(!texts.includes(gone), `dash must not show ${gone}`);
    }
    // ERS lane always carries useful info (bar + percentage, no label or
    // deploy-mode text), so the space under the fuel gauge is never dead
    assert.ok(!texts.includes("ERS"), "dash must not show ERS label");
    assert.ok(texts.includes("50%"), "dash must show ERS percentage");
    assert.ok(!texts.includes("POST-RACE SUMMARY"));
  });

  it("prompt buttons are huge tap zones and fire their prompt keys", async () => {
    const { DashView } = await import("../components/dash/Dash");
    const fired: string[] = [];
    const node = DashView({
      data: buildDashData(race(), strategy, false, NOW),
      compact: true,
      portrait: false,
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
    assert.ok(
      hasStyleProperty(compact, "fontSize", 34),
      "compact verdict 34pt"
    );
    assert.ok(hasStyleProperty(compact, "paddingLeft", 16));

    const regular = collectNodes(await dashNode({}, { compact: false }));
    assert.ok(
      hasStyleProperty(regular, "fontSize", 44),
      "regular verdict 44pt"
    );
    assert.ok(hasStyleProperty(regular, "paddingLeft", 20));

    const portraitTexts = findTexts(
      await dashNode({}, { compact: false, portrait: true })
    );
    const order = ["BOX LAP 18", "P3", "+0.8 laps", "BOX?"];
    const indexes = order.map((t) => portraitTexts.indexOf(t));
    assert.ok(
      indexes.every((i) => i >= 0),
      "portrait shows every zone"
    );
    assert.deepEqual(
      indexes,
      [...indexes].sort((a, b) => a - b)
    );
  });

  it("dims the main area when stale; safety car is vertical side lines only", async () => {
    const stale = collectNodes(
      await dashNode({ isConnected: false, lastUpdateMs: NOW - 60_000 })
    );
    assert.ok(hasStyleProperty(stale, "opacity", 0.42), "stale dash dims hard");
    assert.ok(
      findTexts(await dashNode({ isConnected: false })).some((t) =>
        t.includes("DISCONNECTED")
      )
    );

    const scNode = await dashNode({
      safetyCarStatus: "Full Safety Car",
      playerPosition: 12,
    });
    const sc = collectNodes(scNode);
    // Only vertical amber lines at the sides: absolute overlay bars in
    // the gutter, never a full frame (border + padding) around the dash
    // that shrinks panels and clipped "P12" to "D12".
    const sideLines = sc
      .map((n) => Object.assign({}, ...styleObjects([n])))
      .filter(
        (s) =>
          s.position === "absolute" &&
          s.backgroundColor === palette.warn &&
          s.width === 4 &&
          (s.left === 0 || s.right === 0)
      );
    assert.equal(sideLines.length, 2, "two vertical safety-car lines");
    assert.ok(
      !styleObjects(sc).some(
        (s) => s.borderColor === palette.warn && s.padding !== undefined
      ),
      "no full amber frame shrinking the content box"
    );
    // Position text always fits: one line, shrink-to-fit.
    const pos = sc.find((n) => n.children === "P12");
    assert.ok(pos, "P12 rendered");
    assert.equal(pos.props.numberOfLines, 1);
    assert.equal(pos.props.adjustsFontSizeToFit, true);
    // Layout identical with and without the alert: no panel style gains
    // border/padding when the safety car appears.
    const plain = collectNodes(await dashNode({ playerPosition: 12 }));
    const frameStyles = (nodes: any[]) =>
      styleObjects(nodes).filter(
        (s) => s.borderWidth !== undefined && Number(s.borderWidth) >= 1.5
      ).length;
    assert.equal(
      frameStyles(sc),
      frameStyles(plain),
      "alert adds no frame border to any panel"
    );
  });

  it("layout regressions: AHEAD one line, prompts share width, temps fit", async () => {
    const nodes = collectNodes(
      await dashNode({ playerPosition: 0, gridPosition: 0 })
    );
    const ahead = nodes.find((n) => n.children === "AHEAD");
    assert.ok(ahead, "no position yet shows AHEAD label");
    assert.equal(ahead.props.numberOfLines, 1, "AHEAD must not wrap");
    assert.ok(
      styleObjects([ahead]).some((s) => s.width >= 64),
      "AHEAD column wide enough for one line"
    );
    const promptStyles = styleObjects(nodes).filter(
      (s) => s.minHeight >= 64 && s.flexBasis === 0
    );
    assert.ok(
      promptStyles.length >= 4,
      "all four prompts (incl. REJOIN?) share the strip equally"
    );
    assert.ok(
      !styleObjects(nodes).some((s) => s.minWidth === 36),
      "tyre temps carry no minWidth floor that overflows the card"
    );
    assert.ok(
      !findTexts(await dashNode({ playerPosition: 1 })).includes("AHEAD"),
      "empty ahead slot collapses while P1"
    );
  });

  it("banner lane is reserved in-flow; CTA never covered or shifted", async () => {
    const { DashView } = await import("../components/dash/Dash");
    const base = {
      data: buildDashData(race(), strategy, false, NOW),
      compact: true,
      portrait: false,
      onPrompt: () => {},
      onGenerate: () => {},
      onOpenSettings: () => {},
      onOpenSummary: () => {},
    };
    const withBanner = DashView({
      ...base,
      radioBanner: "Weather now: Clear.",
    });
    const withoutBanner = DashView({ ...base, radioBanner: null });
    assert.ok(findTexts(withBanner).includes("Weather now: Clear."));
    // lane height identical with and without a banner: no CTA jump
    for (const node of [withBanner, withoutBanner]) {
      assert.ok(
        styleObjects(collectNodes(node)).some((s) => s.height === 40),
        "compact banner lane reserved at 40pt in both states"
      );
      // no absolute banner stack anywhere over the dash/CTA
      assert.ok(
        !styleObjects(collectNodes(node)).some(
          (s) => s.position === "absolute" && s.zIndex >= 800
        ),
        "no overlay stack over the primary CTA"
      );
    }
    // CTA still rendered and pressable while the banner shows
    assert.ok(
      findPressables(withBanner).length >= 5,
      "generate CTA + prompts stay tappable during a banner"
    );
    // portrait: lane reserved too, taller for two-line radio answers
    const portrait = DashView({
      ...base,
      compact: false,
      portrait: true,
      radioBanner: "Weather now: Clear.",
    });
    assert.ok(
      styleObjects(collectNodes(portrait)).some((s) => s.height === 52),
      "portrait banner lane reserved at 52pt"
    );
  });

  it("applies tabular-nums across the dash figures", async () => {
    const nodes = collectNodes(await dashNode());
    assert.ok(countTabularNums(nodes) >= 10, "figures must not jitter");
  });
});
