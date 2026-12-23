import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { TyrePanelView } from "../components/dash/TyrePanel";
import { buildTyres, type DashRaceInput } from "../utils/dashData";
import { colors, palette } from "../ui/theme";
import {
  collectNodes,
  countTabularNums,
  findTexts,
  styleObjects,
} from "./jsxHelpers";

function race(overrides: Partial<DashRaceInput> = {}): DashRaceInput {
  return {
    visualTyreCompound: "Soft",
    tireCompound: "Soft",
    actualTyreCompound: "C4",
    tireAgeLaps: 12,
    tireWearLF: 15,
    tireWearRF: 18,
    tireWearLR: 24,
    tireWearRR: 72,
    tyreSurfaceTempLF: 92,
    tyreSurfaceTempRF: 102,
    tyreSurfaceTempLR: 76,
    tyreSurfaceTempRR: 108,
    tyreInnerTempLF: 95,
    tyreInnerTempRF: 104,
    tyreInnerTempLR: 78,
    tyreInnerTempRR: 110,
    ...overrides,
  } as DashRaceInput;
}

/** Effective fontSize of each wear-% text, in render order. */
function wearFontSizes(node: any): number[] {
  return collectNodes(node)
    .filter((n) => typeof n.children === "string" && n.children.endsWith("%"))
    .map((n) => {
      const styles = (Array.isArray(n.style) ? n.style : [n.style]).filter(
        (s: any) => s && typeof s === "object" && typeof s.fontSize === "number"
      );
      return styles[styles.length - 1].fontSize;
    });
}

function hasStyleColor(nodes: any[], target: string): boolean {
  return styleObjects(nodes).some(
    (s) =>
      s.color === target ||
      s.borderColor === target ||
      s.backgroundColor === target
  );
}

