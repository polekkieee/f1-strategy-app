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

function hasStyleColor(nodes: any[], target: string): boolean {
  return styleObjects(nodes).some(
    (s) =>
      s.color === target ||
      s.borderColor === target ||
      s.backgroundColor === target
  );
}

describe("TyrePanelView presentation", () => {
  it("renders compound chip with letter, age, worst tyre big and 2×2 corners", () => {
    const node = TyrePanelView({
      tyres: buildTyres(race(), true, true),
    });
    const texts = findTexts(node);

    assert.ok(!texts.includes("TYRES"), "no panel header");
    assert.ok(texts.includes("S"), "soft compound chip letter");
    assert.ok(
      texts.includes("(C4) · 12 LAPS"),
      "actual grade + age, no redundant name"
    );
    assert.ok(
      !texts.some((t) => t.includes("WORST")),
      "worst is ringed, not labelled"
    );
    assert.ok(texts.includes("72%"), "worst wear in grid");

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
    // wear and temp centred in each box
    const cornerStyles = styleObjects(collectNodes(node)).filter(
      (s) => s.height === "48%"
    );
    assert.equal(cornerStyles.length, 4);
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

  it("corners take a fixed height share so fuel can never overlap them", () => {
    // Compact height budget: 2 rows at 48% + gap fit the panel; without
    // the height share the grid overflowed and fuel painted over LR/RR.
    const node = TyrePanelView({
      tyres: buildTyres(race(), true, true),
      compact: true,
    });
    const styles = styleObjects(collectNodes(node));
    const corners = styles.filter((s) => s.height === "48%");
    assert.equal(corners.length, 4);
    assert.ok(corners.every((s) => s.overflow === "hidden"));
    assert.ok(styles.some((s) => s.overflow === "hidden" && s.minHeight === 0));
  });
});
