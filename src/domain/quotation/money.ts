/**
 * Quotation money — the canonical arithmetic.
 *
 * ## WHY THIS LIVES IN THE DOMAIN
 *
 * There used to be TWO `computeTotals` implementations: one in
 * `domain/quotation/rules.ts` and one in
 * `infrastructure/domain-support/quotation-utils.ts`. They agreed on the
 * totals block but NOT on the per-line discount allocation — and the
 * printed document uses the allocating version, because it renders the
 * per-line rows beside the Totals block. With two implementations the rows
 * and the summary could disagree to the cent.
 *
 * There is now ONE implementation: this file. `rules.ts` re-exports it,
 * and `infrastructure/domain-support/quotation-utils.ts` re-exports it
 * too, so every existing import path keeps working and the three can
 * never diverge.
 *
 * ## WHY IT IS NOT IN `infrastructure/`
 *
 * The money rules are business rules, not adapter concerns. The backend
 * mirrors them exactly — see `allocate_discounts` / `compute_totals` in
 * `app/domains/quotations/service.py` — so the server's numbers, the
 * wizard's live numbers and the printed document's numbers must all agree.
 * A rule that only one side can reach is a rule that will drift.
 *
 * ## THE ALGORITHM
 *
 * subtotal → discount (clamped to the subtotal) → VAT → total, each step
 * rounded to 2dp so the stored values match what the printout displays.
 *
 * A FIXED SAR discount cannot be repeated per line — that would charge the
 * full amount once per row — so it is spread across the lines by gross
 * share. The last line absorbs the rounding remainder, so the allocations
 * sum to the total discount exactly.
 */

import type { QuotationLineItem } from "./model";

/** ZATCA standard output VAT rate. */
export const VAT_RATE = 0.15;

/** Default days a quotation remains valid from issue. */
export const DEFAULT_VALIDITY_DAYS = 14;

export interface QuotationTotals {
  readonly subtotal: number;
  readonly discountAmount: number;
  /** Net after discount (pre-VAT). */
  readonly net: number;
  readonly vatAmount: number;
  readonly total: number;
}

/** One printed row of the items table, with the discount already applied. */
export interface QuotationLineTotals {
  /** quantity × unitPrice, before discount. */
  readonly gross: number;
  /** Discount allocated to this line. */
  readonly discount: number;
  /** gross − discount. */
  readonly net: number;
  /** VAT on this line's net amount. */
  readonly vatAmount: number;
  /** net + vatAmount — what the client pays for this line. */
  readonly vatTotal: number;
}

function clampNumber(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Allocate the quotation-level discount across the lines, proportionally to
 * each line's gross amount.
 *
 * A percent discount distributes naturally; a FIXED SAR amount cannot be
 * repeated per line (that would charge the full amount once per row), so it
 * is spread by gross share. The last line absorbs the rounding remainder so
 * the allocations sum to the total discount exactly.
 */
export function allocateDiscounts(
  lineItems: readonly QuotationLineItem[],
  discountType: "percent" | "fixed",
  discountValue: number,
): {
  gross: number[];
  discounts: number[];
  subtotal: number;
  discountAmount: number;
} {
  const gross = lineItems.map((li) => {
    const qty = Number.isFinite(li.quantity) ? li.quantity : 0;
    const price = Number.isFinite(li.unitPrice) ? li.unitPrice : 0;
    const computed = round2(qty * price);
    // Fall back to the stored line total when the inputs are unusable, so a
    // hand-edited row still contributes to the subtotal.
    if (computed === 0 && Number.isFinite(li.lineTotal) && li.lineTotal !== 0) {
      return round2(li.lineTotal);
    }
    return computed;
  });

  const subtotal = round2(gross.reduce((s, g) => s + g, 0));

  const rawDiscount =
    discountType === "percent"
      ? subtotal * (clampNumber(discountValue, 0, 100) / 100)
      : clampNumber(discountValue, 0, Number.POSITIVE_INFINITY);
  const discountAmount = round2(Math.min(rawDiscount, subtotal));

  if (gross.length === 0 || discountAmount === 0) {
    return { gross, discounts: gross.map(() => 0), subtotal, discountAmount: 0 };
  }

  const discounts: number[] = [];
  let allocated = 0;
  for (let i = 0; i < gross.length; i++) {
    const isLast = i === gross.length - 1;
    const share = subtotal > 0 ? gross[i] / subtotal : 0;
    const amount = isLast
      ? round2(discountAmount - allocated)
      : round2(discountAmount * share);
    discounts.push(amount);
    allocated = round2(allocated + amount);
  }

  return { gross, discounts, subtotal, discountAmount };
}

/**
 * Per-line totals for the printed items table. Shares its allocation with
 * `computeTotals`, so the rows and the Totals block always agree.
 */
export function computeLineTotals(
  lineItems: readonly QuotationLineItem[],
  discountType: "percent" | "fixed",
  discountValue: number,
  vatRate: number = VAT_RATE,
): QuotationLineTotals[] {
  const { gross, discounts } = allocateDiscounts(
    lineItems,
    discountType,
    discountValue,
  );
  return gross.map((g, i) => {
    const discount = discounts[i];
    const net = round2(g - discount);
    const vatAmount = round2(net * vatRate);
    return {
      gross: g,
      discount,
      net,
      vatAmount,
      vatTotal: round2(net + vatAmount),
    };
  });
}

/**
 * Compute subtotal → discount → VAT → total. All values are rounded to 2dp
 * to match how the printout / PDF will display them.
 *
 * The totals are derived FROM the per-line allocation (rather than computed
 * independently) so the printed rows and this summary reconcile to the cent.
 *
 * Edge cases handled here (each one a real defect surface):
 *  - a non-finite `lineTotal` contributes 0 rather than NaN-poisoning
 *    subtotal
 *  - a discount can never exceed the subtotal
 *  - a negative or >100 percent discount is clamped rather than trusted
 */
export function computeTotals(
  lineItems: readonly QuotationLineItem[],
  discountType: "percent" | "fixed",
  discountValue: number,
  vatRate: number = VAT_RATE,
): QuotationTotals {
  const rows = computeLineTotals(lineItems, discountType, discountValue, vatRate);

  return {
    subtotal: round2(rows.reduce((s, r) => s + r.gross, 0)),
    discountAmount: round2(rows.reduce((s, r) => s + r.discount, 0)),
    net: round2(rows.reduce((s, r) => s + r.net, 0)),
    vatAmount: round2(rows.reduce((s, r) => s + r.vatAmount, 0)),
    total: round2(rows.reduce((s, r) => s + r.vatTotal, 0)),
  };
}
