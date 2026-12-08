/**
 * Quotation domain model.
 *
 * This is THE model — the one declaration of a quotation's shape. It used
 * to be duplicated in `infrastructure/mock/data/quotations.ts`, and the two
 * copies had already drifted once (the domain mirror was missing the
 * `reissued` status and the `draftNumber` field). The mock data module now
 * re-exports these types, so there is exactly one definition and the two
 * can never diverge again.
 *
 * The money arithmetic lives in `money.ts` — the canonical implementation,
 * re-exported by `rules.ts` and by
 * `infrastructure/domain-support/quotation-utils.ts`.
 *
 * `maskedQuotationNumber()` below is the PRINTED form of the identifier —
 * a random token, not the real number.
 *
 * THE THREE IDENTIFIERS. A quotation carries three, and conflating them is
 * a real defect surface:
 *
 *   id           `QUO-YYYY-NNNN`   the ISSUED number — what the client sees
 *   draftNumber  `QUO-YYYY-DNNNN`  the draft's own display number
 *   draftId      `m8x2k3p-9fj2a1`  the internal uid — NEVER displayed
 *
 * Any surface that shows a quotation identifier MUST read `id ??
 * draftNumber` — never `draftId`. The uid looks like a database id and is
 * meaningless to a reader. `quotationNumber()` below is that rule, written
 * down once.
 */

import { randomToken } from "@/shared/lib/random-token";

export type QuotationStatus =
  | "draft"
  | "issued"
  | "expired"
  | "superseded"
  | "reissued"
  | "rejected";

/**
 * The bilingual label for each quotation status.
 *
 * The list page's badge and the printed document's status line must read
 * identically — a reader comparing the two would otherwise see two
 * different words for the same state. Both surfaces read this map.
 */
export const QUOTATION_STATUS_LABELS: Record<
  QuotationStatus,
  { en: string; ar: string }
> = {
  draft: { en: "Draft", ar: "مسودة" },
  issued: { en: "Issued", ar: "صادر" },
  expired: { en: "Expired", ar: "منتهي" },
  superseded: { en: "Superseded", ar: "ملغى" },
  reissued: { en: "Reissued", ar: "أُعيد إصداره" },
  rejected: { en: "Rejected", ar: "مرفوض" },
};

/**
 * The statuses a quotation's LIFECYCLE actions apply to — the ones that
 * may be approved, rejected or reissued.
 *
 * A DRAFT has nothing to sign off — it is not yet a document anybody
 * holds. A SUPERSEDED quotation is history: it is the version the client
 * already has, and its content is frozen forever.
 *
 * A REJECTED quotation is INCLUDED: it is still the current version, and
 * sending a corrected one (reissue), overriding the rejection (approve)
 * or recording a new one (reject again) are all still sensible.
 *
 * This is the ONE place the rule is written down — the mock repository's
 * `isIssued` and the detail page's `canAct` both read it. The backend
 * keeps its own copy as `_LIFECYCLE_STATUSES` in
 * `app/domains/quotations/service.py`; the two are pinned by
 * `backend/tests/test_quotation_enums.py`.
 */
export const LIFECYCLE_STATUSES: ReadonlySet<QuotationStatus> = new Set([
  "issued",
  "reissued",
  "rejected",
]);

export interface QuotationLineItem {
  /** Local uid. */
  readonly id: string;
  readonly source: "catalog" | "custom";
  /**
   * Specification id when `source === "catalog"`; null for custom lines.
   *
   * NULL for lines picked from the TEST LIST — the Test List's `spec` field
   * is free text (e.g. "Drinking Water"), not a specification id, and the
   * backend has no quotation domain to enforce a foreign key either way.
   */
  readonly specificationId: string | null;
  /** Display name — copied from the spec at add time, typed for custom. */
  readonly name: string;
  /**
   * Catalog code of the source. Catalog only.
   *
   * For a line picked from the TEST LIST this carries the TEST's code
   * (e.g. `TC-MB-001`), not a specification code — the wire contract has no
   * `test_code` column, and `spec_code` is the field that round-trips.
   */
  readonly specCode?: string;
  /** Human-readable product name from the source specification. Catalog only. */
  readonly productName?: string;
  readonly description?: string;
  /** Always >= 1. */
  readonly quantity: number;
  /** Unit price in SAR. */
  readonly unitPrice: number;
  /** quantity * unitPrice. Stored so list view can sort/filter. */
  readonly lineTotal: number;
}

