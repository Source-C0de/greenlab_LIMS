/**
 * Currency formatting.
 *
 * The app's money is Saudi Riyals (SAR). Several pages used to inline
 * `SAR ${n.toLocaleString()}` — with the decimal count differing between
 * them — so the same amount rendered two ways on two screens. This module
 * owns the format once.
 */

/** The app's currency. */
const CURRENCY = "SAR";

/**
 * Format a number as Saudi Riyals.
 *
 * `fractionDigits` is explicit because the callers genuinely differ: a
 * quotation's line total shows cents, a dashboard's revenue tile shows
 * whole riyals.
 *
 * A non-finite input (`NaN`, `Infinity`) renders as `0` rather than
 * `SAR NaN` — a corrupt number should not be able to put the literal text
 * "NaN" on an invoice.
 */
export function formatSAR(n: number, fractionDigits = 2): string {
  const safe = Number.isFinite(n) ? n : 0;
  return `${CURRENCY} ${safe.toLocaleString(undefined, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })}`;
}

/**
 * Format just the digits — useful for `<input>` value bindings, where the
 * currency symbol belongs to the field's adornment, not its value.
 */
export function formatNumber(n: number, fractionDigits = 2): string {
  const safe = Number.isFinite(n) ? n : 0;
  return safe.toLocaleString(undefined, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}
