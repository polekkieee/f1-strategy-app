import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { raceStore } from "../raceStateStore.js";
import { processPacket } from "../telemetryService.js";
import { createAdviceLogger } from "../adviceLog.js";
import {
  createSessionPacket,
  createLapDataPacket,
  createCarStatusPacket,
  createEventPacket,
  createTyreSetsPacket,
  createTyreSetData,
  createParticipantsPacket,
  createParticipantData,
} from "./fixtures/packets.js";

// Voice-engineer phase A: the game already sends these fields; PitAI
// must parse them honestly (null = not sent yet, never a fake zero).
describe("telemetry completeness (phase A)", () => {
  beforeEach(() => raceStore.reset());

  it("session packet: track geometry, marshal zones, weekend, lobby settings", () => {
    processPacket(
      raceStore.state,
      createSessionPacket({
        m_trackLength: 5891,
        m_sector2LapDistanceStart: 2100.5,
        m_sector3LapDistanceStart: 4200.25,
        m_pitSpeedLimit: 80,
        m_numMarshalZones: 2,
        m_marshalZones: [
          { m_zoneStart: 0, m_zoneFlag: 1 },
          { m_zoneStart: 0.5, m_zoneFlag: 3 },
          { m_zoneStart: 0.9, m_zoneFlag: 2 },
        ],
        m_numSessionsInWeekend: 3,
        m_weekendStructure: [5, 6, 15, 15],
        m_sessionLength: 5,
        m_ruleSet: 1,
        m_aiDifficulty: 95,
        m_networkGame: 0,
        m_numSafetyCarPeriods: 1,
        m_numVirtualSafetyCarPeriods: 2,
        m_numRedFlagPeriods: 0,
        m_parcFermeRules: 1,
        m_safetyCar: 2,
        m_redFlags: 2,
        m_carDamage: 2,
        m_flashbackLimit: 3,
        m_ERSAssist: 0,
        m_DRSAssist: 1,
      })
    );
    const s = raceStore.state;
    assert.equal(s.trackLength, 5891);
    assert.equal(s.sector2StartDistance, 2100.5);
    assert.equal(s.pitSpeedLimitKmh, 80);
    assert.deepEqual(s.marshalZones, [
      { startFraction: 0, flag: 1 },
      { startFraction: 0.5, flag: 3 },
    ]);
    assert.deepEqual(s.weekendStructure, [
      "Qualifying 1",
      "Qualifying 2",
      "Race",
    ]);
    assert.equal(s.networkGame, false);
    assert.equal(s.safetyCarPeriods, 1);
    assert.equal(s.lobbySettings.parcFermeRules, 1);
    assert.equal(s.lobbySettings.assists.drs, 1);
    assert.equal(s.lobbySettings.assists.ers, 0);
  });

  it("session packet without lobby block keeps lobbySettings honestly null", () => {
    processPacket(raceStore.state, createSessionPacket());
    assert.equal(raceStore.state.lobbySettings, null);
    assert.equal(raceStore.state.trackLength, 5412); // fixture default
  });

  it("lap data: track position, pit timers, penalty types, SC delta", () => {
    processPacket(
      raceStore.state,
      createLapDataPacket({
        carOverrides: {
          0: {
            m_carPosition: 7,
            m_currentLapNum: 12,
            m_lapDistance: 3210.5,
            m_totalDistance: 54321,
            m_currentLapTimeInMS: 45200,
            m_safetyCarDelta: -0.4,
            m_totalWarnings: 2,
            m_cornerCuttingWarnings: 1,
            m_numUnservedDriveThroughPens: 1,
            m_numUnservedStopGoPens: 0,
            m_pitStatus: 1,
            m_pitLaneTimerActive: 1,
            m_pitLaneTimeInLaneInMS: 12345,
            m_pitStopTimerInMS: 2400,
            m_pitStopShouldServePen: 1,
            m_speedTrapFastestSpeed: 312.5,
          },
          1: { m_carPosition: 6, m_lapDistance: 3400, m_driverStatus: 1 },
        },
      })
    );
    const s = raceStore.state;
    assert.equal(s.lapDistance, 3210.5);
    assert.equal(s.currentLapTimeMs, 45200);
    assert.equal(s.safetyCarDelta, -0.4);
    assert.equal(s.totalWarnings, 2);
    assert.equal(s.unservedDriveThroughPens, 1);
    assert.equal(s.pitLaneTimerActive, true);
    assert.equal(s.pitLaneTimeInLaneMs, 12345);
    assert.equal(s.pitStopTimerMs, 2400);
    assert.equal(s.pitStopShouldServePen, true);
    const rival = s.fieldCars.find((c) => c.carIndex === 1);
    assert.equal(rival.lapDistance, 3400);
    assert.equal(rival.driverStatus, 1);
  });

  it("pit lane timer inactive reads as null, not a measured zero", () => {
    processPacket(
      raceStore.state,
      createLapDataPacket({
        carOverrides: {
          0: {
            m_carPosition: 7,
            m_pitLaneTimerActive: 0,
            m_pitLaneTimeInLaneInMS: 0,
          },
        },
      })
    );
    assert.equal(raceStore.state.pitLaneTimeInLaneMs, null);
  });

  it("car status: fuel kg, DRS, FIA flag, ERS harvest/deploy", () => {
    processPacket(
      raceStore.state,
      createCarStatusPacket({
        carOverrides: {
          0: {
            m_fuelInTank: 42.5,
            m_fuelCapacity: 110,
            m_fuelMix: 1,
            m_drsAllowed: 0,
            m_drsActivationDistance: 180,
            m_vehicleFiaFlags: 2,
            m_ersHarvestedThisLapMGUK: 500000,
            m_ersHarvestedThisLapMGUH: 300000,
            m_ersDeployedThisLap: 900000,
            m_pitLimiterStatus: 1,
          },
        },
      })
    );
    const s = raceStore.state;
    assert.equal(s.fuelInTankKg, 42.5);
    assert.equal(s.drsAllowed, false);
    assert.equal(s.drsActivationDistanceM, 180);
    assert.equal(s.fiaFlagCode, 2);
    assert.equal(s.ersHarvestedMgukJ, 500000);
    assert.equal(s.ersDeployedThisLapJ, 900000);
    assert.equal(s.pitLimiterOn, true);
  });

  it("tyre sets carry the game's lapDeltaTime estimate", () => {
    processPacket(
      raceStore.state,
      createTyreSetsPacket({
        m_tyreSetData: [
          createTyreSetData({ m_lapDeltaTime: -850, m_recommendedSession: 6 }),
        ],
      })
    );
    assert.equal(raceStore.state.availableTires[0].lapDeltaTimeMs, -850);
    assert.equal(raceStore.state.availableTires[0].fitted, false);
    assert.equal(raceStore.state.availableTires[0].recommendedSessionCode, 6);
  });

  it("fitted set stays in inventory flagged fitted (2 softs short quali)", () => {
    processPacket(
      raceStore.state,
      createTyreSetsPacket({
        m_tyreSetData: [
          createTyreSetData({ m_visualTyreCompound: 16, m_fitted: 1, m_available: 0 }),
          createTyreSetData({ m_visualTyreCompound: 16, m_fitted: 0, m_available: 1 }),
          createTyreSetData({ m_visualTyreCompound: 17, m_fitted: 0, m_available: 0 }),
        ],
      })
    );
    const softs = raceStore.state.availableTires.filter(
      (s) => s.visualCompound === "Soft"
    );
    assert.equal(softs.length, 2);
    assert.equal(softs.filter((s) => s.fitted).length, 1);
    assert.equal(raceStore.state.availableTires.length, 2);
  });

  it("participants give rival names and merge into fieldCars", () => {
    processPacket(
      raceStore.state,
      createLapDataPacket({
        carOverrides: {
          0: { m_carPosition: 2 },
          1: { m_carPosition: 1 },
        },
      })
    );
    processPacket(
      raceStore.state,
      createParticipantsPacket({
        m_participants: [
          createParticipantData({ m_name: "POLAK", m_aiControlled: 0 }),
          createParticipantData({
            m_name: "ALONSO",
            m_teamId: 2,
            m_raceNumber: 14,
          }),
        ],
      })
    );
    const s = raceStore.state;
    assert.equal(s.participants.length, 2);
    assert.equal(s.participants[1].name, "ALONSO");
    assert.equal(s.participants[1].teamName, "Red Bull Racing");
    assert.equal(s.fieldCars.find((c) => c.carIndex === 1).name, "ALONSO");
  });

  it("events: red flag, SCAR, DRS, chequered flag, fastest lap", () => {
    const send = (code, details = {}) =>
      processPacket(
        raceStore.state,
        createEventPacket({ m_eventStringCode: code, m_eventDetails: details })
      );
    send("RDFL");
    assert.equal(raceStore.state.redFlagActive, true);
    send("SCAR", { safetyCarType: 2, eventType: 0 });
    assert.deepEqual(raceStore.state.safetyCarEvent, {
      typeCode: 2,
      eventCode: 0,
    });
    send("DRSD", { reason: 1 });
    assert.equal(raceStore.state.drsEnabled, false);
    send("DRSE");
    assert.equal(raceStore.state.drsEnabled, true);
    send("FTLP", { vehicleIdx: 4, lapTime: 89.5 });
    assert.deepEqual(raceStore.state.fastestLapEvent, {
      carIndex: 4,
      lapTimeSeconds: 89.5,
    });
    send("CHQF");
    assert.equal(raceStore.state.chequeredFlag, true);
  });

  it("flashback clears actionable penalties and LapData re-syncs the truth", () => {
    // Penalty in the original timeline.
    processPacket(
      raceStore.state,
      createEventPacket({
        m_eventStringCode: "PENA",
        m_eventDetails: { vehicleIdx: 0, penaltyType: 0 },
      })
    );
    assert.deepEqual(raceStore.state.playerPenalties, ["Drive through"]);
    // Flashback rewinds past it.
    processPacket(
      raceStore.state,
      createEventPacket({
        m_eventStringCode: "FLBK",
        m_eventDetails: {
          flashbackFrameIdentifier: 900,
          flashbackSessionTime: 300.5,
        },
      })
    );
    const s = raceStore.state;
    assert.equal(s.flashbackCount, 1);
    assert.equal(s.lastFlashback.sessionTime, 300.5);
    assert.deepEqual(s.playerPenalties, []);
    assert.equal(s.penaltiesResyncPending, true);
    // New timeline: no unserved penalties — stays empty, resync done.
    processPacket(
      raceStore.state,
      createLapDataPacket({
        carOverrides: {
          0: {
            m_carPosition: 7,
            m_penalties: 0,
            m_numUnservedDriveThroughPens: 0,
            m_numUnservedStopGoPens: 0,
          },
        },
      })
    );
    assert.deepEqual(s.playerPenalties, []);
    assert.equal(s.penaltiesResyncPending, false);
  });

  it("flashback before a penalty that still exists rebuilds it from counts", () => {
    processPacket(
      raceStore.state,
      createEventPacket({
        m_eventStringCode: "FLBK",
        m_eventDetails: {
          flashbackFrameIdentifier: 1,
          flashbackSessionTime: 10,
        },
      })
    );
    processPacket(
      raceStore.state,
      createLapDataPacket({
        carOverrides: {
          0: {
            m_carPosition: 7,
            m_numUnservedDriveThroughPens: 1,
            m_numUnservedStopGoPens: 1,
          },
        },
      })
    );
    assert.deepEqual(raceStore.state.playerPenalties, [
      "Drive through",
      "Stop and go",
    ]);
  });

  it("flashback voids open advice in the log instead of followed/overridden", () => {
    const lines = [];
    const logger = createAdviceLogger({
      dir: "/tmp/pitai-test-logs",
      appendLine: (line) => lines.push(JSON.parse(line)),
    });
    const base = {
      sessionUID: "uid-1",
      sessionProfile: { family: "race" },
      currentLap: 5,
      numPitStopsTaken: 0,
      flashbackCount: 0,
      pitStatus: "",
      pitStatusCode: 0,
    };
    logger.recordAdvice({
      source: "manual",
      advice: {
        kind: "race",
        strategy: { lapToBox: 6, newTires: "Hard", explanation: "box soon" },
      },
      state: base,
    });
    // Driver boxes in the rewound timeline, then flashbacks: the stop
    // must not count as "followed".
    const outcome = logger.observeState({
      ...base,
      currentLap: 6,
      numPitStopsTaken: 1,
      flashbackCount: 1,
    });
    assert.equal(outcome.outcome, "void-flashback");
    assert.equal(logger.hasPendingAdvice, false);
    assert.equal(lines.at(-1).outcome, "void-flashback");
  });
});