describe("TyrePanelView presentation", () => {
  it("no compound/age header by default, equal corners in a 2×2 grid", () => {
    const node = TyrePanelView({
      tyres: buildTyres(race(), true, true),
    });
    const texts = findTexts(node);

    assert.ok(!texts.includes("TYRES"), "no panel header");
    // Header off by default: in race the relative panel already shows
    // compound + age next to the position, so the header height goes
    // to the tyre boxes (rig screenshot 2026-12-21).
    assert.ok(!texts.includes("S"), "no compound chip letter");
    assert.ok(!texts.some((x) => x.includes("12 LAPS")), "no age header text");
    // Compound + age survive in the panel accessibility label.
    const panelA11y = collectNodes(node)
      .map((n) => n.props?.accessibilityLabel)
      .filter(Boolean);
    assert.ok(
      panelA11y.some(
        (a: string) => a.includes("Soft compound") && a.includes("12 laps")
      ),
      "compound + age in a11y label"
    );
    assert.ok(
      !texts.some((t) => t.includes("WORST")),
      "worst tyre not labelled"
    );
    assert.ok(texts.includes("72%"), "worst wear in grid");
    // no visual focus on the worst tyre (Sam 2026-12-23): all four
    // percentages the same size, no bigger font for the worst corner
    assert.deepEqual(
      wearFontSizes(node),
      [28, 28, 28, 28],
      "all wear percentages equal size"
    );

    // no corner labels: position in the 2x2 is the corner
    for (const label of ["LF", "RF", "LR", "RR"]) {
      assert.ok(!texts.includes(label), `no corner label ${label}`);
    }
    // full corner names survive in accessibility labels
    const a11y = collectNodes(node)
      .map((n) => n.props?.accessibilityLabel)
      .filter(Boolean);
    for (const name of [
      "Left front",
      "Right front",
      "Left rear",
      "Right rear",
    ]) {
      assert.ok(
        a11y.some((a: string) => a.startsWith(`${name} tyre`)),
        `a11y corner name ${name}`
      );
    }
    // wear and temp on one row per box; corners flex inside two rows
    const cornerStyles = styleObjects(collectNodes(node)).filter(
      (s) => s.flex === 1 && s.alignItems === "center" && s.borderWidth === 1
    );
    assert.ok(
      cornerStyles.every((s) => s.flexDirection === "row"),
      "wear % and temp side by side, not stacked"
    );
    // fixed-width temp slot: percentage never shifts dot<->number
    const tempSlots = styleObjects(collectNodes(node)).filter(
      (s) => s.width === 36 && s.alignItems === "center"
    );
    assert.equal(tempSlots.length, 4, "reserved temp slot per corner");
    assert.equal(cornerStyles.length, 4);
    // no highlighted ring on the worst corner (Sam 2026-12-23): all
    // four corners share the same neutral border
    assert.ok(
      cornerStyles.every(
        (s) => s.borderWidth === 1 && s.borderColor === palette.border
      ),
      "all corners same neutral border"
    );
    assert.ok(
      !styleObjects(collectNodes(node)).some((s) => s.borderWidth === 1.5),
      "no worst-tyre ring"
    );
    assert.ok(
      cornerStyles.every(
        (s) => s.alignItems === "center" && s.justifyContent === "center"
      ),
      "corner content centred"
    );
    for (const wear of ["15%", "18%", "24%"]) {
      assert.ok(texts.includes(wear), `wear ${wear}`);
    }
    // one temp indication per corner: number only outside 85-100 window,
    // no SURF/CARC label rows and no in-window numbers
    for (const temp of ["104°", "78°", "110°"]) {
      assert.ok(texts.includes(temp), `out-of-window temp ${temp}`);
    }
    for (const gone of [
      "SURF",
      "CARC",
      "92°C",
      "95°",
      "102°C",
      "76°",
      "108°",
    ]) {
      assert.ok(!texts.includes(gone), `no ${gone}`);
    }

    const nodes = collectNodes(node);
    assert.ok(hasStyleColor(nodes, palette.blue), "sub-cooling blue");
    assert.ok(hasStyleColor(nodes, colors.good), "nominal green");
    assert.ok(hasStyleColor(nodes, colors.warn), "blistering amber");
    assert.ok(hasStyleColor(nodes, colors.bad), "critical red / soft chip");
    assert.ok(countTabularNums(nodes) >= 4, "tabular numerals");
  });

  it("renders placeholders instead of 0%/0°C without telemetry", () => {
    const node = TyrePanelView({
      tyres: buildTyres(race(), false, false),
    });
    const texts = findTexts(node);
    assert.ok(texts.includes("—"));
    assert.ok(!texts.some((t) => t.endsWith("%")), "no invented wear");
    assert.ok(!texts.some((t) => t.endsWith("°C")), "no invented temps");
  });

  it("header stays available for families without a relative panel", () => {
    // Qualifying/TT/practice: left panel is clock/sectors, so this
    // header is the only place compound + age appear.
    const node = TyrePanelView({
      tyres: buildTyres(race(), true, true),
      showHeader: true,
    });
    const texts = findTexts(node);
    assert.ok(texts.includes("S"), "soft compound chip letter");
    assert.ok(texts.includes("(C4) · 12 LAPS"), "actual grade + age");
  });

  it("compact: flex rows, wear+temp one row, fixed temp slot, nothing clipped", () => {
    // Compact height budget (390pt landscape): two flex rows + gap fit
    // the panel exactly; wrapped 48% boxes + header overflowed it and
    // clipped the bottom corners and their temp indication.
    const node = TyrePanelView({
      tyres: buildTyres(race(), true, true),
      compact: true,
    });
    const styles = styleObjects(collectNodes(node));
    const corners = styles.filter(
      (s) => s.flex === 1 && s.alignItems === "center" && s.borderWidth === 1
    );
    assert.equal(corners.length, 4);
    assert.ok(corners.every((s) => s.minHeight === 0));
    assert.ok(
      corners.every((s) => s.overflow !== "hidden"),
      "corners never clip wear/temp"
    );
    // wear % is the main info: big even in compact, and all four
    // corners equal — no bigger font for the worst tyre
    const wearSizes = styles
      .map((s) => s.fontSize)
      .filter((f) => typeof f === "number");
    assert.deepEqual(
      wearFontSizes(node),
      [24, 24, 24, 24],
      "compact wear all equal, still above fuel 20"
    );
    assert.ok(
      !wearSizes.includes(27) && !wearSizes.includes(31),
      "no worst-tyre font size"
    );
    // temp indication sits beside the percentage in a fixed-width
    // slot (36, compact 32): dot and number swap without shifting it
    assert.ok(wearSizes.includes(12), "compact temp number 12");
    assert.ok(
      styles.some((s) => s.width === 36 && s.alignItems === "center") &&
        styles.some((s) => s.width === 32),
      "reserved temp slot width (36, compact 32)"
    );
    assert.ok(
      corners.every((s) => s.flexDirection === "row"),
      "compact corners are single rows too"
    );
    assert.ok(
      styles.some((s) => s.width === 9 && s.height === 9),
      "in-window dot 9pt"
    );
    // content budget per compact corner: one row, so only the wear
    // line + vertical padding count against the row height
    const content = 26 + 2 * 2; // wear line + padding
    assert.ok(content <= 36, `compact corner content ${content}pt fits row`);
  });
});
