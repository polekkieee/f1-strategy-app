import type { SessionFamily, SessionProfile } from "../store/useRaceStore";

/** Test/dev helper mirroring backend/sessionProfile.js capabilities. */
export function profileForFamily(
  family: SessionFamily,
  overrides: Partial<SessionProfile> = {}
): SessionProfile {
  const base: Record<SessionFamily, SessionProfile> = {
    race: {
      family,
      sessionTypeId: 15,
      cutPosition: null,
      hasPitStops: true,
      hasRivals: true,
      hasFuelStrategy: true,
      isTimedSession: false,
      aiMode: "race",
      isOneShot: false,
    },
    qualifying: {
      family,
      sessionTypeId: 5,
      cutPosition: 15,
      hasPitStops: false,
      hasRivals: true,
      hasFuelStrategy: false,
      isTimedSession: true,
      aiMode: "quali",
      isOneShot: false,
    },
    practice: {
      family,
      sessionTypeId: 1,
      cutPosition: null,
      hasPitStops: false,
      hasRivals: false,
      hasFuelStrategy: false,
      isTimedSession: true,
      aiMode: "none",
      isOneShot: false,
    },
    "time-trial": {
      family,
      sessionTypeId: 18,
      cutPosition: null,
      hasPitStops: false,
      hasRivals: false,
      hasFuelStrategy: false,
      isTimedSession: false,
      aiMode: "none",
      isOneShot: false,
    },
    unknown: {
      family,
      sessionTypeId: 0,
      cutPosition: null,
      hasPitStops: false,
      hasRivals: false,
      hasFuelStrategy: false,
      isTimedSession: false,
      aiMode: "none",
      isOneShot: false,
    },
  };
  return { ...base[family], ...overrides };
}
