import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { palette } from "../ui/theme";
import { buildAlerts, type DashRaceInput } from "../utils/dashData";
import { collectNodes, findTexts, hasStyleProperty } from "./jsxHelpers";
import { profileForFamily } from "../utils/sessionProfile";

function race(overrides: Partial<DashRaceInput>): DashRaceInput {
  return {
    sessionProfile: profileForFamily("race"),
    playerPenalties: [],
    safetyCarStatus: "",
    pitStatus: "",
    ...overrides,
  } as DashRaceInput;
}

async function overlay(overrides: Partial<DashRaceInput>) {
  const { AlertOverlayView } = await import("../components/dash/AlertOverlay");
  return AlertOverlayView({ alerts: buildAlerts(race(overrides)) });
}

describe("Dash alert overlay (penalties / safety car / pitting)", () => {
  it("returns null when nothing is active (incl. formation lap / time penalties)", async () => {
    assert.equal(await overlay({}), null);
    assert.equal(
      await overlay({ playerPenalties: ["5 sec time penalty", "3 seconds"] }),
      null
    );
    assert.equal(await overlay({ safetyCarStatus: "No Safety Car" }), null);
    assert.equal(
      await overlay({ safetyCarStatus: "Formation Lap Safety Car" }),
      null
    );
    assert.equal(await overlay({ pitStatus: "in garage" }), null);
  });

  it("renders urgent red banners for drive-through and stop-and-go", async () => {
    const node = await overlay({
      playerPenalties: ["Drive through", "5s penalty", "Stop and go"],
    });
    assert.ok(node !== null);
    const joined = findTexts(node).join(" ").toUpperCase();
    assert.ok(joined.includes("DRIVE THROUGH"));
    assert.ok(joined.includes("STOP AND GO"));
    assert.ok(joined.includes("URGENT"));

    const nodes = collectNodes(node);
    assert.ok(
      hasStyleProperty(nodes, "borderColor", palette.bad) ||
        hasStyleProperty(nodes, "backgroundColor", palette.bad) ||
        hasStyleProperty(nodes, "color", palette.bad),
      "actionable penalties are red"
    );
    // overlay must not shift layout or block taps
    assert.ok(hasStyleProperty(nodes, "position", "absolute"));
    assert.equal(node.props.pointerEvents, "none");
  });

  it("renders amber SC/VSC banners with badge and instruction", async () => {
    const sc = await overlay({ safetyCarStatus: "Full Safety Car" });
    assert.ok(sc !== null);
    const scTexts = findTexts(sc).join(" ").toUpperCase();
    assert.ok(scTexts.includes("SAFETY CAR"));
    assert.ok(scTexts.includes("NO OVERTAKING"));
    assert.ok(
      hasStyleProperty(collectNodes(sc), "borderColor", palette.warn),
      "safety car is amber"
    );

    const vsc = await overlay({ safetyCarStatus: "Virtual Safety Car" });
    assert.ok(vsc !== null);
    assert.ok(
      findTexts(vsc).join(" ").toUpperCase().includes("VIRTUAL SAFETY CAR")
    );
  });

  it("renders pitting banner with limiter text in PitAI teal", async () => {
    const node = await overlay({ pitStatus: "pitting" });
    assert.ok(node !== null);
    const joined = findTexts(node).join(" ").toUpperCase();
    assert.ok(joined.includes("PIT LANE"));
    assert.ok(joined.includes("LIMITER"));
    assert.ok(
      hasStyleProperty(collectNodes(node), "borderColor", palette.accent)
    );
  });

  it("orders actionable penalties before safety car before pitting", async () => {
    const node = await overlay({
      playerPenalties: ["Drive through"],
      safetyCarStatus: "Full Safety Car",
      pitStatus: "pitting",
    });
    const texts = findTexts(node);
    const penaltyIdx = texts.findIndex((t) => t.includes("DRIVE THROUGH"));
    const scIdx = texts.findIndex((t) => t.includes("SAFETY CAR ·"));
    const pitIdx = texts.findIndex((t) => t.includes("PIT LANE"));
    assert.ok(penaltyIdx >= 0 && scIdx > penaltyIdx && pitIdx > scIdx);
  });
});
