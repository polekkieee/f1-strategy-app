import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { useRaceStore } from "../store/useRaceStore";
import { usePostRaceStore } from "../store/usePostRaceStore";
import { attachSessionLifecycleObserver } from "../hooks/useSessionLifecycle";
import { buildConnection } from "../utils/dashData";
import { findPressables, findTexts } from "./jsxHelpers";

const NOW = 1_700_000_000_000;

async function statusStrip(sessionStatus: string, onOpenSummary = () => {}) {
  const { StatusStripView } = await import(
    "../components/dash/StatusStrip"
  );
  return StatusStripView({
    connection: buildConnection(true, NOW, NOW),
    trackText: "Silverstone",
    sessionText: "Race",
    lapText: "LAP 52/52",
    weatherText: "CLEAR",
    rainText: "NO RAIN FCST",
    isCompleted: sessionStatus.toLowerCase() === "completed",
    onOpenSettings: () => {},
    onOpenSummary,
  });
}

describe("StatusStrip post-race summary action & lifecycle", () => {
  beforeEach(() => {
    usePostRaceStore.getState().reset();
    useRaceStore.setState({
      isConnected: true,
      lastUpdateMs: Date.now(),
      trackName: "Silverstone",
      sessionType: "Race",
      sessionStatus: "active",
      playerPosition: 2,
      currentLap: 52,
      totalLaps: 52,
      totalPenaltySeconds: 5,
      tireWearLF: 30,
      tireWearRF: 35,
      tireWearLR: 45,
      tireWearRR: 40,
    });
  });

  it("does not render POST-RACE SUMMARY button when session is active", async () => {
    const texts = findTexts(await statusStrip("active")).map((t) =>
      t.toUpperCase()
    );
    assert.ok(!texts.some((t) => t.includes("POST-RACE SUMMARY")));
    assert.ok(texts.includes("LIVE"));
    assert.ok(texts.includes("LAP 52/52"));
  });

  it("renders POST-RACE SUMMARY button when completed and it opens the summary", async () => {
    let summaryOpened = false;
    const node = await statusStrip("completed", () => {
      summaryOpened = true;
    });
    const texts = findTexts(node).map((t) => t.toUpperCase());
    assert.ok(texts.some((t) => t.includes("POST-RACE SUMMARY")));

    const summaryBtn = findPressables(node).find((p) =>
      findTexts(p).some((t) => t.toUpperCase().includes("POST-RACE SUMMARY"))
    );
    assert.ok(summaryBtn, "POST-RACE SUMMARY button must be interactive");
    summaryBtn.props.onPress();
    assert.equal(summaryOpened, true);
  });

  it("connection pill labels disconnected/waiting/stale/live and opens settings", async () => {
    const { StatusStripView } = await import(
      "../components/dash/StatusStrip"
    );
    let settingsOpened = 0;
    const render = (connection: ReturnType<typeof buildConnection>) =>
      StatusStripView({
        connection,
        trackText: "—",
        sessionText: "—",
        lapText: "LAP –/–",
        weatherText: "—",
        rainText: "—",
        isCompleted: false,
        onOpenSettings: () => {
          settingsOpened += 1;
        },
        onOpenSummary: () => {},
      });

    assert.ok(
      findTexts(render(buildConnection(false, 0, NOW))).some((t) =>
        t.includes("DISCONNECTED · TAP TO CONFIGURE")
      )
    );
    assert.ok(
      findTexts(render(buildConnection(true, 0, NOW))).includes(
        "WAITING FOR DATA"
      )
    );
    assert.ok(
      findTexts(render(buildConnection(true, NOW - 7000, NOW))).includes(
        "STALE 7s"
      )
    );

    const pill = findPressables(render(buildConnection(false, 0, NOW))).find(
      (p) =>
        String(p.props.accessibilityLabel ?? "").includes("Connection status")
    );
    assert.ok(pill);
    pill.props.onPress();
    assert.equal(settingsOpened, 1);
  });

  it("auto-opens on completion, allows dismissal, re-opens via strip button", async () => {
    const detach = attachSessionLifecycleObserver(
      useRaceStore,
      usePostRaceStore
    );

    assert.equal(usePostRaceStore.getState().isSummaryOpen, false);
    let node = await statusStrip(
      useRaceStore.getState().sessionStatus,
      usePostRaceStore.getState().openSummary
    );
    assert.ok(
      !findTexts(node).some((t) => t.toUpperCase().includes("POST-RACE SUMMARY"))
    );

    useRaceStore.getState().updateTelemetry({ sessionStatus: "completed" });
    assert.equal(usePostRaceStore.getState().isSummaryOpen, true);

    usePostRaceStore.getState().closeSummary();
    assert.equal(usePostRaceStore.getState().isSummaryOpen, false);

    useRaceStore
      .getState()
      .updateTelemetry({ sessionStatus: "completed", timestamp: 99999 });
    assert.equal(
      usePostRaceStore.getState().isSummaryOpen,
      false,
      "repeated updates must not re-open dismissed sheet"
    );

    node = await statusStrip(
      useRaceStore.getState().sessionStatus,
      usePostRaceStore.getState().openSummary
    );
    const summaryBtn = findPressables(node).find((p) =>
      findTexts(p).some((t) => t.toUpperCase().includes("POST-RACE SUMMARY"))
    );
    assert.ok(summaryBtn);
    summaryBtn.props.onPress();
    assert.equal(usePostRaceStore.getState().isSummaryOpen, true);

    useRaceStore.getState().updateTelemetry({ sessionStatus: "active" });
    assert.equal(usePostRaceStore.getState().isSummaryOpen, false);
    assert.equal(usePostRaceStore.getState().hasAutoOpened, false);

    detach();
  });
});
