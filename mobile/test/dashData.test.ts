import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildAlerts,
  buildConnection,
  buildDashData,
  buildFuelErs,
  buildPace,
  buildRelative,
  buildTyres,
  buildVerdict,
  dashTier,
  type DashRaceInput,
} from "../utils/dashData";
import { initialRaceState } from "../store/useRaceStore";
import { profileForFamily } from "../utils/sessionProfile";
import { compoundLetter, contrastRatio, palette } from "../ui/theme";
import { triggerPromptHaptic } from "../services/haptics";
import { useSettingsStore } from "../store/useSettingsStore";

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
    weatherForecast: [
      { TimeOffsetMinutes: 10, Weather: "Light Rain", RainPercentage: 40 },
    ],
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
    bestLapTime: 107.0,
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
    tireWearRR: 72,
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

const plan = {
  lapToBox: 18,
  newTires: "hard",
  explanation: "Undercut the car ahead",
  confidence: "high" as const,
  generatedAtLap: 14,
  generatedAt: NOW,
};

describe("dash mapper: connection", () => {
  it("classifies disconnected / waiting / stale / live", () => {
    assert.equal(
      buildConnection(false, NOW, NOW).label,
      "DISCONNECTED · TAP TO CONFIGURE"
    );
    assert.equal(buildConnection(true, 0, NOW).kind, "waiting");
    assert.equal(buildConnection(true, NOW - 5000, NOW).label, "STALE 5s");
    assert.equal(buildConnection(true, NOW - 1000, NOW).kind, "live");
    assert.equal(buildConnection(true, NOW - 3001, NOW).stale, true);
    assert.equal(buildConnection(false, NOW, NOW).stale, true);
  });

  it("pre-start bursts do not flicker stale after 3s, racing does", () => {
    // Rig 2026-12-20: grid menu packets arrive in bursts; a 10s gap
    // pre-start is normal, mid-race it is stale.
    const grid = buildConnection(true, NOW - 10_000, NOW, { preStart: true });
    assert.equal(grid.kind, "live");
    assert.equal(grid.stale, false);
    assert.equal(buildConnection(true, NOW - 10_000, NOW).kind, "stale");
    assert.equal(
      buildConnection(true, NOW - 31_000, NOW, { preStart: true }).kind,
      "stale"
    );
  });

  it("a paused game reads PAUSED, not stale", () => {
    const paused = buildConnection(true, NOW - 60_000, NOW, {
      gamePaused: true,
    });
    assert.equal(paused.label, "PAUSED");
    assert.equal(paused.stale, false);
  });

  it("grid with unknown family shows GRID, not NO SESSION, tyres unknown", () => {
    const data = buildDashData(
      race({
        sessionProfile: profileForFamily("unknown"),
        sessionType: "",
        trackName: "",
        racePhase: "grid",
        currentLap: 0,
        totalLaps: 0,
        gridPosition: 7,
        playerPosition: 7,
        resultStatus: 1,
        lightsOut: false,
        visualTyreCompound: "",
        tireCompound: "",
        actualTyreCompound: "",
        tireWearLF: 0,
        tireWearRF: 0,
        tireWearLR: 0,
        tireWearRR: 0,
        tyreSurfaceTempLF: 0,
        tyreSurfaceTempRF: 0,
        tyreSurfaceTempLR: 0,
        tyreSurfaceTempRR: 0,
        tyreInnerTempLF: 0,
        tyreInnerTempRF: 0,
        tyreInnerTempLR: 0,
        tyreInnerTempRR: 0,
        tireAgeLaps: 0,
        lastUpdateMs: NOW - 10_000,
      }),
      { plan: null, status: "idle", error: null, cooldownUntil: 0 },
      false,
      NOW
    );
    assert.equal(data.verdict.headline, "GRID P7");
    assert.equal(data.lapText, "ON THE GRID");
    assert.equal(data.connection.kind, "live");
    assert.equal(data.tyres.hasData, false);
    assert.equal(data.tyres.ageDisplay, "—");
    assert.equal(data.verdict.showGenerate, false);
    assert.ok(data.prompts.length > 0);
  });
});