export interface QuotationClientSnapshot {
  readonly nameEn: string;
  readonly nameAr?: string;
  /** Client's own 15-digit ZATCA VAT registration number. */
  readonly vatNo?: string;
  /** Full postal address line, shown in the quotation's client-info block. */
  readonly address?: string;
  /** City, shown alongside the address. */
  readonly city?: string;
  /** Mobile / contact number. Copied from the client's `contactPhone`. */
  readonly mobile?: string;
  /** Building name or number (e.g. "Exit 7", "Savola Tower"). */
  readonly building?: string;
  /** District / area / street (e.g. "Al Kharj Road"). */
  readonly area?: string;
  /** Postal code (Saudi: 5 digits, e.g. "11432"). */
  readonly postalCode?: string;
  /** Country name. Saudi clients: "Kingdom of Saudi Arabia". */
  readonly country?: string;
  readonly contactPerson?: string;
  readonly email?: string;
  /** Office landline. Distinct from `mobile`. */
  readonly phone?: string;
}

export interface Quotation {
  /**
   * `QUO-YYYY-NNNN` — the ISSUED number, allocated by the server when the
   * quotation is issued. Absent while the quotation is a draft.
   */
  readonly id?: string;
  /**
   * `QUO-YYYY-DNNNN` — the DRAFT's own display number.
   *
   * The `D` marker keeps a draft number from ever being mistaken for an
   * issued quotation number. Exactly one of `id` and `draftNumber` is set
   * at a time: issuing retires the draft number.
   */
  readonly draftNumber?: string;
  /**
   * The internal uid — the localStorage key in mock mode, the row's UUID in
   * API mode. NEVER display it; read `id ?? draftNumber` instead.
   */
  readonly draftId?: string;

  /** Live client id (may differ from the snapshot if the client was edited). */
  readonly clientId: string;
  /** Frozen at issue time so the printout stays stable. */
  readonly clientSnapshot: QuotationClientSnapshot;

  /** Source Technical Evaluation id, when created from an approved TE. */
  readonly workOrderId?: string;

  readonly lineItems: readonly QuotationLineItem[];

  readonly subtotal: number;
  readonly discountType: "percent" | "fixed";
  /** 0..100 for percent; >= 0 (SAR) for fixed. */
  readonly discountValue: number;
  readonly discountAmount: number;
  /** 0.15 per ZATCA. */
  readonly vatRate: number;
  readonly vatAmount: number;
  readonly total: number;

  readonly notes?: string;
  readonly terms?: string;
  readonly paymentTerms?: string;
  /**
   * The requirements the customer must provide, one entry per ruled line.
   *
   * An ARRAY, not a blob: the document's paginator splits this section BY
   * ROW — it measures each ruled line's height and hands each page a
   * `{from, to}` index range. A newline-joined string would have to be
   * re-split at render time, so the split point would come from character
   * offsets while the rows are laid out from pixel offsets, and the two
   * would disagree on any requirement that wraps.
   *
   * An entry is ONE ruled line's text and may be empty — an empty entry is
   * a ruled line the customer may write on by hand. The array is stored
   * VERBATIM: entries are never trimmed or removed, so a requirement typed
   * on the fifth line stays on the fifth line after a reload.
   */
  readonly clientRequirements?: readonly string[];
  readonly subject?: string;

  readonly status: QuotationStatus;
  /** YYYY-MM-DD */
  readonly issueDate: string;
  /** YYYY-MM-DD */
  readonly validUntil: string;

  readonly createdAt: string;
  readonly updatedAt: string;
  /** Username of the BDM who created/issued it. */
  readonly createdBy: string;
  /** Id of the BDM responsible for approving it. */
  readonly approvedBy?: string;
  /** When the sign-off happened. Absent until it is approved. */
  readonly approvedAt?: string;
  /** Who rejected it. Absent unless it was rejected. */
  readonly rejectedBy?: string;
  /** When it was rejected. Absent unless it was rejected. */
  readonly rejectedAt?: string;
  /** WHY it was rejected. Required whenever `rejectedBy` is set. */
  readonly rejectionReason?: string;
  /**
   * The organised number of the quotation this one REISSUED.
   *
   * A reissue is a NEW quotation, not an edit of the old one: the original
   * is preserved and stays `issued` until the new version is itself
   * issued, and this one carries a fresh number plus a link back to it.
   *
   * The link is written when the reissue DRAFT is created, so a draft
   * that will become a reissue already carries its lineage.
   */
  readonly reissuedFrom?: string;
}

/**
 * The display identifier of a quotation.
 *
 * The ONE place the `id ?? draftNumber` rule is written down. Every surface
 * that shows a quotation's number calls this rather than reaching for the
 * fields directly — that is what stops the internal uid from leaking.
 */
