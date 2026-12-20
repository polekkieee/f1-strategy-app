import { spacing } from "../ui/theme";

/**
 * Safe-area layout math (pure, testable).
 *
 * The dash root used fixed horizontal padding (16pt compact / 20pt),
 * which is far less than the landscape notch inset on notched iPhones
 * (~47pt on iPhone 13 Pro): text at the left/right edges was clipped by
 * the rounded corners and the front-camera/sensor area. Padding is now
 * derived from the real device insets, per side — in landscape the notch
 * sits on one side and the home indicator on the other, and flipping the
 * phone swaps them, so symmetric fixed padding can never be right.
 *
 * Rule per side: the larger of the design gutter for the tier and the
 * device inset plus a small breathing margin, so content never touches
 * the safe-area boundary itself and devices without a notch keep the
 * original design padding.
 */
export interface EdgeInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export const ZERO_INSETS: EdgeInsets = { top: 0, bottom: 0, left: 0, right: 0 };

/** Breathing room between the safe-area boundary and the content. */
export const SAFE_AREA_MARGIN = spacing.xs;

export interface DashPadding {
  paddingTop: number;
  paddingBottom: number;
  paddingLeft: number;
  paddingRight: number;
}

const side = (inset: number, gutter: number) =>
  inset > 0 ? Math.max(gutter, inset + SAFE_AREA_MARGIN) : gutter;

export function dashPadding(
  insets: EdgeInsets,
  tier: { compact: boolean; portrait: boolean }
): DashPadding {
  const horizontal = tier.portrait
    ? spacing.lg
    : tier.compact
      ? spacing.xl
      : spacing.xxl;
  const vertical = tier.portrait
    ? spacing.lg
    : tier.compact
      ? spacing.xxs
      : spacing.md;
  return {
    paddingLeft: side(insets.left, horizontal),
    paddingRight: side(insets.right, horizontal),
    paddingTop: side(insets.top, vertical),
    paddingBottom: side(insets.bottom, vertical),
  };
}

/**
 * Padding for the right slide-over sheets. The sheet background bleeds to
 * the screen edge; its content (title, CLOSE/DISMISS, rows) stays inside
 * the safe area on the right (notch/home-indicator side) and vertically.
 * The left side faces the dismiss area, so it only needs the design
 * gutter.
 */
export function sheetPadding(insets: EdgeInsets): DashPadding {
  return {
    paddingLeft: spacing.xxl,
    paddingRight: side(insets.right, spacing.xxl),
    paddingTop: side(insets.top, spacing.xl),
    paddingBottom: side(insets.bottom, spacing.lg),
  };
}
