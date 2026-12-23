import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatFuelMargin, getFuelThreshold } from "../utils/fuel";
import { colors } from "../ui/theme";
import { buildFuelErs } from "../utils/dashData";
import {
  collectNodes,
  countTabularNums,
  findTexts,
  styleObjects,
} from "./jsxHelpers";

describe("Fuel margin thresholds & formatting", () => {
  it("formats positive and negative margins with explicit sign and laps unit", () => {
    assert.equal(formatFuelMargin(1.5), "+1.5 laps");
    assert.equal(formatFuelMargin(-0.4), "-0.4 laps");
    assert.equal(formatFuelMargin(0), "+0.0 laps");
    assert.equal(formatFuelMargin(-0.0), "+0.0 laps");
    assert.equal(formatFuelMargin(-0.03), "+0.0 laps");
  });

  it("classifies deficit (red), caution (amber) and safe (green)", () => {
    assert.equal(getFuelThreshold(-0.3).status, "deficit");
    assert.equal(getFuelThreshold(-0.3).color, colors.bad);
    assert.equal(getFuelThreshold(0.0).status, "caution");
    assert.equal(getFuelThreshold(0.0).color, colors.warn);
    // rounding alignment: -0.03 rounds to 0.0, so caution
    assert.equal(getFuelThreshold(-0.03).status, "caution");
    assert.equal(getFuelThreshold(0.3).color, colors.warn);
    assert.equal(getFuelThreshold(0.5).status, "caution");
    assert.equal(getFuelThreshold(0.6).status, "safe");
    assert.equal(getFuelThreshold(0.6).color, colors.good);
    assert.equal(getFuelThreshold(2.0).color, colors.good);
  });
});