export function quotationNumber(quotation: {
  id?: string;
  draftNumber?: string;
}): string {
  return quotation.id ?? quotation.draftNumber ?? "";
}

/**
 * The quotation family's number prefix.
 *
 * Anything that is NOT this prefix is tokenised in FULL — see
 * `maskedQuotationNumber`.
 */
const QUOTATION_NUMBER_PREFIX = "QUO-";

/**
 * The length of the random token that stands in for the hidden serial.
 *
 * FIXED, and deliberately not derived from the number. A token sized to the
 * input leaks how long the serial is, and — because the issued form
 * (`2026-0001`, 9 characters) and the draft form (`2026-D0007`, 10) are
 * different lengths — it would make the two forms print differently. A
 * fixed length prints every quotation identically, so the sheet does not
 * even reveal whether it is a draft.
 */
const MASK_LENGTH = 8;

/**
 * The quotation number as it may be PRINTED: the `QUO-` prefix and a
 * RANDOM token. The serial and the year are hidden, and what is printed
 * matches nothing the reader can look up.
 *
 * WHY THIS EXISTS: the printed quotation is handed to a client and may sit
 * on a desk, be photographed, or be forwarded. The full number is still
 * shown on the list page and in the staff-facing chrome, where the BDM
 * needs it to find a record — but a sheet in someone else's hands does not
 * need to carry it.
 *
 * WHY A RANDOM TOKEN AND NOT A MASK OF THE REAL NUMBER: a mask (`••••••••`)
 * says only "there is a number here"; a token reads as a reference the
 * reader could quote back, while carrying no information about the serial
 * or the year. A token derived from the number by any invertible or
 * guessable transform (a hash of the serial, a checksum) would still be
 * attacked by brute force over a small, sequential serial space — so the
 * token is drawn from `crypto.getRandomValues` instead, and is NOT
 * reproducible from the quotation.
 *
 * CONSEQUENCE, STATED PLAINLY: the printed token changes on every render.
 * Two printouts of the SAME quotation carry DIFFERENT tokens, and neither
 * can be matched back to the record. That is the intended trade — the sheet
 * is a client-facing artifact, and the record is addressed by the real
 * number on the list page and in the staff chrome.
 *
 * WHY THE PREFIX IS RECOGNISED, NOT MERELY SPLIT: splitting at the first
 * `-` would print `SECRET-XXXXXXXX` for an unrecognised value, leaking a
 * six-character head. Recognising `QUO-` explicitly means anything else
 * is tokenised in full — the fail-closed branch.
 *
 * WHY THE LENGTH IS FIXED: see `MASK_LENGTH`.
 *
 * WHY IT TAKES THE QUOTATION AND NOT A STRING: so the `id ?? draftNumber`
 * rule cannot be bypassed by a caller reaching for the fields directly,
 * and so `draftId` is not even part of the signature.
 */
export function maskedQuotationNumber(quotation: {
  id?: string;
  draftNumber?: string;
}): string {
  const raw = quotation.id ?? quotation.draftNumber ?? "";
  if (!raw) return "";
  const prefix = raw.startsWith(QUOTATION_NUMBER_PREFIX)
    ? QUOTATION_NUMBER_PREFIX
    : "";
  return prefix + randomToken(MASK_LENGTH);
}

/**
 * The bilingual label for a TE that already has a quotation.
 *
 * WHY A LABEL AND NOT A HIDE: the "New from TE" dialog lists approved
 * Technical Evaluations. A TE that already produced a quotation must NOT
 * vanish from that list — a row that silently disappears reads as lost
 * work, and a lab may legitimately re-quote the same TE. So the dialog
 * MARKS it instead of hiding it.
 */
export const ALREADY_QUOTED_LABELS: { en: string; ar: string } = {
  en: "Quoted",
  ar: "تم إنشاء عرض سعر",
};

/**
 * The quotations already raised from one Technical Evaluation.
 *
 * Issued quotations come first: an issued quotation is the one that
 * actually went to the client, while a draft is still work in progress.
 * Within a group the newest comes first.
 */
export function quotationsForWorkOrder(
  quotations: readonly Quotation[],
  workOrderId: string,
): Quotation[] {
  return quotations
    .filter((q) => q.workOrderId === workOrderId)
    .sort((a, b) => {
      const rank = (q: Quotation) => (q.status === "issued" ? 0 : 1);
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
      // Same timestamp — fall back to the number so the order is stable.
      // `QUO-YYYY-NNNN` sorts above `QUO-YYYY-DNNNN` (N > D).
      const num = (q: Quotation) => q.id ?? q.draftNumber ?? "";
      return num(a) < num(b) ? 1 : -1;
    });
}