describe("dash mapper: verdict", () => {
  const strategy = {
    plan,
    status: "idle" as const,
    error: null,
    cooldownUntil: 0,
  };

  it("headlines the next action with laps-to-go and target compound", () => {
    const v = buildVerdict(strategy, 14, 24, true, NOW);
    assert.equal(v.headline, "BOX LAP 18");
    assert.equal(v.lapsToGoText, "IN 4 LAPS");
    assert.equal(v.targetCompound, "hard");
    assert.equal(v.metaText, "Lap 14 · high confidence");
    assert.equal(v.gameIdealText, "GAME IDEAL LAP 24");
    assert.equal(v.generateLabel, "REFRESH PLAN");
    assert.equal(v.generateDisabled, false);
  });

  it("marks urgent inside 2 laps and outdated after 3 laps / missed window", () => {
    assert.equal(buildVerdict(strategy, 16, 0, true, NOW).state, "urgent");
    assert.equal(
      buildVerdict(strategy, 18, 0, true, NOW).headline,
      "BOX THIS LAP"
    );
    const missed = buildVerdict(strategy, 19, 0, true, NOW);
    assert.equal(missed.headline, "WAS LAP 18");
    assert.equal(missed.outdated, true);
    assert.match(missed.metaText, /OUTDATED/);
  });

  it("handles no plan, no more stops, cooldown and disconnected", () => {
    const none = buildVerdict(
      { plan: null, status: "idle", error: null, cooldownUntil: 0 },
      14,
      0,
      true,
      NOW
    );
    assert.equal(none.headline, "NO PLAN YET");
    assert.equal(none.generateLabel, "GENERATE PLAN");

    const stay = buildVerdict(
      { ...strategy, plan: { ...plan, lapToBox: 0 } },
      14,
      0,
      true,
      NOW
    );
    assert.equal(stay.headline, "NO MORE STOPS");
    assert.equal(stay.targetCompound, null);

    const cooling = buildVerdict(
      { ...strategy, cooldownUntil: NOW + 9000 },
      14,
      0,
      true,
      NOW
    );
    assert.equal(cooling.generateLabel, "WAIT 9s");
    assert.equal(cooling.generateDisabled, true);
    assert.equal(
      buildVerdict(strategy, 14, 0, false, NOW).generateDisabled,
      true
    );
  });
});

describe("dash mapper: standing plan revalidation", () => {
  const noStop = {
    plan: { ...plan, lapToBox: 0, explanation: "no stop needed" },
    status: "idle" as const,
    error: null,
    cooldownUntil: 0,
  };

  it("never shows NO MORE STOPS while a mandatory stop is owed", () => {
    const data = buildDashData(
      race({ currentLap: 2, totalLaps: 18, numPitStopsTaken: 0 }),
      noStop,
      false,
      NOW
    );
    assert.equal(data.verdict.headline, "STOP STILL OWED");
    assert.equal(data.verdict.outdated, true);
  });

  it("keeps NO MORE STOPS after the stop, and damage wording consistent", () => {
    const done = buildDashData(
      race({ numPitStopsTaken: 1 }),
      noStop,
      false,
      NOW
    );
    assert.equal(done.verdict.headline, "NO MORE STOPS");

    const hurt = buildDashData(
      race({ numPitStopsTaken: 1, carDamage: ["Front Right Wing: 25"] }),
      noStop,
      false,
      NOW
    );
    assert.match(hurt.verdict.explanation ?? "", /Damage noted/);
  });
});

