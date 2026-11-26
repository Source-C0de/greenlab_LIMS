/**
 * Quotation domain rules.
 *
 * ## WHY THIS MODULE RE-EXPORTS RATHER THAN IMPLEMENTS
 *
 * There used to be TWO `computeTotals` implementations: this one and the
 * one in `infrastructure/domain-support/quotation-utils.ts`. They agreed on
 * the totals block but NOT on the per-line discount allocation — and the
 * printed document uses the allocating version, because it renders the
 * per-line rows beside the Totals block. With two implementations, the rows
 * and the summary could disagree to the cent.
 *
 * There is now ONE implementation: `money.ts` — which lives in the DOMAIN
 * layer, because these are business rules rather than adapter concerns.
 * This module re-exports it, and so does `quotation-utils.ts`, so every
 * existing import path keeps working and the three can never diverge.
 *
 * The backend mirrors the same algorithm — see `allocate_discounts` /
 * `compute_totals` in `app/domains/quotations/service.py` — so the server's
 * numbers and the printed document's numbers agree.
 *
 * `isExpired` and `canTransition` remain here: they are pure DOMAIN rules
 * with no wire representation, so they have no counterpart in the
 * infrastructure module.
 */

import type { Quotation } from "./model";

export {
  allocateDiscounts,
  computeLineTotals,
  computeTotals,
  DEFAULT_VALIDITY_DAYS,
  VAT_RATE,
} from "./money";

export type {
  QuotationLineTotals,
  QuotationTotals,
} from "./money";

/** A quotation past its validity window is expired, whatever its stored status. */
export function isExpired(
  quotation: Pick<Quotation, "validUntil" | "status">,
  today: string = new Date().toISOString().slice(0, 10),
): boolean {
  if (quotation.status === "superseded") return true;
  return quotation.validUntil < today;
}

/**
 * Status transition guard. Only these transitions are legal:
 *   draft → issued
 *   issued → expired | superseded
 *   expired → superseded
 *
 * `reissued` is a terminal status like `superseded` — nothing produces it
 * yet (there is no reissue action), so it has no outgoing transition.
 */
export function canTransition(
  from: Quotation["status"],
  to: Quotation["status"],
): boolean {
  if (from === to) return false;
  switch (from) {
    case "draft":
      return to === "issued";
    case "issued":
      return to === "expired" || to === "superseded";
    case "expired":
      return to === "superseded";
    case "superseded":
    case "reissued":
      return false;
  }
}
