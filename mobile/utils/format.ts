/**
 * The one lap-time formatter for all of PitAI (Sam's rule): full lap
 * times are always m:ss.mmm (e.g. 1:19.998), never decimal seconds.
 * Input is seconds. Rounding carries into the next minute, so
 * 79.9996 renders 1:20.000, not 1:19.1000.
 */
export function formatLapTime(t: number | null | undefined): string {
  if (!t || t <= 0 || !Number.isFinite(t)) return "--:--.---";
  const totalMs = Math.round(t * 1000);
  const m = Math.floor(totalMs / 60000);
  const s = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${m}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

// ASSUMPTION: gaps in seconds, 0 = no car there
export const formatGap = (g: number, sign: "+" | "-") =>
  g > 0 ? `${sign}${g.toFixed(3)}` : "—";

export function formatCompound(visual?: string, actual?: string): string {
  const v = (visual || "").trim();
  const a = (actual || "").trim();

  if (v && a && v.toUpperCase() !== a.toUpperCase()) {
    return `${v} (${a})`;
  }
  return v || a || "—";
}

export function formatTyreAgeDisplay(
  age: number,
  visualCompound: string,
  actualCompound: string,
  showActual: boolean
): string {
  const visual = (visualCompound || "").trim();
  const actual = (actualCompound || "").trim();
  const ageLabel = `${age} ${age === 1 ? "LAP" : "LAPS"}`;

  if (showActual && actual && actual.toUpperCase() !== visual.toUpperCase()) {
    return `(${actual.toUpperCase()}) · ${ageLabel}`;
  }

  return ageLabel;
}