describe("dash mapper: pace (honest last-vs-best, no invented live delta)", () => {
  it("signs and tones the delta, clamps the bar to ±2s", () => {
    const pace = buildPace(107.423, 107.0, race().lapTimeHistory, true);
    assert.equal(pace.deltaText, "+0.423s");
    assert.equal(pace.deltaTone, "bad");
    assert.ok(Math.abs(pace.barFraction - 0.2115) < 0.001);
    assert.equal(pace.lastText, "1:47.423");
    assert.equal(pace.bestText, "1:47.000");

    const faster = buildPace(106.9, 107.0, [107.0, 106.9], true);
    assert.equal(faster.deltaText, "-0.100s");
    assert.equal(faster.deltaTone, "good");

    assert.equal(buildPace(120, 100, [100, 120], true).barFraction, 1);
  });

  it("derives trend from last 3 vs previous 3 laps and placeholders without data", () => {
    const pace = buildPace(107.423, 107.0, race().lapTimeHistory, true);
    assert.match(pace.trendText, /^TREND -0\.\d{3}s \/ LAP$/);
    assert.equal(pace.trendTone, "good");
    assert.equal(buildPace(107, 107, [107, 107], true).trendText, "TREND —");

    // One completed lap: last == best by construction, no delta.
    const single = buildPace(95.2, 95.2, [95.2], true);
    assert.equal(single.deltaSeconds, null);
    assert.equal(single.deltaText, "—");

    // Lap 3, lap 2 was the fastest so far: last == best with two
    // completed laps is still not a pace measurement (rig screenshot).
    const zero = buildPace(95.2, 95.2, [97.0, 95.2], true);
    assert.equal(zero.deltaSeconds, null);
    assert.equal(zero.deltaText, "—");

    const empty = buildPace(107, 107, [], false);
    assert.equal(empty.deltaText, "—");
    assert.equal(empty.lastText, "--:--.---");
  });
});

