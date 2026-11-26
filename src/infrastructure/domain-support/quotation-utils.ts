/**
 * Quotation formatters + reference numbers + boilerplate.
 *
 * Pure functions, no React imports — mirrors `src/lib/accounting-utils.ts`.
 * The rest of the codebase inlines SAR formatting today; this is the local
 * copy used by the Quotation module only.
 *
 * ## THE MONEY ARITHMETIC IS NOT HERE
 *
 * The money rules (`computeTotals`, `computeLineTotals`,
 * `allocateDiscounts`) live in `domain/quotation/money.ts`, because they
 * are business rules — and the backend mirrors them exactly, so the
 * server's numbers, the wizard's live numbers and the printed document's
 * numbers must all agree. They used to be declared HERE and there was a
 * second, subtly different copy in `domain/quotation/rules.ts`; the two
 * disagreed on the per-line discount allocation, so the printed rows could
 * disagree with the printed Totals block. There is now one implementation
 * and this module re-exports it.
 */

import type { Quotation } from "@/domain/quotation/model";

export {
  allocateDiscounts,
  computeLineTotals,
  computeTotals,
  DEFAULT_VALIDITY_DAYS,
  VAT_RATE,
} from "@/domain/quotation/money";

export type {
  QuotationLineTotals,
  QuotationTotals,
} from "@/domain/quotation/money";

/** Green Lab's own ZATCA VAT registration number (seller side). */
export const SELLER_VAT_NO = "300012345600003";

/** Green Lab's bank — the account clients are to pay into. */
export const SELLER_BANK_NAME = "ALINMA BANK";

/** Green Lab's IBAN (24 characters, Saudi IBAN format). */
export const SELLER_IBAN = "SA1105000068202889045000";

/**
 * Payment-instruction notice — English.
 *
 * Printed under "Payment Instructions" in the quotation's bank-details block.
 * It states that payments must be made in the company's name through the
 * official channels, and that any other method is void and does not discharge
 * the debt — the clause a Saudi lab needs to avoid being paid by an
 * untraceable third party.
 */
export const PAYMENT_INSTRUCTIONS_EN =
  "Payments must be made exclusively in the company's name via these official channels (Transfers, Checks, POS, E-payment). Other methods are void & do not discharge debt.";

/** Payment-instruction notice — Arabic. */
export const PAYMENT_INSTRUCTIONS_AR =
  "يتم السداد باسم الشركة حصراً عبر هذه القنوات الرسمية: (حوالات شيكات، نقاط بيع دفع إلكتروني). أي وسيلة أخرى تعتبر لاغية ولا تسقط المديونية. فقط لا غير.";

/** Default payment terms shown in the quotation's right-hand info column. */
export const DEFAULT_PAYMENT_TERMS_EN = "Net 30 days from invoice date";
export const DEFAULT_PAYMENT_TERMS_AR = "صافي ٣٠ يومًا من تاريخ الفاتورة";

