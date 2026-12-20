import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  dashPadding,
  sheetPadding,
  SAFE_AREA_MARGIN,
  ZERO_INSETS,
} from "../utils/safeArea";
import { spacing } from "../ui/theme";

/**
 * Safe-area mapping is device-agnostic: platform insets in, padding out.
 * Scenarios cover notch on either side, no notch, home-indicator-only,
 * and oversized insets — no device table anywhere.
 */
describe("dashPadding", () => {
  it("keeps the design gutter on devices without a notch", () => {
    assert.deepEqual(
      dashPadding(ZERO_INSETS, { compact: true, portrait: false }),
      {
        paddingLeft: spacing.xl,
        paddingRight: spacing.xl,
        paddingTop: spacing.xxs,
        paddingBottom: spacing.xxs,
      }
    );
    assert.deepEqual(
      dashPadding(ZERO_INSETS, { compact: false, portrait: false }),
      {
        paddingLeft: spacing.xxl,
        paddingRight: spacing.xxl,
        paddingTop: spacing.md,
        paddingBottom: spacing.md,
      }
    );
  });

  it("clears a notch on the left, home indicator at the bottom", () => {
    const pad = dashPadding(
      { top: 0, bottom: 21, left: 47, right: 47 },
      { compact: true, portrait: false }
    );
    assert.equal(pad.paddingLeft, 47 + SAFE_AREA_MARGIN);
    assert.equal(pad.paddingRight, 47 + SAFE_AREA_MARGIN);
    assert.equal(pad.paddingBottom, 21 + SAFE_AREA_MARGIN);
    assert.equal(pad.paddingTop, spacing.xxs);
  });

  it("is asymmetric when insets are: notch side gets more than the other", () => {
    const notchLeft = dashPadding(
      { top: 0, bottom: 0, left: 59, right: 0 },
      { compact: true, portrait: false }
    );
    assert.equal(notchLeft.paddingLeft, 59 + SAFE_AREA_MARGIN);
    assert.equal(notchLeft.paddingRight, spacing.xl);

    const notchRight = dashPadding(
      { top: 0, bottom: 0, left: 0, right: 59 },
      { compact: true, portrait: false }
    );
    assert.equal(notchRight.paddingRight, 59 + SAFE_AREA_MARGIN);
    assert.equal(notchRight.paddingLeft, spacing.xl);
  });

  it("handles bottom-only insets (gesture bar / home indicator)", () => {
    const pad = dashPadding(
      { top: 0, bottom: 24, left: 0, right: 0 },
      { compact: false, portrait: false }
    );
    assert.equal(pad.paddingBottom, 24 + SAFE_AREA_MARGIN);
    assert.equal(pad.paddingLeft, spacing.xxl);
  });

  it("portrait: top inset (notch/Dynamic Island) wins over the gutter", () => {
    const pad = dashPadding(
      { top: 59, bottom: 34, left: 0, right: 0 },
      { compact: false, portrait: true }
    );
    assert.equal(pad.paddingTop, 59 + SAFE_AREA_MARGIN);
    assert.equal(pad.paddingBottom, 34 + SAFE_AREA_MARGIN);
    assert.equal(pad.paddingLeft, spacing.lg);
    assert.equal(pad.paddingRight, spacing.lg);
  });

  it("never shrinks below the gutter and ignores negative insets", () => {
    const pad = dashPadding(
      { top: -5, bottom: 2, left: 3, right: 0 },
      { compact: true, portrait: false }
    );
    assert.equal(pad.paddingLeft, spacing.xl);
    assert.equal(pad.paddingTop, spacing.xxs);
    // a real (small) inset still gets its breathing margin
    assert.equal(pad.paddingBottom, 2 + SAFE_AREA_MARGIN);
  });
});

describe("sheetPadding", () => {
  it("keeps sheet content inside the right safe area, background bleeds", () => {
    const pad = sheetPadding({ top: 0, bottom: 21, left: 47, right: 47 });
    assert.equal(pad.paddingRight, 47 + SAFE_AREA_MARGIN);
    assert.equal(pad.paddingBottom, 21 + SAFE_AREA_MARGIN);
    assert.equal(pad.paddingLeft, spacing.xxl);
    assert.equal(pad.paddingTop, spacing.xl);
  });

  it("falls back to design gutters without insets", () => {
    assert.deepEqual(sheetPadding(ZERO_INSETS), {
      paddingLeft: spacing.xxl,
      paddingRight: spacing.xxl,
      paddingTop: spacing.xl,
      paddingBottom: spacing.lg,
    });
  });
});