describe("dash mapper: relative / tyres / fuel-ers / alerts", () => {
  it("builds relative rows with rival compound, age and signed gaps", () => {
    const rel = buildRelative(race(), true);
    assert.equal(rel.ahead.positionText, "P2");
    assert.equal(rel.ahead.gapText, "-2.340");
    assert.equal(rel.ahead.compound, "Hard");
    assert.equal(rel.ahead.ageText, "18L");
    assert.equal(rel.you.positionText, "P3");
    assert.equal(rel.behind.positionText, "P4");
    assert.equal(rel.behind.gapText, "+1.020");
    assert.equal(rel.stopsText, "STOPS 1");
    assert.equal(rel.signalText, null);

    const hurt = buildRelative(
      race({ carDamage: ["Front Wing: 40"], totalPenaltySeconds: 5 }),
      true
    );
    assert.match(hurt.signalText ?? "", /DAMAGE \(1\)/);
    assert.match(hurt.signalText ?? "", /PENALTY \+5s/);

    // Rig screenshot lap 2/18: "-65.236" to P6 cannot exist yet.
    const absurd = buildRelative(
      race({ currentLap: 2, playerPosition: 7, gapAhead: 65.236 }),
      true
    );
    assert.equal(absurd.ahead.gapText, "—");
    const late = buildRelative(
      race({ currentLap: 30, gapAhead: 65.236 }),
      true
    );
    assert.equal(late.ahead.gapText, "-65.236");

    // Damage signal fits: short part names, no mid-word truncation.
    const wing = buildRelative(
      race({ carDamage: ["Front Right Wing: 25"] }),
      true
    );
    assert.match(wing.signalText ?? "", /FR wing/);
    assert.doesNotMatch(wing.signalText ?? "", /Front Righ/);

    const empty = buildRelative(race(), false);
    assert.equal(empty.ahead.gapText, "—");
    assert.equal(empty.you.positionText, "P–");
  });

  it("formation lap: own row labels grid slot, plan never reads BOX THIS LAP", () => {
    // Rig 2026-12-23: formation lap LAP 1/15, P5/P7 shown, own P6
    // blank, verdict BOX THIS LAP to Wet in coming rain on inters.
    const data = buildDashData(
      race({
        racePhase: "formation",
        currentLap: 1,
        totalLaps: 15,
        playerPosition: 0,
        gridPosition: 6,
        lightsOut: false,
        safetyCarStatusCode: 3,
        visualTyreCompound: "Inter",
        tireCompound: "Inter",
        actualTyreCompound: "Inter",
        tireAgeLaps: 0,
        weatherForecast: [
          { TimeOffsetMinutes: 5, Weather: "Light Rain", RainPercentage: 77 },
        ],
      }),
      {
        plan: {
          lapToBox: 1,
          newTires: "Wet",
          explanation: "rain imminent",
          confidence: "high" as const,
          generatedAtLap: 1,
          generatedAt: NOW,
        },
        status: "idle",
        error: null,
        cooldownUntil: 0,
      },
      false,
      NOW
    );
    assert.equal(data.relative.ahead.positionText, "P5");
    assert.equal(data.relative.you.positionText, "P6");
    assert.equal(data.relative.behind.positionText, "P7");
    assert.equal(data.verdict.headline, "FORMATION LAP");
    assert.doesNotMatch(data.verdict.headline, /BOX/);
    assert.match(data.verdict.explanation ?? "", /Plan: box lap 2 Wet/);
    assert.match(data.verdict.explanation ?? "", /rain imminent/);
  });

  it("marks exactly one worst tyre and keeps compound + age display", () => {
    const tyres = buildTyres(race(), true, true);
    assert.equal(tyres.worst.label, "RR");
    assert.equal(tyres.corners.filter((c) => c.isWorst).length, 1);
    assert.equal(tyres.ageDisplay, "(C4) · 14 LAPS");
    assert.equal(buildTyres(race(), false, false).ageDisplay, "—");
  });

  it("maps fuel margin and ERS percentage with honest placeholders", () => {
    const fe = buildFuelErs(0.8, 2_000_000, true);
    assert.equal(fe.fuelText, "+0.8 laps");
    assert.equal(fe.fuelStatusLabel, "SURPLUS");
    assert.equal(fe.ersText, "50%");
    assert.equal(buildFuelErs(-0.4, 0, true).fuelStatusLabel, "DEFICIT");
    const empty = buildFuelErs(0.8, 2_000_000, false);
    assert.equal(empty.fuelText, "—");
    assert.equal(empty.ersText, "—");
  });

  it("orders alerts penalty > safety car > pitting with preserved texts", () => {
    const alerts = buildAlerts(
      race({
        playerPenalties: ["Drive through", "5 sec time penalty"],
        safetyCarStatus: "Virtual Safety Car",
        pitStatus: "pitting",
      })
    );
    assert.deepEqual(
      alerts.map((a) => a.key),
      ["penalty-0", "safety-car", "pitting"]
    );
    assert.match(alerts[0].text, /DRIVE THROUGH PENALTY/);
    assert.match(alerts[1].text, /VIRTUAL SAFETY CAR/);
    assert.match(alerts[2].text, /PIT LANE · SPEED LIMITER ACTIVE/);
    assert.equal(buildAlerts(race()).length, 0);
  });

  it("buildDashData is placeholder-honest before first telemetry", () => {
    const data = buildDashData(
      race({ lastUpdateMs: 0, isConnected: false }),
      { plan: null, status: "idle", error: null, cooldownUntil: 0 },
      false,
      NOW
    );
    assert.equal(data.trackText, "—");
    assert.equal(data.lapText, "LAP –/–");
    assert.equal(data.weatherText, "—");
    assert.equal(data.alerts.length, 0);
    assert.equal(data.connection.stale, true);
  });

  it("tiers: portrait stack, compact low landscape, regular tall landscape", () => {
    assert.deepEqual(dashTier(844, 390), { portrait: false, compact: true });
    assert.deepEqual(dashTier(740, 360), { portrait: false, compact: true });
    assert.deepEqual(dashTier(1180, 820), { portrait: false, compact: false });
    assert.deepEqual(dashTier(390, 844), { portrait: true, compact: false });
  });
});

