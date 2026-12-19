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

    assert.ok(texts.includes("TYRES"));
    assert.ok(texts.includes("S"), "soft compound chip letter");
    assert.ok(texts.includes("(C4) · 12 LAPS"), "actual grade + age, no redundant name");
    assert.ok(texts.includes("WORST RR"), "worst tyre labelled");
    assert.ok(texts.filter((t) => t === "72%").length >= 2, "worst wear big + in grid");

    for (const label of ["LF", "RF", "LR"]) {
      assert.ok(texts.includes(label), `corner ${label}`);
    }
    assert.ok(texts.includes("RR · WORST"));
    for (const wear of ["15%", "18%", "24%"]) {
      assert.ok(texts.includes(wear), `wear ${wear}`);
    }
    // surface + carcass temperatures per corner
    for (const temp of ["92°C", "95°C", "102°C", "104°C", "76°C", "78°C", "108°C", "110°C"]) {
      assert.ok(texts.includes(temp), `temp ${temp}`);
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
});
