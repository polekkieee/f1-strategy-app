import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { palette } from "../ui/theme";
import { buildAlerts, type DashRaceInput } from "../utils/dashData";
import {
  collectNodes,
  findTexts,
  hasStyleProperty,
  styleObjects,
} from "./jsxHelpers";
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
  const { BannerLaneView } = await import("../components/dash/AlertOverlay");
  return BannerLaneView({ alerts: buildAlerts(race(overrides)) });
}

describe("Dash banner lane (penalties / safety car / pitting)", () => {
  it("lane stays reserved but empty when nothing is active", async () => {
    for (const overrides of [
      {},
      { playerPenalties: ["5 sec time penalty", "3 seconds"] },
      { safetyCarStatus: "No Safety Car" },
      { safetyCarStatus: "Formation Lap Safety Car" },
      { pitStatus: "in garage" },
    ]) {
      const node = await overlay(overrides);
      assert.ok(node !== null, "lane is always in the layout flow");
      assert.deepEqual(findTexts(node), [], "empty lane shows no banner");
      assert.ok(
        styleObjects(collectNodes(node)).some((s) => s.height === 44),
        "empty lane keeps its reserved height"
      );
    }
  });

  it("renders urgent red banners for drive-through and stop-and-go", async () => {
    const node = await overlay({
      playerPenalties: ["Drive through", "5s penalty", "Stop and go"],
    });
    assert.ok(node !== null);
    const joined = findTexts(node).join(" ").toUpperCase();
    assert.ok(joined.includes("DRIVE THROUGH"));
    // second penalty waits behind the lane as +N, never stacked
    assert.ok(!joined.includes("STOP AND GO"));
    assert.ok(joined.includes("+1"));
    assert.ok(joined.includes("URGENT"));

    const nodes = collectNodes(node);
    assert.ok(
      hasStyleProperty(nodes, "borderColor", palette.bad) ||
        hasStyleProperty(nodes, "backgroundColor", palette.bad) ||
        hasStyleProperty(nodes, "color", palette.bad),
      "actionable penalties are red"
    );
    // lane is in-flow (never absolute over the CTA) and blocks no taps
    assert.ok(
      !styleObjects(nodes).some((s) => s.position === "absolute" && s.zIndex),
      "banner never overlays the dash"
    );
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

  it("shows only the top-priority banner, rest as +N", async () => {
    const node = await overlay({
      playerPenalties: ["Drive through"],
      safetyCarStatus: "Full Safety Car",
      pitStatus: "pitting",
    });
    const texts = findTexts(node);
    assert.ok(
      texts.some((t) => t.includes("DRIVE THROUGH")),
      "penalty wins the lane"
    );
    assert.ok(
      !texts.some((t) => t.includes("SAFETY CAR ·")),
      "safety car does not stack over the dash"
    );
    assert.ok(!texts.some((t) => t.includes("PIT LANE")));
    assert.ok(texts.includes("+2"), "waiting banners summarised as +N");
  });

  it("selectBanner: alerts beat radio, radio alone shows, heights per tier", async () => {
    const { selectBanner, bannerLaneHeight } =
      await import("../components/dash/AlertOverlay");
    const alerts = buildAlerts(race({ safetyCarStatus: "Full Safety Car" }));
    const withAlert = selectBanner(alerts, "Weather now: Clear.");
    assert.equal(withAlert.alert?.key, "safety-car");
    assert.equal(withAlert.radio, null);
    assert.equal(withAlert.extraCount, 1);
    const radioOnly = selectBanner([], "Weather now: Clear.");
    assert.equal(radioOnly.alert, null);
    assert.equal(radioOnly.radio, "Weather now: Clear.");
    assert.equal(radioOnly.extraCount, 0);
    assert.equal(bannerLaneHeight({ compact: true, portrait: false }), 40);
    assert.equal(bannerLaneHeight({ compact: false, portrait: false }), 44);
    assert.equal(bannerLaneHeight({ compact: false, portrait: true }), 52);
  });

  it("radio banner text is glanceable size, not shrunk small print", async () => {
    const { BannerLaneView } = await import("../components/dash/AlertOverlay");
    const node = BannerLaneView({
      alerts: [],
      radioBanner: '📻 "Box now: P6, train of 3."',
      compact: true,
    });
    const nodes = collectNodes(node);
    assert.ok(hasStyleProperty(nodes, "fontSize", 17));
  });
});