describe("design tokens", () => {
  it("every text colour clears 4.5:1 on bg and panel", () => {
    const textColours = [
      palette.text,
      palette.muted,
      palette.faint,
      palette.accent,
      palette.good,
      palette.warn,
      palette.bad,
      palette.purple,
      palette.blue,
    ];
    for (const colour of textColours) {
      assert.ok(contrastRatio(colour, palette.bg) >= 4.5, `${colour} on bg`);
      assert.ok(
        contrastRatio(colour, palette.panel) >= 4.5,
        `${colour} on panel`
      );
    }
    assert.ok(contrastRatio(palette.onAccent, palette.accent) >= 4.5);
    assert.ok(contrastRatio(palette.onWarn, palette.warn) >= 4.5);
    assert.ok(contrastRatio(palette.onBad, palette.bad) >= 4.5);
  });

  it("compound letters are S/M/H/I/W with honest fallbacks", () => {
    assert.equal(compoundLetter("Soft"), "S");
    assert.equal(compoundLetter("medium"), "M");
    assert.equal(compoundLetter("Hard"), "H");
    assert.equal(compoundLetter("Inter"), "I");
    assert.equal(compoundLetter("Wet"), "W");
    assert.equal(compoundLetter("C3"), "C3");
    assert.equal(compoundLetter(""), "—");
  });
});

describe("prompt haptics", () => {
  it("fires only when haptic alerts are enabled", async () => {
    const calls: string[] = [];
    const backend = {
      notificationAsync: async () => {
        calls.push("notification");
      },
      impactAsync: async () => {
        calls.push("impact");
      },
    };
    useSettingsStore.setState({ enableHapticAlerts: true });
    await triggerPromptHaptic(backend);
    assert.deepEqual(calls, ["impact"]);

    useSettingsStore.setState({ enableHapticAlerts: false });
    await triggerPromptHaptic(backend);
    assert.deepEqual(calls, ["impact"]);
    useSettingsStore.setState({ enableHapticAlerts: true });
  });
});

describe("dash mapper: one-shot qualifying (Sam's rig finding)", () => {
  const oneShotProfile = profileForFamily("qualifying", {
    sessionTypeId: 9,
    cutPosition: null,
    isTimedSession: false,
    aiMode: "none",
    isOneShot: true,
  });
  // Standing advice from a previous session must never surface.
  const standingAdvice = {
    plan,
    qualiAdvice: {
      action: "OUT_NOW" as const,
      inMinutes: 0,
      compound: "Soft" as const,
      explanation: "stale run plan",
      confidence: "high" as const,
    },
    status: "idle" as const,
    error: null,
    cooldownUntil: 0,
  };

  it("calm verdict, no generate, no RUN prompts, no quali alerts", () => {
    const data = buildDashData(
      race({
        sessionProfile: oneShotProfile,
        sessionType: "One-Shot Qualifying",
        sessionTimeLeft: 120,
        currentLap: 1,
        totalLaps: 1,
        weatherForecast: [
          { TimeOffsetMinutes: 5, Weather: "Light Rain", RainPercentage: 60 },
        ],
      }),
      standingAdvice,
      false,
      NOW
    );
    assert.equal(data.verdict.headline, "ONE-SHOT");
    assert.equal(data.verdict.explanation, null);
    assert.equal(data.verdict.showGenerate, false);
    assert.doesNotMatch(data.verdict.explanation ?? "", /stale/);
    assert.deepEqual(
      data.prompts.map((p) => p.key),
      ["TYRE_STATUS", "WEATHER"]
    );
    assert.deepEqual(data.alerts, []);
    assert.equal(data.quali.cutText, "—");
    assert.equal(data.quali.trafficText, "—");
    assert.equal(data.quali.setsText, "—");
  });

  it("normal qualifying keeps run plan verdict and RUN prompt", () => {
    const data = buildDashData(
      race({
        sessionProfile: profileForFamily("qualifying"),
        sessionType: "Qualifying 2",
        sessionTimeLeft: 600,
      }),
      standingAdvice,
      false,
      NOW
    );
    assert.equal(data.verdict.headline, "OUT LAP NOW");
    assert.equal(data.prompts[0].key, "RUN");
  });
});