/** Format a number as Saudi Riyals with 2 decimal places. */
export const SAR = (n: number): string => {
  const safe = Number.isFinite(n) ? n : 0;
  return `SAR ${safe.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

/** Format just the digits — useful for `<input>` value bindings. */
export const formatNumber = (n: number, fractionDigits = 2): string => {
  const safe = Number.isFinite(n) ? n : 0;
  return safe.toLocaleString(undefined, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
};


/** Add `days` to a YYYY-MM-DD string and return YYYY-MM-DD. */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/** Today's date as YYYY-MM-DD (local). */
export function todayIso(): string {
  const dt = new Date();
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/**
 * Generate the next reference number of the form `QUO-YYYY-NNNN`.
 * NNNN is the count of quotations issued this year, zero-padded to 4 digits.
 * Scoped to issued quotations only — drafts don't consume numbers.
 */
export function nextReferenceNumber(existing: Quotation[], year?: number): string {
  const y = year ?? new Date().getFullYear();
  const prefix = `QUO-${y}-`;
  const used = existing
    .filter((q) => typeof q.id === "string" && q.id!.startsWith(prefix))
    .map((q) => parseInt(q.id!.slice(prefix.length), 10))
    .filter((n) => Number.isFinite(n));
  const max = used.length === 0 ? 0 : Math.max(...used);
  const next = String(max + 1).padStart(4, "0");
  return `${prefix}${next}`;
}

/**
 * The prefix a DRAFT quotation's display number carries — `QUO-YYYY-DNNNN`.
 *
 * The `D` marks the number as a draft, so it can never be mistaken for an
 * issued quotation number (`QUO-YYYY-NNNN`) if someone reads it off the
 * screen before the BDM issues the document.
 */
export const DRAFT_NUMBER_PREFIX = "QUO-";

/**
 * Generate the next DRAFT display number, of the form `QUO-YYYY-DNNNN`.
 *
 * The number is continuous across every stored draft, so resuming a draft
 * keeps the number it was given when it was created. Deleting a draft does
 * NOT free its number — the counter scans all drafts each time and takes the
 * highest, so a number is never reused.
 *
 * The counter reads `draftNumber`, NOT `id`: a draft's number lives in its
 * own field, because `id` is reserved for the issued number the draft will
 * be given when it is issued.
 */
export function nextDraftNumber(
  existing: readonly Quotation[],
  year?: number,
): string {
  const y = year ?? new Date().getFullYear();
  const prefix = `${DRAFT_NUMBER_PREFIX}${y}-D`;
  const used = existing
    .filter((q) => typeof q.draftNumber === "string" && q.draftNumber!.startsWith(prefix))
    .map((q) => parseInt(q.draftNumber!.slice(prefix.length), 10))
    .filter((n) => Number.isFinite(n));
  const max = used.length === 0 ? 0 : Math.max(...used);
  const next = String(max + 1).padStart(4, "0");
  return `${prefix}${next}`;
}

/** Cheap, dependency-free uid. */
export function localUid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Default terms boilerplate shown on issued quotations (English). */
export const DEFAULT_TERMS_EN =
  "This quotation is valid until the date stated above. Prices are in SAR and inclusive of 15% VAT unless otherwise noted. Laboratory turnaround time begins upon sample receipt and accepted purchase order. Payment terms: net 30 days from invoice date.";

/** Arabic counterpart for the bilingual default terms. */
export const DEFAULT_TERMS_AR =
  "هذا العرض صالح حتى التاريخ المذكور أعلاه. الأسعار بالريال السعودي وتشمل ضريبة القيمة المضافة ١٥٪ ما لم يُذكر خلاف ذلك. تبدأ مدة التنفيذ في المختبر من تاريخ استلام العينة وقبول أمر الشراء. شروط الدفع: صافي ٣٠ يومًا من تاريخ الفاتورة.";

/**
 * One numbered clause in the quotation's Terms & Conditions block.
 *
 * Each clause carries a heading in both languages plus the body text in both
 * languages — the printed document shows both regardless of the app's
 * language toggle.
 */
export interface QuotationTermClause {
  /** Clause heading — English. */
  titleEn: string;
  /** Clause heading — Arabic. */
  titleAr: string;
  /** Clause body — English. */
  bodyEn: string;
  /** Clause body — Arabic. */
  bodyAr: string;
}

/**
 * The five standing clauses printed under Terms & Conditions.
 *
 * These are contractual boilerplate, not per-quotation data, so they live here
 * beside the other terms constants rather than in the mock data or the
 * component.
 */
export const QUOTATION_TERM_CLAUSES: readonly QuotationTermClause[] = [
  {
    titleEn: "Transportation",
    titleAr: "النقل",
    bodyEn:
      "The client is responsible for delivering the sample(s) to the Green Lab site.",
    bodyAr:
      "العميل مسؤول عن تسليم العينة / العينات إلى موقع جرين لاب.",
  },
  {
    titleEn: "Sampling",
    titleAr: "أخذ العينات",
    bodyEn:
      "The Green Lab is not responsible for the source of the sample(s) and the procedure of sampling and transportation.",
    bodyAr:
      "جرين لاب ليست مسؤولة عن مصدر العينة / العينات وإجراءات أخذ العينات والنقل.",
  },
  {
    titleEn: "Disposing",
    titleAr: "الاتلاف",
    bodyEn:
      "Samples will be disposed of immediately after the completion of analysis.",
    bodyAr:
      "سيتم التخلص من العينات مباشرة بعد الانتهاء من التحليل.",
  },
  {
    titleEn: "OOS",
    titleAr: "الحيود",
    bodyEn:
      "The client will be informed of any OOS results that appear during analysis.",
    bodyAr:
      "سيتم إبلاغ العميل بأي ظهور حيود في النتائج أثناء التحليل.",
  },
  {
    titleEn: "Outsource",
    titleAr: "إسناد خارجي",
    bodyEn:
      "Any Test marked with (*) means that the test was performed outside The Green Lab facilities.",
    bodyAr:
      "أي اختبار يحمل علامة (*) يعني أنه تم إجراء الاختبار خارج مرافق جرين لاب.",
  },
] as const;

/**
 * Look up a specification's `defaultPrice` by case-insensitive name match.
 * Returns 0 if no match. Used when seeding a quotation from a TE's
 * `testRequired` list (which carries a name but no price).
 *
 * THE CATALOGUE IS PASSED IN, NOT READ FROM THE MOCK STORE. The caller
 * already holds the specification list it loaded through the
 * `SpecificationRepository` port, so the lookup reads those records. The
 * previous version of this helper read `mockSpecifications` directly, which
 * meant every price was 0 in API mode — a silent SAR-0 quotation.
 *
 * Returns 0 when nothing matches, and when the matched specification has no
 * price set (no form sets `defaultPrice` today, so it is always absent in
 * API mode).
 */
export function lookupSpecPrice(
  name: string,
  catalogue: readonly { name: string; defaultPrice?: number }[],
): number {
  const n = name.trim().toLowerCase();
  if (!n) return 0;
  const hit = catalogue.find((s) => s.name.toLowerCase() === n);
  return hit?.defaultPrice ?? 0;
}
