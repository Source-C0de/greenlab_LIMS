/**
 * Quotation module — pre-sale price quotes.
 *
 * A quotation carries a snapshot of the client (so future edits to the
 * client table don't rewrite issued quotations), one or more line items
 * drawn either from the specification catalog or typed ad-hoc, and the
 * standard ZATCA 15% VAT math.
 *
 * ## THE TYPES LIVE IN THE DOMAIN
 *
 * The model used to be declared here and mirrored in
 * `domain/quotation/model.ts` — two declarations of the same shape that
 * had already drifted once (the domain mirror was missing the `reissued`
 * status and the `draftNumber` field). There is now ONE declaration:
 * `domain/quotation/model.ts`. This module re-exports it, so every
 * existing import path keeps working and the two can never diverge again.
 *
 * ## Lifecycle
 *
 *   draft → issued → expired | superseded
 *
 * `reissued` marks a quotation that was re-issued in place of a previous
 * version; `superseded` marks the version it replaced.
 *
 * `rejected` marks a version the lab sent back. It is a MODIFIER on
 * `issued`/`reissued` rather than a later stage — a rejected quotation is
 * still the current version, so it can still be reissued, approved or
 * re-rejected. Approving it restores the status it had before.
 *
 * ## DRAFTS ARE SERVER RECORDS
 *
 * A draft used to live in browser localStorage so a BDM could walk away
 * mid-edit and resume. The port is now backed by the backend, where a
 * draft is a row with `status === "draft"` — so the localStorage draft
 * store was retired and the draft counter lives with the data.
 */

import type { Quotation } from "@/domain/quotation/model";

export type {
  Quotation,
  QuotationClientSnapshot,
  QuotationLineItem,
  QuotationStatus,
} from "@/domain/quotation/model";

/** Mutable module-level array. New issued quotations are pushed at runtime. */
export const mockQuotations: Quotation[] = [];
