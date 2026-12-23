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
    // second penalty never stacks and there is no hidden +N queue
    assert.ok(!joined.includes("STOP AND GO"));
    assert.ok(!joined.includes("+1"));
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

  it("shows only the top-priority banner, no +N queue behind it", async () => {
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
    assert.ok(!texts.some((t) => /^\+\d+$/.test(t)), "no hidden queue badge");
  });

  it("selectBanner: radio answer always wins over an active warning", async () => {
    const { selectBanner, bannerLaneHeight } =
      await import("../components/dash/AlertOverlay");
    const alerts = buildAlerts(race({ safetyCarStatus: "Full Safety Car" }));
    // The driver just pressed a prompt button: that answer shows now,
    // never stacked behind the warning as an invisible +1.
    const withAlert = selectBanner(alerts, "RUN OK — 38s slack, box now");
    assert.equal(withAlert.alert, null);
    assert.equal(withAlert.radio, "RUN OK — 38s slack, box now");
    const alertOnly = selectBanner(alerts, null);
    assert.equal(alertOnly.alert?.key, "safety-car");
    assert.equal(alertOnly.radio, null);
    const radioOnly = selectBanner([], "Weather now: Clear.");
    assert.equal(radioOnly.alert, null);
    assert.equal(radioOnly.radio, "Weather now: Clear.");
    assert.equal(bannerLaneHeight({ compact: true, portrait: false }), 40);
    assert.equal(bannerLaneHeight({ compact: false, portrait: false }), 44);
    assert.equal(bannerLaneHeight({ compact: false, portrait: true }), 52);
  });

  it("quali rain warning expires and only returns on material change", async () => {
    const {
      ALERT_BANNER_TTL_MS,
      reconcileAlertBanners,
      freshAlerts,
      msUntilBannerExpiry,
    } = await import("../components/dash/AlertOverlay");
    const quali = (pct: number, minutes: number) =>
      buildAlerts(
        race({
          sessionProfile: profileForFamily("qualifying"),
          sessionTimeLeft: 600,
          weatherForecast: [
            { RainPercentage: pct, TimeOffsetMinutes: minutes },
          ],
        } as Partial<DashRaceInput>)
      );
    const t0 = 1_000_000;
    // Sam's scenario: 77% rain in 5 min, run window closing.
    let records = reconcileAlertBanners(new Map(), quali(77, 5), t0);
    assert.equal(freshAlerts(quali(77, 5), records, t0).length, 1);
    assert.equal(
      msUntilBannerExpiry(quali(77, 5), records, t0),
      ALERT_BANNER_TTL_MS
    );
    // Still fresh just before the TTL, gone after it — the lane is
    // free for RUN?/TRAFFIC? answers again.
    const justBefore = t0 + ALERT_BANNER_TTL_MS - 1;
    records = reconcileAlertBanners(records, quali(77, 5), justBefore);
    assert.equal(freshAlerts(quali(77, 5), records, justBefore).length, 1);
    const after = t0 + ALERT_BANNER_TTL_MS + 60_000;
    records = reconcileAlertBanners(records, quali(77, 5), after);
    assert.equal(freshAlerts(quali(77, 5), records, after).length, 0);
    assert.equal(msUntilBannerExpiry(quali(77, 5), records, after), null);
    // A 77% -> 78% jitter is not material: stays expired.
    records = reconcileAlertBanners(records, quali(78, 5), after + 1000);
    assert.equal(freshAlerts(quali(78, 5), records, after + 1000).length, 0);
    // Rain a minute closer is material: banner returns.
    records = reconcileAlertBanners(records, quali(78, 4), after + 2000);
    assert.equal(freshAlerts(quali(78, 4), records, after + 2000).length, 1);
    // Chance crossing a 10-point band is material too.
    const later = after + ALERT_BANNER_TTL_MS + 2000;
    records = reconcileAlertBanners(records, quali(78, 4), later);
    assert.equal(freshAlerts(quali(78, 4), records, later).length, 0);
    records = reconcileAlertBanners(records, quali(85, 4), later + 1000);
    assert.equal(freshAlerts(quali(85, 4), records, later + 1000).length, 1);
    // Situation gone, then back: news again.
    records = reconcileAlertBanners(records, [], later + 2000);
    records = reconcileAlertBanners(records, quali(85, 4), later + 3000);
    assert.equal(freshAlerts(quali(85, 4), records, later + 3000).length, 1);
  });

  it("lane height is constant: empty, warning, radio, expired", async () => {
    const { BannerLaneView, bannerLaneHeight } =
      await import("../components/dash/AlertOverlay");
    const alerts = buildAlerts(race({ safetyCarStatus: "Full Safety Car" }));
    for (const props of [
      { alerts: [] },
      { alerts },
      { alerts, radioBanner: "RUN OK — 38s slack, box now" },
      { alerts: [], radioBanner: "RUN OK — 38s slack, box now" },
    ]) {
      for (const tier of [
        { compact: true, portrait: false },
        { compact: false, portrait: false },
        { compact: false, portrait: true },
      ]) {
        const node = BannerLaneView({ ...props, ...tier });
        assert.ok(
          styleObjects(collectNodes(node)).some(
            (st) => st.height === bannerLaneHeight(tier)
          ),
          "reserved lane height never depends on banner state"
        );
      }
    }
    // Radio answer visible in the lane even with a warning active,
    // and no +N badge anywhere.
    const node = BannerLaneView({
      alerts,
      radioBanner: "RUN OK — 38s slack, box now",
    });
    const texts = findTexts(node);
    assert.ok(texts.some((t) => t.includes("RUN OK")));
    assert.ok(!texts.some((t) => t.includes("SAFETY CAR ·")));
    assert.ok(!texts.some((t) => /^\+\d+$/.test(t)));
  });

  it("every alert situation: vertical side lines only, banner too", async () => {
    const { AlertSideLines, alertSideLineColor } =
      await import("../components/dash/AlertOverlay");
    const situations: Array<[Partial<DashRaceInput>, string]> = [
      [{ playerPenalties: ["Drive through"] }, palette.bad],
      [{ safetyCarStatus: "Full Safety Car" }, palette.warn],
      [{ safetyCarStatus: "Virtual Safety Car" }, palette.warn],
      [{ pitStatus: "pitting" }, palette.accent],
    ];
    for (const [overrides, color] of situations) {
      const alerts = buildAlerts(race(overrides));
      assert.equal(alertSideLineColor(alerts), color);
      const lines = collectNodes(AlertSideLines({ alerts }));
      const bars = lines
        .map((n) => Object.assign({}, ...styleObjects([n])))
        .filter(
          (s) => s.position === "absolute" && s.backgroundColor === color
        );
      assert.equal(bars.length, 2, "left + right vertical lines");
      assert.ok(
        bars.every((s) => s.width === 4 && s.top === 0 && s.bottom === 0)
      );
      // banner itself: vertical borders only, no horizontal border
      const bannerStyles = styleObjects(collectNodes(await overlay(overrides)));
      assert.ok(
        bannerStyles.some(
          (s) => s.borderLeftWidth === 3 && s.borderRightWidth === 3
        ),
        "banner has vertical lines"
      );
      assert.ok(
        !bannerStyles.some((s) => s.borderWidth !== undefined),
        "banner has no full border"
      );
    }
    // quali alerts follow the same rule via their tone
    const quali = buildAlerts(
      race({
        sessionProfile: profileForFamily("qualifying"),
        sessionTimeLeft: 120,
        weatherForecast: [],
      } as Partial<DashRaceInput>)
    );
    assert.equal(alertSideLineColor(quali), palette.bad);
    assert.equal(alertSideLineColor([]), null);
    assert.equal(alertSideLineColor([], true), palette.warn);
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
