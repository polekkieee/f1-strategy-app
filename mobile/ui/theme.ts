/**
 * PitAI design system — single source of truth for colour, spacing, shape
 * and type on the dash and in the sheets.
 *
 * Colour semantics (motorsport, one colour = one meaning, never colour
 * alone — every coloured value also carries a sign or label):
 *   good   green  gain / personal best / track clear / on schedule
 *   bad    red    loss / danger (never a decorative accent)
 *   warn   amber  caution / SC / VSC / a margin that is shrinking
 *   purple        fastest sector/lap only
 *   blue          blue flag / wet / cold tyres
 *   accent teal   PitAI itself (AI verdict, prompts) — chosen so it cannot
 *                 be confused with a flag or a compound colour
 *   compound      only as a chip/ring with its letter (S/M/H/I/W),
 *                 never as a whole-card fill
 *
 * Every text colour below clears 4.5:1 contrast on `bg` and `panel`
 * (asserted in test/dashData.test.ts via contrastRatio()).
 */
export const palette = {
  bg: "#05070B", // near-black race room
  panel: "#0C1017",
  panelRaised: "#141A26",
  border: "#232B3A",
  borderStrong: "#37455E",
  text: "#F2F5F9", // off-white
  muted: "#A9B4C6",
  faint: "#8E9BB0",
  accent: "#1FD6C1", // PitAI teal
  onAccent: "#03211C",
  good: "#2EE66B",
  onGood: "#03211C",
  warn: "#FFB224",
  onWarn: "#241600",
  bad: "#FF4757",
  onBad: "#2B0508",
  purple: "#C77DFF",
  blue: "#4DA3FF",
  scrim: "rgba(3, 5, 9, 0.82)",
  accentTint: "rgba(31, 214, 193, 0.14)",
  goodTint: "rgba(46, 230, 107, 0.14)",
  warnTint: "rgba(255, 178, 36, 0.16)",
  badTint: "rgba(255, 71, 87, 0.16)",
  blueTint: "rgba(77, 163, 255, 0.16)",
} as const;

/** Compound colours — chip/ring use only, always paired with the letter. */
export const compoundPalette = {
  soft: "#FF4757",
  medium: "#FFD60A",
  hard: "#F2F5F9",
  inter: "#2EE66B",
  wet: "#4DA3FF",
  unknown: "#8E9BB0",
} as const;

export type CompoundKey = keyof typeof compoundPalette;

export function compoundKey(compound: string | null | undefined): CompoundKey {
  const k = (compound ?? "").trim().toUpperCase();
  if (!k) return "unknown";
  if (k.includes("SOFT") || k === "S") return "soft";
  if (k.includes("MEDIUM") || k === "M") return "medium";
  if (k.includes("HARD") || k === "H") return "hard";
  if (k.includes("INTER") || k === "I") return "inter";
  if (k.includes("WET") || k === "W") return "wet";
  return "unknown";
}

export function compoundColor(compound: string | null | undefined): string {
  return compoundPalette[compoundKey(compound)];
}

/** Single-letter compound code for chips: S / M / H / I / W (C1–C5 pass through). */
export function compoundLetter(compound: string | null | undefined): string {
  const raw = (compound ?? "").trim();
  if (!raw) return "—";
  switch (compoundKey(raw)) {
    case "soft":
      return "S";
    case "medium":
      return "M";
    case "hard":
      return "H";
    case "inter":
      return "I";
    case "wet":
      return "W";
    default:
      return raw.toUpperCase().slice(0, 2);
  }
}

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 6,
  md: 8,
  lg: 12,
  xl: 16,
  xxl: 20,
  xxxl: 24,
} as const;

/** Motorsport shapes: small radii, near-square panels. */
export const radii = {
  none: 0,
  sm: 2,
  md: 4,
  lg: 6,
  pill: 999,
} as const;

/**
 * Diagonal accent strip (skewed tab) — the dash's signature shape, doable
 * in plain RN without SVG. Spread into a small View's style.
 */
export const diagonalStrip = {
  width: 16,
  height: 4,
  transform: [{ skewX: "-24deg" }],
} as const;

/** Tabular figures everywhere a number can tick — nothing may jitter. */
export const tabularNums: { fontVariant: ["tabular-nums"] } = {
  fontVariant: ["tabular-nums"],
};

/**
 * Type scale for a 390pt-tall landscape phone. `compact` is the tier for
 * low landscape heights (< 480pt, e.g. 844×390 and 740×360).
 */
export const type = {
  label: { fontSize: 11, letterSpacing: 1.4, fontWeight: "800" },
  labelCompact: { fontSize: 10, letterSpacing: 1.2, fontWeight: "800" },
  caption: { fontSize: 12, fontWeight: "600" },
  body: { fontSize: 14, fontWeight: "600" },
  secondary: { fontSize: 20, fontWeight: "800" },
  secondaryCompact: { fontSize: 18, fontWeight: "800" },
  primary: { fontSize: 32, fontWeight: "900" },
  primaryCompact: { fontSize: 28, fontWeight: "900" },
  verdict: { fontSize: 44, fontWeight: "900" },
  verdictCompact: { fontSize: 34, fontWeight: "900" },
  position: { fontSize: 56, fontWeight: "900" },
  positionCompact: { fontSize: 44, fontWeight: "900" },
} as const;

/** WCAG contrast ratio between two #RRGGBB colours (pure, unit-tested). */
export function contrastRatio(a: string, b: string): number {
  const luminance = (hex: string) => {
    const h = hex.replace("#", "");
    const channel = (i: number) => {
      const c = parseInt(h.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  };
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Backwards-compatible colour names for utils (fuel/tyre thresholds) and
 * any remaining callers. New code should use `palette` directly.
 */
export const colors = {
  bg: palette.bg,
  card: palette.panel,
  border: palette.border,
  text: palette.text,
  muted: palette.muted,
  good: palette.good,
  warn: palette.warn,
  bad: palette.bad,
  accent: palette.accent,
} as const;