describe("FuelErsPanelView presentation", () => {
  function hasStyleColor(nodes: any[], expected: string): boolean {
    return styleObjects(nodes).some((s) => s.color === expected);
  }

  it("renders margin and colour per threshold, no badge/scale labels", async () => {
    const { FuelErsPanelView } =
      await import("../components/dash/FuelErsPanel");
    const render = (margin: number, ers = 2_000_000) =>
      FuelErsPanelView({ fuelErs: buildFuelErs(margin, ers, true) });

    const neg = render(-0.6);
    assert.ok(findTexts(neg).includes("-0.6 laps"));
    assert.ok(hasStyleColor(collectNodes(neg), colors.bad));

    const zero = render(0.0);
    assert.ok(findTexts(zero).includes("+0.0 laps"));
    assert.ok(hasStyleColor(collectNodes(zero), colors.warn));

    const caution = render(0.4);
    assert.ok(findTexts(caution).includes("+0.4 laps"));
    assert.ok(hasStyleColor(collectNodes(caution), colors.warn));

    const safe = render(1.8);
    assert.ok(findTexts(safe).includes("+1.8 laps"));
    assert.ok(hasStyleColor(collectNodes(safe), colors.good));

    // radicaal rustig: no fuel badge or scale labels
    for (const label of [
      "FUEL MARGIN",
      "DEFICIT",
      "CAUTION",
      "SURPLUS",
      "-2.0",
      "0.0",
      "+0.5",
      "+2.0",
    ]) {
      assert.ok(!findTexts(safe).includes(label), `no label ${label}`);
    }
    // ERS lane always carries useful info: bar + percentage, also at 50%.
    // No label or deploy-mode text (Sam: header row removed).
    assert.ok(!findTexts(safe).includes("ERS"), "no ERS label text");
    assert.ok(findTexts(safe).includes("50%"), "ERS percentage always shown");
    // fuel margin one step smaller than the old primary scale (32/28)
    const fuelSizes = styleObjects(collectNodes(safe))
      .map((s) => s.fontSize)
      .filter((n) => typeof n === "number");
    assert.ok(fuelSizes.includes(22), "fuel value at 22pt, below tyre wear");
    assert.ok(!fuelSizes.includes(28), "fuel value no longer 28pt");
    // fuel value and gauge share one row (Sam 2026-12-23): fixed
    // minimum text width so the narrower gauge never jumps sideways
    const safeStyles = styleObjects(collectNodes(safe));
    assert.ok(
      safeStyles.some(
        (s) => s.flexDirection === "row" && s.alignItems === "center"
      ),
      "fuel value + gauge in one centred row"
    );
    assert.ok(
      safeStyles.some((s) => s.minWidth === 96 && s.flexShrink === 0),
      "fuel text fixed minimum width"
    );
    assert.ok(
      safeStyles.some((s) => s.flex === 1 && s.marginTop === 0),
      "gauge flexes beside the text"
    );
    const lowErs = render(1.8, 400_000);
    assert.ok(findTexts(lowErs).includes("10%"), "low ERS shows percentage");
    assert.ok(countTabularNums(collectNodes(neg)) >= 1, "tabular numerals");
  });

  it("ERS lane height is constant, no label/mode text, no layout shift", async () => {
    const { FuelErsPanelView } =
      await import("../components/dash/FuelErsPanel");
    const renders = [
      FuelErsPanelView({ fuelErs: buildFuelErs(1.8, 4_000_000, true, 3) }),
      FuelErsPanelView({ fuelErs: buildFuelErs(1.8, 400_000, true, 0) }),
      FuelErsPanelView({ fuelErs: buildFuelErs(1.8, 0, false, null) }),
    ];
    // same fixed lane height in every state: full, low and no data
    for (const tree of renders) {
      const heights = styleObjects(collectNodes(tree))
        .map((s) => s.height)
        .filter((h) => h === 36);
      assert.equal(heights.length, 1, "one fixed-height ERS lane");
      assert.ok(!findTexts(tree).includes("ERS"), "no ERS label text");
      for (const mode of ["NONE", "MEDIUM", "HOTLAP", "OVERTAKE"]) {
        assert.ok(
          !findTexts(tree).includes(mode),
          `no deploy-mode text ${mode}`
        );
      }
    }
    assert.ok(findTexts(renders[0]).includes("100%"));
    assert.ok(findTexts(renders[1]).includes("10%"));
    // no data: honest placeholders, lane still there
    assert.ok(findTexts(renders[2]).includes("—"));
    // deploy mode data stays in state/a11y, unknown stays honest
    assert.equal(buildFuelErs(1, 2_000_000, true, 1).ersModeText, "MEDIUM");
    assert.equal(buildFuelErs(1, 2_000_000, true, 2).ersModeText, "HOTLAP");
    assert.equal(buildFuelErs(1, 2_000_000, true, 9).ersModeText, "—");
    assert.equal(buildFuelErs(1, 2_000_000, false, 3).ersModeText, "—");
  });

  it("renders placeholders without telemetry and reacts to store updates", async () => {
    const { FuelErsPanelView } =
      await import("../components/dash/FuelErsPanel");
    const { useRaceStore } = await import("../store/useRaceStore");

    const empty = FuelErsPanelView({
      fuelErs: buildFuelErs(1.8, 2_000_000, false),
    });
    assert.ok(findTexts(empty).includes("—"));
    assert.ok(!findTexts(empty).some((t) => t.includes("laps")));

    let observedFuel: number | null = null;
    const unsub = useRaceStore.subscribe((state) => {
      observedFuel = state.fuelRemainingLaps;
    });
    useRaceStore.getState().updateTelemetry({ fuelRemainingLaps: 1.25 });
    assert.equal(observedFuel, 1.25);

    const live = FuelErsPanelView({
      fuelErs: buildFuelErs(
        useRaceStore.getState().fuelRemainingLaps,
        useRaceStore.getState().ersStorage,
        true
      ),
    });
    assert.ok(findTexts(live).includes("+1.3 laps"));
    unsub();
  });
});
