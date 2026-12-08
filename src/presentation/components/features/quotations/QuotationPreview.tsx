/**
 * Render of a Quotation — used inside the wizard's preview step, the detail
 * page, and as the printable / PDF region.
 *
 * The layout follows the Green Lab quotation template:
 *
 *   header lockups → title + number → customer ǀ quotation details
 *   → items table → totals → approval & lab stamp → terms & conditions
 *   → client requirements → footer
 *
 * The document is paginated DYNAMICALLY. The body is a list of measurable
 * sections; after layout we measure each one and assign it to a page. A
 * section that does not fit in the remaining space moves WHOLE to the next
 * page — it is never cut in half. Three sections are the exception: the
 * line-items table, the terms clauses and the client-requirements lines.
 * Their ROWS are measured individually, so a long block breaks across
 * sheets and its chrome (the table's column header, the terms heading, the
 * requirements heading band) repeats on each continuation sheet — which
 * also means the space left at the bottom of a page is used rather than
 * wasted.
 *
 * The masthead (the GreenLab logo lockup) and the footer (accreditation line
 * + "Page N of M") appear on EVERY page, so no sheet is left without the
 * lab's identity or contact details.
 *
 * Each page is wrapped in a `data-pdf-page` element, so the PDF builder
 * gives it exactly one A4 sheet. Because the SAME wrappers drive the screen
 * preview, the browser print and the PDF capture, the three are identical by
 * construction.
 *
 * A page wrapper is EXACTLY one A4 sheet tall (297mm) and the footer is
 * pinned to its bottom edge. That fixed height is what makes the browser's
 * own print pagination land one wrapper per sheet: the document's flow is
 * N × 297mm, so the browser's sheet boundaries coincide with the paginator's
 * page boundaries. When the wrapper was only as tall as its content, the two
 * disagreed — a wrapper straddled a sheet edge, the browser fragmented it and
 * DROPPED the overflowing part, so the footer and the tail of the terms
 * table never reached the paper and the page after it was lost with it.
 *
 * The customer and quotation blocks are `table-fixed` tables with a fixed
 * label column, so both value columns start at the same offset — that is what
 * keeps the two blocks aligned once html2canvas rasterises them into the PDF.
 *
 * The wrapping div carries a `data-printable` attribute so the page-level
 * `no-print` CSS can target everything except this node at print time.
 *
 * The component is READ-ONLY by default. The wizard's preview step passes
 * `editable` + `onChange` so the BDM can set the last few fields directly on
 * the document — the value sits exactly where it prints, so what they see is
 * what the client receives. The detail page passes neither and stays a plain
 * rendering of an issued quotation.
 */

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAppContext } from "@/presentation/providers/AppContext";
import {
  SAR,
  addDays,
  computeLineTotals,
  computeTotals,
  formatNumber,
  VAT_RATE,
  SELLER_VAT_NO,
  SELLER_BANK_NAME,
  SELLER_IBAN,
  PAYMENT_INSTRUCTIONS_EN,
  PAYMENT_INSTRUCTIONS_AR,
  DEFAULT_PAYMENT_TERMS_AR,
  DEFAULT_PAYMENT_TERMS_EN,
  DEFAULT_VALIDITY_DAYS,
  QUOTATION_TERM_CLAUSES,
} from "@/infrastructure/domain-support/quotation-utils";
import type { QuotationTermClause } from "@/infrastructure/domain-support/quotation-utils";
import type { Quotation, QuotationLineItem } from "@/domain/quotation/model";
import {
  QUOTATION_STATUS_LABELS,
  maskedQuotationNumber,
} from "@/domain/quotation/model";
import { mockBdms } from "@/infrastructure/mock/data";
import {
  QUOTATION_DOC_CODE_NO,
  QUOTATION_DOC_LAST_MODIFIED,
  QUOTATION_DOC_VERSION,
} from "@/shared/lib/app-meta";
import { formatDate } from "@/shared/lib/date-format";
import type { PdfSection } from "@/shared/lib/pdf-report";

/**
 * The line-items table's column widths, as percentages of the table.
 *
 * ONE record, so the sum can be checked in a single place (and in a test)
 * rather than by eyeballing a list of `<col style>` values.
 *
 * WHY THESE PROPORTIONS. The table is `table-fixed`, so a column's declared
 * share is the most it can ever be — content that does not fit SPILLS over
 * the neighbouring column instead of wrapping. Two rules follow:
 *
 *   1. The three free-text columns take the larger share, and their cells
 *      carry `break-words` so long content wraps inside its own cell.
 *   2. Every OTHER column must still be wide enough for the value it holds,
 *      because those cells have no `break-words` — a too-narrow numeric
 *      column overflows exactly like the prose one used to.
 *
 * Rule 2 is why the money columns were not squeezed harder. At A4's content
 * width, `total` and `vat` need ~9% and ~8% to hold a five-digit amount
 * like `12,500.00` on one line, and the `#` column needs 3% to hold a
 * three-digit row index. `item-table-layout.test.ts` checks this
 * arithmetic, so a future edit cannot silently reintroduce an overflow.
 *
 * The numeric cells' padding is `px-0.5` (4px) rather than the text cells'
 * `px-1.5` (12px) — that 8px is what buys the money columns their room.
 *
 * `ITEM_TABLE_TEXT_COLUMN_KEYS` are the ones that receive `break-words`;
 * the rest hold short `font-mono` numbers that must not break.
 */
export const ITEM_TABLE_COLUMNS = [
  { key: "no", width: "3%" },
  { key: "code", width: "9%" },
  { key: "name", width: "21%" },
  { key: "description", width: "19%" },
  { key: "quantity", width: "4%" },
  { key: "unitPrice", width: "8%" },
  { key: "discount", width: "6%" },
  { key: "total", width: "8%" },
  { key: "vatPct", width: "6%" },
  { key: "vat", width: "7%" },
  { key: "vatTotal", width: "9%" },
] as const satisfies readonly { key: string; width: string }[];

/** The columns whose cells carry free text and therefore wrap. */
export const ITEM_TABLE_TEXT_COLUMN_KEYS = [
  "code",
  "name",
  "description",
] as const;

/**
 * The table's total declared width, as a percentage.
 *
 * Must be 100 — a fixed-layout table whose columns sum to more than 100%
 * overflows its container, and one that sums to less leaves a gap.
 */
export const ITEM_TABLE_WIDTH_TOTAL = ITEM_TABLE_COLUMNS.reduce(
  (sum, column) => sum + Number.parseFloat(column.width),
  0,
);

interface QuotationPreviewProps {
  quotation: Quotation;
  /**
   * Receives the next quotation whenever an editable field changes. Omitted on
   * the issued-quotation detail page, which leaves the component read-only.
   */
  onChange?: (next: Quotation) => void;
  /**
   * Turns the document's editable fields into live controls. Separate from
   * `onChange` so the wizard's save step can render the finished document
   * read-only while the preview step renders it editable — both use identical
   * markup, so the preview is a faithful preview of the printout.
   */
  editable?: boolean;
}

type Label = { en: string; ar: string };

/**
 * Collect the document's page sections for the PDF builder.
 *
 * The pages are marked with `data-pdf-page` in the markup, so the caller can
 * find them without the component having to hand out a second set of refs.
 * `buildAndDownloadPdf` takes one section per PDF page, so each marked node
 * becomes exactly one A4 sheet.
 */
export function quotationPageSections(
  root: HTMLElement | null,
): PdfSection[] {
  if (!root) return [];
  const nodes = Array.from(root.querySelectorAll<HTMLDivElement>("[data-pdf-page]"));
  return nodes.map((node, i) => ({
    label: `Quotation page ${i + 1}`,
    ref: { current: node },
  }));
}

/**
 * Every label carries both languages, and the printed document shows BOTH
 * regardless of the app's language toggle — a Saudi quotation is issued to
 * Arabic- and English-speaking audiences alike, so the PDF must not depend on
 * which locale the BDM happened to be in.
 *
 * `pick` is therefore only used for values that genuinely differ by language
 * (the terms boilerplate, the status wording); static labels always render
 * their Arabic + English pair.
 */
const LABELS = {
  docTitle:          { en: "Price Quotation",                 ar: "عرض سعر" } as Label,

  // ---- The two-column info block: customer ǀ quotation details ----
  //
  // The CUSTOMER block's field labels below are the CANONICAL wording for
  // the client contact block — the same strings the clients page uses
  // (`shared/i18n/domains/clients`) and the quotation wizard's client
  // picker (`ClientPicker.tsx`). A client must not see "VAT Ref." on one
  // screen and "VAT number" on another, so the three files point at each
  // other.
  customerHeading:   { en: "Customer",                  ar: "العميل" } as Label,
  quotationHeading:  { en: "Quotation details",         ar: "بيانات عرض السعر" } as Label,
  customerName:      { en: "Customer Name",             ar: "اسم العميل" } as Label,
  mobile:            { en: "Mobile",                   ar: "رقم الجوال" } as Label,
  building:          { en: "Building",                  ar: "المبنى" } as Label,
  address:           { en: "Address",                   ar: "العنوان" } as Label,
  city:              { en: "City",                      ar: "المدينة" } as Label,
  area:              { en: "Area",                      ar: "المنطقة" } as Label,
  postalCode:        { en: "Post code",                 ar: "الرمز البريدي" } as Label,
  country:           { en: "Country",                   ar: "الدولة" } as Label,
  vatRef:            { en: "VAT Ref.",                  ar: "الرقم الضريبي للعميل" } as Label,
  status:            { en: "Status",                    ar: "الحالة" } as Label,
  paymentTerms:      { en: "Payment terms",             ar: "شروط الدفع" } as Label,
  validity:          { en: "Validity",                  ar: "مدة الصلاحية" } as Label,
  vatNo:             { en: "VAT No.",                   ar: "الرقم الضريبي" } as Label,
  preparedBy:        { en: "Prepared by",               ar: "أعد بواسطة" } as Label,

  itemsHdr:          { en: "Items",                     ar: "العناصر" } as Label,
  itemNo:            { en: "#",                         ar: "#" } as Label,
  productCode:       { en: "Product Code",              ar: "رمز المنتج" } as Label,
  productName:       { en: "Product Name",              ar: "اسم المنتج" } as Label,
  description:       { en: "Description",               ar: "الوصف" } as Label,
  amount:            { en: "QTY",                       ar: "الكمية" } as Label,
  unitPrice:         { en: "Unit Price",                ar: "السعر" } as Label,
  discountPct:       { en: "Disc",                      ar: "الخصم %" } as Label,
  lineTotal:         { en: "Total",                     ar: "الإجمالي" } as Label,
  vatPct:            { en: "VAT %",                     ar: "ضريبة %" } as Label,
  vatAmount:         { en: "VAT",                       ar: "الضريبة" } as Label,
  vatTotal:          { en: "Total (VAT)",               ar: "الإجمالي بالضريبة" } as Label,
  // The SHORT forms of the three money-column headings.
  //
  // The wide headings above cannot share a line with their translation in a
  // 5%-wide column — "الإجمالي بالضريبة" alone is wider than the cell. The
  // bilingual contract is kept, but the Arabic is abbreviated to the word
  // the column actually stands for.
  colVatPct:         { en: "VAT %",                     ar: "ضريبة" } as Label,
  colVatAmount:      { en: "VAT",                       ar: "الضريبة" } as Label,
  colVatTotal:       { en: "Total VAT",                 ar: "بالضريبة" } as Label,
  noItems:           { en: "No line items",             ar: "لا توجد بنود" } as Label,
  subtotal:          { en: "Subtotal",                  ar: "الإجمالي الفرعي" } as Label,
  discount:          { en: "Discount",                  ar: "الخصم" } as Label,
  vat:               { en: `VAT (${Math.round(VAT_RATE * 100)}%)`, ar: `ضريبة القيمة المضافة (${Math.round(VAT_RATE * 100)}٪)` } as Label,
  total:             { en: "Total",                     ar: "الإجمالي" } as Label,
  terms:             { en: "Terms and conditions",      ar: "الشروط والأحكام" } as Label,
  clientRequirement: { en: "Client requirement",        ar: "متطلب العميل" } as Label,
  approvedBy:        { en: "Approved by",              ar: "اعتمده" } as Label,
  bdmPosition:       { en: "Business Development Manager", ar: "مدير تجاري" } as Label,
  labStamp:          { en: "Green Lab stamp",          ar: "ختم جرين لاب" } as Label,
  paymentInstructions: { en: "Payment Instructions",     ar: "تعليمات السداد" } as Label,
  bankDetails:         { en: "Bank Details",             ar: "بيانات البنك" } as Label,
  authorizedSig:     { en: "Authorized signature",      ar: "التوقيع المعتمد" } as Label,
  authorizedSigName: { en: "Authorized signature name", ar: "اسم الموقّع" } as Label,
  footerCr:          { en: "Tax No. 300012345600003 — GreenLab • www.greenlab.com.sa", ar: "الرقم الضريبي ٣٠٠٠١٢٣٤٥٦٠٠٠٠٣ — جرين لاب • www.greenlab.com.sa" } as Label,
} as const;

/* ===========================================================================
 * Dynamic pagination
 *
 * The document's page count is NOT fixed. It is derived from the measured
 * height of each body section:
 *
 *   1. RENDER   — every section is laid out once, inside a hidden measuring
 *                 column, so the browser can tell us how tall it is.
 *   2. MEASURE — read each section's `offsetHeight`.
 *   3. ASSIGN  — greedily fill pages: a section that fits in the remaining
 *                 space joins the current page, otherwise it starts the next
 *                 one WHOLE (it is never split).
 *   4. RENDER  — the real pages are rendered from that assignment.
 *
 * The measuring pass and the real render share the SAME markup, so a
 * measurement is the true height of the section as it will print.
 * =========================================================================== */

/**
 * The height of an A4 portrait sheet, in CSS px at 96dpi.
 *
 * 297mm at 96dpi = 1122px. The page budget is derived from this and the
 * measured footer/body padding, so nothing about the sheet is hard-coded
 * twice.
 */
const A4_HEIGHT_PX = 1122;

/**
 * A4's width in CSS px (210mm at 96dpi).
 *
 * Used to cap the measuring pass at the paper's width, so the probe is
 * laid out at exactly the width a printed page will be.
 */
const A4_WIDTH_PX = 794;

/**
 * The slack kept between a page's content and the bottom of the sheet.
 *
 * The browser's own print pagination re-lays the document out and breaks it
 * into sheets, and its usable sheet height is a little under the nominal A4
 * height. A page whose content lands within a pixel or two of the sheet
 * edge gets fragmented, and the fragment that does not fit is dropped — the
 * text never reaches the paper. A small margin keeps the two paginators in
 * agreement.
 */
const PAGE_SAFETY_PX = 12;

/**
 * The minimum number of ruled lines the "Client Requirements" box prints.
 *
 * Five, because that is the printed form's space to write in — the box must
 * look the same whether or not the BDM typed anything.
 */
const REQUIREMENT_ROW_MINIMUM = 5;

/**
 * The body sections, in document order. The key is what identifies a section
 * in the page assignment and in the DOM (`data-section-key`).
 */
const SECTION_KEYS = [
  "title",
  "customer",
  "items",
  "payment",
  "approval",
  "terms",
  "requirements",
] as const;

type SectionKey = (typeof SECTION_KEYS)[number];

/** One page's worth of the assignment. */
interface PageAssignment {
  /** The sections that land on this page, in order. */
  sections: SectionKey[];
  /** True when a single section was too tall for one page on its own. */
  oversized: boolean;
  /**
   * The row slice each SPLITTABLE section contributes to THIS page.
   *
   * A missing key means "the whole section" — the common case, when the
   * section fits on one sheet. When a section is long enough to span sheets,
   * each page that carries part of it holds a `from`/`to` row range and
   * renders the section's chrome again (the items table's `<thead>`, the
   * terms heading, the requirements heading band), so the continuation
   * sheet's rows still have their labels.
   *
   * Keyed by section, so one page may hold part of the items table AND part
   * of the terms table.
   */
  rowRanges?: Partial<Record<SectionKey, { from: number; to: number }>>;
}

/**
 * How many of the given row heights fit into `room`, and how tall they are
 * together.
 *
 * The rows are measured one by one, and the split point is the last row
 * whose cumulative height still fits. A row is never cut in half.
 */
function fitRows(
  rows: number[],
  room: number,
): { count: number; height: number } {
  let height = 0;
  let count = 0;
  for (const row of rows) {
    const next = height + row;
    if (next > room) break;
    height = next;
    count += 1;
  }
  return { count, height };
}

/**
 * Assign the measured sections to pages.
 *
 * Greedy and deliberately simple: a section joins the current page when it
 * fits, otherwise it starts a fresh page. A section taller than a whole page
 * is never split — it gets a page to itself and that page is flagged
 * `oversized`, so the PDF builder scales it down to fit instead of cutting it.
 *
 * Three sections MAY split: the line-items table, the terms clauses and the
 * client-requirements lines. A priced quotation with 40 tests must not be
 * shrunk to unreadable or pushed onto a page of its own, and a page with a
 * few centimetres left must not waste them. Their rows are measured
 * individually, so each block breaks BETWEEN rows and each continuation
 * sheet repeats the block's chrome (the table's `<thead>`, the terms
 * heading, the requirements heading band).
 *
 * @param heights     Each section's measured height, gap included.
 * @param contentPx   The room the sections have on a page, in CSS px.
 * @param headerPx    The masthead's height — it eats into EVERY page, because
 *                    the masthead repeats on every sheet.
 * @param rowHeights  Each splittable section's row heights, keyed by section.
 *                    A section with no rows is measured as a whole like any
 *                    other.
 * @param chrome      Each splittable section's NON-row height — its heading
 *                    and any repeated chrome. Every sheet that carries part
 *                    of the block pays this cost again, because the chrome
 *                    is repeated there.
 */
function assignPages(
  heights: Record<SectionKey, number>,
  contentPx: number,
  headerPx: number,
  rowHeights: Partial<Record<SectionKey, number[]>>,
  chrome: Partial<Record<SectionKey, number>>,
): PageAssignment[] {
  const pages: PageAssignment[] = [];
  let current: PageAssignment = { sections: [], oversized: false };
  let used = 0;

  // EVERY page carries the masthead, so every page has the same reduced
  // budget for the body.
  const budget = contentPx - headerPx;

  /** Close the page in progress and start a fresh one. */
  const startFreshPage = () => {
    pages.push(current);
    current = { sections: [], oversized: false };
    used = 0;
  };

  for (const key of SECTION_KEYS) {
    const h = heights[key] ?? 0;
    const rows = rowHeights[key] ?? [];
    const blockChrome = chrome[key] ?? 0;

    /*
      A section that may SPLIT.

      When it does not fit in the room that is left on the current page, the
      rows that DO fit stay here and the rest moves on — with the section's
      chrome repeated on the next sheet. This is true whether the section
      starts a page or follows other sections.

      The room available for ROWS is what is left of the page's budget after
      the sections already on it AND after the section's own chrome. The
      chrome is paid again on the continuation sheet, because it is repeated
      there.
    */
    if (rows.length > 0) {
      // The whole block fits on the current page — no split needed.
      if (used + h <= budget) {
        current.sections.push(key);
        used += h;
        continue;
      }

      /*
        The block has to be split. Rows are placed page by page until every
        one of them has a home:

          - the FIRST page gets whatever fits in the room left after the
            sections already on it;
          - each continuation page gets a full page's worth.

        `placed` is the index of the first row that has not been placed yet,
        so the loop always moves forward and no row is ever dropped.
      */
      let placed = 0;
      let room = budget - used - blockChrome;

      while (placed < rows.length) {
        const remaining = rows.slice(placed);
        const fitted = fitRows(remaining, room);

        // Not even one row fits — the sheet is full. Move to a fresh page
        // and try again with the full budget.
        if (fitted.count === 0) {
          if (current.sections.length === 0) {
            // Even a whole empty page cannot hold a single row — take the
            // block whole and let the PDF builder scale it down.
            current.sections.push(key);
            current.oversized = true;
            used = h;
            placed = rows.length;
            break;
          }
          startFreshPage();
          room = budget - blockChrome;
          continue;
        }

        current.sections.push(key);
        current.rowRanges = {
          ...current.rowRanges,
          [key]: { from: placed, to: placed + fitted.count },
        };
        used += blockChrome + fitted.height;
        placed += fitted.count;

        if (placed < rows.length) {
          startFreshPage();
          room = budget - blockChrome;
        }
      }
      continue;
    }

    if (current.sections.length === 0) {
      // First section on a fresh page — it goes here regardless of its height.
      current.sections.push(key);
      current.oversized = h > budget;
      used = h;
      continue;
    }

    if (used + h <= budget) {
      current.sections.push(key);
      used += h;
    } else {
      startFreshPage();
      // The next section starts a fresh page, which has the FULL budget.
      current.sections.push(key);
      current.oversized = h > budget;
      used = h;
    }
  }

  pages.push(current);
  return pages;
}

/** Are two assignments the same? Compared by section keys + the oversized flag. */
function sameAssignment(
  a: PageAssignment[],
  b: PageAssignment[],
): boolean {
  if (a.length !== b.length) return false;
  return a.every((page, i) => {
    const other = b[i];
    if (
      page.sections.length !== other.sections.length ||
      !page.sections.every((key, j) => key === other.sections[j]) ||
      page.oversized !== other.oversized
    ) {
      return false;
    }
    // The row splits must be compared too — otherwise a change in where a
    // block breaks would not register as a change, and the effect would
    // settle on a stale split.
    const aRanges = page.rowRanges ?? {};
    const bRanges = other.rowRanges ?? {};
    const keys = new Set([...Object.keys(aRanges), ...Object.keys(bRanges)]);
    for (const key of keys) {
      const a = aRanges[key as SectionKey];
      const b = bRanges[key as SectionKey];
      if (a === undefined || b === undefined) return false;
      if (a.from !== b.from || a.to !== b.to) return false;
    }
    return true;
  });
}

export const QuotationPreview = forwardRef<HTMLDivElement, QuotationPreviewProps>(
  function QuotationPreview({ quotation, onChange, editable = false }, ref) {
    const { language } = useAppContext();
    const isRtl = language === "ar";

    // Editing is on only when the parent supplied a handler — the detail page
    // renders the same component without one and must stay a plain document.
    const canEdit = editable && !!onChange;

    /**
     * Applies a patch to the quotation and hands the result up. No-ops when
     * the document is read-only, so the editable controls can be rendered
     * unconditionally and simply do nothing in print-only contexts.
     */
    const patch = (changes: Partial<Quotation>) => {
      if (!canEdit || !onChange) return;
      onChange({ ...quotation, ...changes });
    };

    /**
     * The PRINTED reference token.
     *
     * `maskedQuotationNumber` draws a FRESH random token on every call —
     * that is its security property (see `domain/quotation/model.ts`): the
     * token is not derived from the number, so it cannot be inverted back
     * to the serial. Calling it inline during render made the visible
     * reference FLICKER on every re-render, so it is held in a REF here:
     * drawn once, redrawn only when the quotation's identity changes.
     *
     * A REF, not a memo — a memo keyed on the quotation's identity would
     * make the token reproducible from the record, which is exactly what
     * the domain function exists to prevent.
     */
    const quotationKey = quotation.id ?? quotation.draftNumber ?? "";
    const printedReferenceRef = useRef<{
      key: string;
      token: string;
    } | null>(null);
    if (
      printedReferenceRef.current === null ||
      printedReferenceRef.current.key !== quotationKey
    ) {
      printedReferenceRef.current = {
        key: quotationKey,
        token: maskedQuotationNumber(quotation),
      };
    }
    const printedReference = printedReferenceRef.current.token;

    const totals = computeTotals(
      quotation.lineItems,
      quotation.discountType,
      quotation.discountValue,
      quotation.vatRate,
    );

    // Per-line totals for the printed rows. Shares its allocation with
    // `computeTotals`, so the rows and the Totals block always agree.
    const lineTotals = computeLineTotals(
      quotation.lineItems,
      quotation.discountType,
      quotation.discountValue,
      quotation.vatRate,
    );

    // The discount rate is a quotation-level setting — every row shows it.
    const discountPctLabel =
      quotation.discountType === "percent"
        ? `${quotation.discountValue}%`
        : quotation.discountValue > 0
          ? "—"
          : "0%";

    const vatPctLabel = `${Math.round(quotation.vatRate * 100)}%`;

    /**
     * The line items that belong on THIS page.
     *
     * When the table spans sheets, the paginator hands each page a
     * `{ from, to }` row range; the page renders only those rows, and the
     * table's `<thead>` is rendered again so the continuation sheet's rows
     * still carry their column labels.
     *
     * The ABSOLUTE index is kept alongside each item, because the row
     * number, the per-line totals and the alternating bookkeeping all refer
     * to the item's position in the whole quotation — not in this page's
     * slice of it.
     */
    const visibleItems = (
      rowRange?: { from: number; to: number },
    ): Array<{ li: QuotationLineItem; index: number }> => {
      const all = quotation.lineItems;
      const from = rowRange?.from ?? 0;
      const to = rowRange?.to ?? all.length;
      return all
        .slice(from, to)
        .map((li, offset) => ({ li, index: from + offset }));
    };

    /**
     * The terms clauses that land on this page.
     *
     * The clause's NUMBER is its position in the whole list, not in this
     * page's slice — clause 4 stays "4." when it moves to the next sheet.
     */
    const visibleClauses = (
      rowRange?: { from: number; to: number },
    ): Array<{ clause: QuotationTermClause; number: number }> => {
      const all = QUOTATION_TERM_CLAUSES;
      const from = rowRange?.from ?? 0;
      const to = rowRange?.to ?? all.length;
      return all
        .slice(from, to)
        .map((clause, offset) => ({ clause, number: from + offset + 1 }));
    };

    const client = quotation.clientSnapshot;
    const statusLabel = QUOTATION_STATUS_LABELS[quotation.status];

    // Payment terms fall back to the module default when the BDM hasn't
    // overridden them on the save step.
    const defaultPaymentTerms = isRtl
      ? DEFAULT_PAYMENT_TERMS_AR
      : DEFAULT_PAYMENT_TERMS_EN;

    // ---- Editable fields -------------------------------------------------
    // Validity is stored as a DATE on the quotation; the BDM edits it as a
    // number of DAYS, so the day count is derived from the date pair and the
    // write-back converts days back into a date. No extra field is stored.
    const validityDays = Math.max(
      1,
      Math.round(
        (new Date(quotation.validUntil).getTime() -
          new Date(quotation.issueDate).getTime()) /
          (24 * 60 * 60 * 1000),
      ),
    ) || DEFAULT_VALIDITY_DAYS;

    const setValidityDays = (days: number) => {
      const safe = Math.max(1, Math.min(3650, Math.round(days) || 1));
      patch({ validUntil: addDays(quotation.issueDate, safe) });
    };

    const setPaymentTerms = (value: string) => patch({ paymentTerms: value });

    /**
     * How many ruled lines the requirements box carries.
     *
     * In the EDITABLE wizard the template keeps its five blank lines — that
     * is the BDM's writing space, and the document is a form to be filled in.
     * In the READ-ONLY document (an issued quotation, and therefore
     * everything the PDF captures) only the lines that actually hold a
     * requirement are drawn: five empty ruled lines on a client's quotation
     * are dead space, and they were a large part of the blank lower page.
     */
    const requirementRowCount = canEdit
      ? Math.max(
          REQUIREMENT_ROW_MINIMUM,
          quotation.clientRequirements?.length ?? 0,
        )
      : Math.max(1, quotation.clientRequirements?.length ?? 0);

    /**
     * A signature of the requirements' TEXT, for the measuring effect.
     *
     * The row heights are no longer fixed — a requirement that wraps onto a
     * second line makes its row taller — so the paginator must re-measure
     * when the TEXT changes, not only when the line count does.
     *
     * This is the text itself rather than its length: the height depends on
     * where the words break, which depends on the content and on the width
     * (the effect already re-runs on `measureWidth` and `isRtl`, both of
     * which change where a line wraps). A length-only signature would miss a
     * rewrite that keeps the same number of characters but wraps differently.
     */
    const requirementTextSignature = (quotation.clientRequirements ?? []).join(
      "\n",
    );

    /**
     * Writes one requirement line.
     *
     * The array is REPLACED, never mutated — the model is `readonly`.
     *
     * The entry is stored VERBATIM: it is not trimmed, and an emptied line is
     * not removed. A requirement typed on the fifth line must stay on the
     * fifth line after a reload, and removing an empty entry would shift the
     * lines below it up — which would move a requirement off the ruled line
     * the BDM typed it on.
     *
     * Writing past the end appends: the array is padded with empty lines so
     * the row index always equals the entry index.
     */
    const setRequirement = (index: number, value: string) => {
      const next = [...(quotation.clientRequirements ?? [])];
      while (next.length < index) next.push("");
      next[index] = value;
      patch({ clientRequirements: next });
    };

    /* ---------------------------------------------------------------------
     * Pagination
     *
     * The page assignment is state, computed from the measured heights of
     * the body sections. The measuring pass renders the sections once, off
     * the page flow, so the browser lays them out and we can read their
     * heights; the real pages are then rendered from the assignment.
     * ------------------------------------------------------------------- */
    const measureRef = useRef<HTMLDivElement>(null);
    /**
     * The printable wrapper's own element.
     *
     * The forwarded `ref` may be a callback, so it cannot be read from. The
     * paginator needs the wrapper's WIDTH to lay the measuring pass out at
     * the same width the real pages will be, so the element is kept here as
     * well and the forwarded ref is published from it.
     */
    const wrapperRef = useRef<HTMLDivElement>(null);
    useImperativeHandle(ref, () => wrapperRef.current as HTMLDivElement);
    const [pages, setPages] = useState<PageAssignment[]>(() =>
      assignPages({} as Record<SectionKey, number>, A4_HEIGHT_PX, 0, {}, {}),
    );

    /**
     * The width the pages are laid out at: the printable wrapper's width,
     * capped at A4's 210mm.
     *
     * The measurement pass is laid out at this width so its row heights are
     * the ones the real pages will render at. Without the cap, a narrow
     * window would measure at the narrow width while the page printed at
     * 210mm — the rows would wrap taller than measured and the paginator
     * would over-fill the sheet.
     */
    const [measureWidth, setMeasureWidth] = useState<string>(
      `${A4_WIDTH_PX}px`,
    );

    /**
     * Are the web fonts ready?
     *
     * The measurement MUST NOT run before the fonts are in. A row is measured
     * with `offsetHeight`, and the fallback font is narrower than the real
     * face: the description column wraps to three lines instead of four, so
     * the row measures ~15px short. The paginator then budgeted a page for
     * rows that turned out to be taller, and the last row of a sheet ran
     * down over the footer — the text and the page number landed on top of
     * each other.
     *
     * `document.fonts.ready` resolves once the fonts the document actually
     * uses have loaded. The measurement waits for it, and runs again when it
     * resolves, so the split points are computed against the real metrics.
     *
     * `document.fonts.ready` ALONE is not enough for Cairo. It is a
     * snapshot of the fonts the document had queued when it was taken; the
     * Cairo faces are only requested once the `[data-printable]` node has
     * been laid out with the new family, and the promise can resolve before
     * that request is registered. The measurement would then run against the
     * fallback face and paginate the document to the WRONG heights.
     *
     * So the Cairo faces are loaded EXPLICITLY with `document.fonts.load`.
     * That call forces the fetch and resolves only once the face is really
     * available, so the wait is on the font itself rather than on a race
     * with the layout.
     */
    const [fontsReady, setFontsReady] = useState(false);
    useEffect(() => {
      let cancelled = false;

      /**
       * The quotation document's faces, and the weights it sets.
       *
       * Every weight is listed because `document.fonts.load` matches a
       * SINGLE face: loading only "400" would leave "700" (and "900", used
       * by the document title) to be fetched later — which is exactly the
       * race this gate exists to close. A weight that is not loaded yet
       * renders with the fallback's metrics.
       */
      const faces = [
        "400 12px Cairo",
        "500 12px Cairo",
        "600 12px Cairo",
        "700 12px Cairo",
        "900 12px Cairo",
      ];

      const load = async () => {
        const fonts = document.fonts as FontFaceSet | undefined;
        if (!fonts?.load) {
          // No Font Loading API (an older browser, or a test environment
          // that does not implement it). There is nothing to wait for, so
          // the measurement runs against whatever the browser paints.
          if (!cancelled) setFontsReady(true);
          return;
        }

        await Promise.all(
          faces.map((face) =>
            fonts.load(face).catch(() => {
              // A face that cannot be fetched is not a reason to block the
              // document forever: the fallback renders, and the measurement
              // is taken against what the browser actually painted.
              return [] as FontFace[];
            }),
          ),
        );
        // `fonts.ready` covers the document's OTHER faces — the monospace
        // numbers and the Arabic fallback — that `load` did not name.
        await fonts.ready;
        if (!cancelled) setFontsReady(true);
      };

      void load();
      return () => {
        cancelled = true;
      };
    }, []);

    /**
     * Measure the sections and recompute the page assignment.
     *
     * Runs after layout, so `offsetHeight` is the real rendered height of
     * the printable section — including the editable controls, whose chrome
     * is stripped so the measured height equals the printed height.
     */
    useLayoutEffect(() => {
      const host = measureRef.current;
      if (!host) return;

      /*
        No measurement until the fonts are in — see `fontsReady`. Measuring
        against the fallback font produces row heights that are ~15px short,
        and the paginator over-fills every sheet.
      */
      if (!fontsReady) return;

      /*
        The probe must be laid out at the width the REAL pages will be.

        A real page is `.print-a4-page` — `width: 210mm` with
        `max-width: 100%` — so its width is the printable wrapper's width
        capped at 210mm. The probe is set to the same value, so a measured
        row height IS the height that row will render at. (Measuring at a
        fixed 210mm while the page renders narrower is what made the
        paginator over-fill a sheet in a narrow window: the rows wrapped
        taller than measured and the sheet overflowed the paper.)

        The width is read from the wrapper, not the window, so the app's
        own layout — sidebar, padding, `max-w-*` — is accounted for.
      */
      const wrapper = wrapperRef.current;
      if (wrapper) {
        const avail = wrapper.getBoundingClientRect().width;
        const width = Math.min(avail, A4_WIDTH_PX);
        if (width > 0) {
          setMeasureWidth(`${Math.round(width)}px`);
        }
      }

      // The measuring copy holds the same editable controls as the real
      // document, so it must be out of the tab order and the accessibility
      // tree. React 18's types don't know `inert`, but the DOM does — and
      // `inert` also suppresses the controls' focus, which is what we want.
      host.setAttribute("inert", "");

      const heights = {} as Record<SectionKey, number>;
      const els = SECTION_KEYS.map((key) =>
        host.querySelector<HTMLElement>(`[data-section-key="${key}"]`),
      );

      /*
        Measure each section's height INCLUDING the gap that precedes it.

        The body is laid out with `space-y-5`, so the gap between two
        sections is not part of either section's `offsetHeight` — it is
        margin on the second one. Measuring the distance from one
        section's top to the next one's top captures the gap exactly, with
        no hard-coded value to drift out of sync with the stylesheet.

        The FIRST section carries the gap too (`space-y-5` applies to every
        child, not just the ones after the first), and it sits below the
        body's own top padding, so its gap is measured the same way.
      */
      for (let i = 0; i < SECTION_KEYS.length; i++) {
        const el = els[i];
        if (!el) {
          heights[SECTION_KEYS[i]] = 0;
          continue;
        }
        const next = els[i + 1];
        let h: number;
        if (next) {
          h =
            next.getBoundingClientRect().top - el.getBoundingClientRect().top;
        } else {
          /*
            The LAST section is measured to the body's own bottom edge, not
            to its own `offsetHeight`.

            `space-y-5` puts the gap between two sections as a margin on the
            second one, so the last section's own height excludes the gap
            that precedes it — that gap would go uncounted and the paginator
            would over-fill every page by one gap. Measuring to the body's
            bottom edge includes it.

            The body's bottom padding is subtracted back off, because it is
            already accounted for in the page budget (it is read from the
            body element below).
          */
          const bodyBottom =
            host.querySelector<HTMLElement>("[data-measure-body]")!.getBoundingClientRect()
              .bottom;
          h = bodyBottom - el.getBoundingClientRect().top;
        }
        heights[SECTION_KEYS[i]] = h;
      }

      /*
        The page budget, derived from the real DOM rather than guessed:

          A4 height (1122px)
            − the body's own vertical padding (read off the body element)
            − the footer's real height (read off the footer probe)
            = the room the sections get.

        The masthead is subtracted from EVERY page — it repeats on every
        sheet — and its height is read off the masthead probe — so a taller
        logo or a wider footer string both move the pages correctly without a
        code change.
      */
      const bodyEl = host.querySelector<HTMLElement>("[data-measure-body]")!;
      const footerEl = host.querySelector<HTMLElement>("[data-measure-footer]")!;
      const headerEl = host.querySelector<HTMLElement>("[data-measure-header]")!;

      const bodyStyle = getComputedStyle(bodyEl);
      const bodyPad =
        parseFloat(bodyStyle.paddingTop) + parseFloat(bodyStyle.paddingBottom);

      const footerH = footerEl.offsetHeight;
      const headerH = headerEl.offsetHeight;

      /*
        The page budget, with a safety margin.

        The browser's print pagination does not use the DOM's arithmetic — it
        re-lays the document out itself and breaks it into sheets, and its
        usable sheet height is a little under the nominal A4 height (the
        paper is 297mm = 1122.56px, and the paginator keeps a sliver back).
        A page whose content lands within a few pixels of the sheet edge is
        therefore fragmented by the browser, and the fragment that does not
        fit is DROPPED — the text simply never reaches the paper.

        The margin keeps every page a few pixels clear of the edge, so the
        browser's own pagination agrees with the assignment and nothing is
        lost.
      */
      const contentPx = Math.max(
        200,
        A4_HEIGHT_PX - bodyPad - footerH - PAGE_SAFETY_PX,
      );

      /*
        A DEV-ONLY probe of the page arithmetic.

        The pagination decisions are all made from measured heights, so the
        only honest way to know whether a layout change bought back enough
        room is to READ the numbers rather than estimate them. In dev this
        logs the ledger the paginator is working from.

        It is stripped from the production bundle by the `import.meta.env.DEV`
        guard — the branch is dead code there, and Vite folds it away.
      */
      if (import.meta.env.DEV) {
        const totalContent = SECTION_KEYS.reduce(
          (sum, key) => sum + (heights[key] ?? 0),
          0,
        );
        const budget = contentPx - headerH;
        console.info(
          `[quotation] pages=${Math.ceil(totalContent / budget)} ` +
            `budget=${budget.toFixed(0)} content=${totalContent.toFixed(0)} ` +
            `headerH=${headerH} footerH=${footerH} bodyPad=${bodyPad} ` +
            `heights=${JSON.stringify(
              Object.fromEntries(
                SECTION_KEYS.map((key) => [key, Math.round(heights[key] ?? 0)]),
              ),
            )}`,
        );
      }

      /*
        Three sections may SPLIT, so their rows are measured individually:

          - the line-items table — its rows and the `<thead>` with the column
            labels;
          - the terms clauses — its rows and the section heading;
          - the client-requirements lines — the ruled lines and the heading
            band.

        For each of them:

          - `rows` is each row's own height, so the paginator can find the
            last row that still fits on a sheet;
          - `chrome` is the part of the block that is NOT a row. Every sheet
            that carries part of the block pays this again, because the
            chrome is repeated on each continuation sheet.

        All of it is read off the real DOM, so a change to the row padding or
        the header's text moves the split point correctly.
      */
      const itemRowEls = Array.from(
        host.querySelectorAll<HTMLElement>("[data-item-row]"),
      );
      const termRowEls = Array.from(
        host.querySelectorAll<HTMLElement>("[data-term-row]"),
      );
      const requirementRowEls = Array.from(
        host.querySelectorAll<HTMLElement>("[data-requirement-row]"),
      );
      // A row's height is read from its CELL, not from the `<tr>`. A table
      // row's own `offsetHeight` is unreliable — the row box is sized by its
      // cells, and the row element can report a smaller figure than the
      // space the cells actually occupy. Measuring the cell gives the real
      // rendered height, so a sheet is never over-filled.
      const itemRows = itemRowEls.map((el) => {
        const cell = el.querySelector<HTMLElement>("td");
        return (cell ?? el).offsetHeight;
      });
      const termRows = termRowEls.map((el) => {
        const cell = el.querySelector<HTMLElement>("td");
        return (cell ?? el).offsetHeight;
      });
      const requirementRows = requirementRowEls.map((el) => el.offsetHeight);

      /**
       * The block's NON-row height — what is left of its measured height
       * once its rows are taken out: the heading, the repeated chrome and
       * the gap above the section.
       */
      const chromeOf = (key: SectionKey, rowTotal: number): number => {
        const section = host.querySelector<HTMLElement>(
          `[data-section-key="${key}"]`,
        );
        if (!section) return 0;
        return Math.max(0, (heights[key] ?? 0) - rowTotal);
      };

      const itemsChrome = chromeOf(
        "items",
        itemRows.reduce((a, b) => a + b, 0),
      );
      const termsChrome = chromeOf(
        "terms",
        termRows.reduce((a, b) => a + b, 0),
      );
      const requirementsChrome = chromeOf(
        "requirements",
        requirementRows.reduce((a, b) => a + b, 0),
      );

      const next = assignPages(
        heights,
        contentPx,
        headerH,
        { items: itemRows, terms: termRows, requirements: requirementRows },
        {
          items: itemsChrome,
          terms: termsChrome,
          requirements: requirementsChrome,
        },
      );
      // Only set state when the assignment actually changed — otherwise the
      // effect would re-run forever (measure → setState → re-measure).
      setPages((prev) => (sameAssignment(prev, next) ? prev : next));
    }, [
      quotation.lineItems.length,
      quotation.clientSnapshot,
      quotation.terms,
      quotation.paymentTerms,
      quotation.approvedBy,
      // The requirements box's TEXT — the paginator must re-measure when a
      // requirement changes, because the row heights are no longer fixed: a
      // requirement that wraps onto a second line makes its row taller, and
      // a stale budget would let the sheet overflow into the footer (which
      // `overflow: hidden` would then clip, silently losing the text).
      //
      // The signature rather than the array: the array's identity changes on
      // every keystroke even when the text does not, and the count alone
      // would miss a requirement that grows a line.
      requirementTextSignature,
      // The row COUNT, not just the text. The count is mode-dependent (see
      // `requirementRowCount`), so the number of `[data-requirement-row]`
      // elements the paginator measures changes even when the text does not —
      // and a stale count would make it split a box one line longer than it
      // measured.
      requirementRowCount,
      quotation.discountValue,
      quotation.discountType,
      quotation.vatRate,
      quotation.issueDate,
      quotation.validUntil,
      quotation.status,
      quotation.createdBy,
      isRtl,
      measureWidth,
      fontsReady,
    ]);

    /**
     * Re-measure when the window changes size.
     *
     * The pages' width follows the container, so a resize changes the row
     * heights and therefore the split points. Without this the pagination
     * would keep the split it computed for the old width.
     */
    useEffect(() => {
      const onResize = () => {
        const wrapper = wrapperRef.current;
        if (!wrapper) return;
        const avail = wrapper.getBoundingClientRect().width;
        const width = Math.min(avail, A4_WIDTH_PX);
        if (width > 0) {
          setMeasureWidth(`${Math.round(width)}px`);
        }
      };
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    }, []);

    /*
      1 — Business-card lockups: logo on the start side, company text on the
      end. Rendered on EVERY page — a sheet without the lab's identity is not
      a valid standalone page — and measured by the paginator so a change to
      the lockup's height moves the pages correctly.

      Both images are sized by HEIGHT with `w-auto`, so their box is exactly
      the size the bitmap occupies. That matters for the PDF: html2canvas
      does not honour `object-fit`, so an image sized by width (`w-full` +
      `max-h-16` + `object-contain`) is rasterised at its full width — taller
      than its box — and the page wrapper's `overflow: hidden` crops the top
      of the company text off the sheet.
    */
    const renderMasthead = () => (
      <div>
        <div className="flex items-center gap-6 px-5 pt-4 pb-3">
          <img
            src="/images/GL LOGO_Business Card 1.svg"
            alt="GreenLab"
            crossOrigin="anonymous"
            className="h-16 w-auto shrink-0"
          />

          <div className="flex min-w-0 flex-1 justify-end">
            <img
              src="/images/TEXT_Business Card 1.svg"
              alt="GreenLab — Food, Drug, Beauty laboratory services"
              crossOrigin="anonymous"
              className="h-16 w-auto max-w-full shrink"
            />
          </div>
        </div>

        {renderDocControlStrip()}
      </div>
    );

    /*
      1b — Document-control strip.

      A controlled document has to say which template version produced it,
      which controlled-document code it carries, and when that template was
      last revised. Without the strip a printed sheet cannot be traced back
      to the template that generated it, and a customer holding two sheets
      has no way to tell which is current.

      It sits on its own hairline-separated row UNDER the lockups rather than
      as a third item in the lockup row. The two logos are sized by height
      with `w-auto` so their bitmap box is exact (html2canvas ignores
      `object-fit`), and a third flex item would fight that layout and wrap
      at narrow widths. As a separate row it also leaves the lockups
      untouched.

      `dir="ltr"` is PINNED. The lockup row above mirrors with the app
      language, but this strip is a machine-readable identifier — its field
      order (version, code, date, then the record's own number and date) must
      not flip between English and Arabic. The approval block and the terms
      table are pinned the same way, for the same reason.

      The LABELS are English-only, matching the footer's existing convention
      (the ISO line and the contact row are English-only too) and keeping the
      strip narrow enough to sit on one line at A4 width. The VALUES are
      locale-aware: the issue date follows the reader's language, so an
      Arabic reader sees Arabic-Indic digits.

      The quotation's own NUMBER is WITHHELD — only the `QUO-` prefix and a
      RANDOM token are printed. The serial and the year are hidden from
      anyone holding the sheet; the full number stays on the list page and in
      the staff-facing chrome, where the BDM still needs it to find the
      record. The token is random rather than derived from the number, so it
      carries nothing an attacker could reverse, and it is a FIXED length so
      the issued and the draft form print identically.
    */
    const renderDocControlStrip = () => (
      <div
        dir="ltr"
        data-doc-control
        className="flex items-center justify-between gap-6 border-y border-black/20 px-5 py-1.5 text-[9px] font-medium leading-tight text-black/55"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="whitespace-nowrap">
            Version No:{" "}
            <span className="font-semibold text-black">
              {QUOTATION_DOC_VERSION}
            </span>
          </span>

          <span aria-hidden="true" className="text-black/30">
            ·
          </span>

          <span className="whitespace-nowrap">
            Code No:{" "}
            <span className="font-semibold text-black">
              {QUOTATION_DOC_CODE_NO}
            </span>
          </span>

          <span aria-hidden="true" className="text-black/30">
            ·
          </span>

          <span className="whitespace-nowrap">
            Last Modified:{" "}
            <span className="font-semibold text-black">
              {QUOTATION_DOC_LAST_MODIFIED}
            </span>
          </span>
        </div>

        <div className="flex min-w-0 items-center gap-2">
          <span className="whitespace-nowrap">
            Quotation No:{" "}
            <span
              className="font-semibold tabular-nums text-black"
              title="Reference token — the real quotation number is withheld for confidentiality"
            >
              {printedReference}
            </span>
          </span>

          <span aria-hidden="true" className="text-black/30">
            ·
          </span>

          <span className="whitespace-nowrap">
            Issue Date:{" "}
            <span className="font-semibold tabular-nums text-black">
              {formatDate(quotation.issueDate, language)}
            </span>
          </span>
        </div>
      </div>
    );

    /*
      9 — Footer.

      Rendered on EVERY page, not just the last one: a sheet without the
      lab's accreditation line and contact details is not a valid standalone
      page. The page number is dynamic so the design stays truthful.

      It is the LAST child of the page wrapper, so the stylesheet pins it to
      the sheet's bottom edge (`position: absolute; bottom: 0`). The bottom
      padding keeps the contact line off the paper's trim edge.
    */
    const renderFooter = (pageNumber: number, total: number) => (
      <div className="w-full border-t border-black/25 px-5 py-2.5 text-black">
        {/* Row 1: Certification and page number */}
        <div className="flex items-center justify-between gap-6 text-[9px] font-medium leading-tight">
          <span dir="ltr" className="truncate text-left tracking-wide text-black/55">
            ISO/IEC 17025:2017 · Green Company for Technical Consulting and Laboratories
          </span>

          <span className="shrink-0 font-semibold tabular-nums">
            Page {pageNumber} of {total}
          </span>
        </div>

        {/* Row 2: Contact information, separated by a hairline */}
        <div className="mt-1.5 flex items-center justify-between gap-6 border-t border-black/[0.08] pt-1.5 text-[9px] font-medium leading-tight">
          <span dir="ltr" className="whitespace-nowrap text-black/55">
            29, New Industrial Area, Riyadh 14334
          </span>

          <span dir="ltr" className="whitespace-nowrap text-black/55">
            +966 (11) 257 9379
          </span>

          <span dir="ltr" className="whitespace-nowrap text-black/55">
            bdm@greenlab.com.sa
          </span>

          <span dir="ltr" className="whitespace-nowrap text-black/55">
            www.greenlab.com.sa
          </span>
        </div>
      </div>
    );

    /**
     * The body section for a key. The JSX is unchanged from the original
     * document — only its location moved, from a flat list inside one page
     * to a per-section node the paginator can measure and place.
     *
     * `ranges` carries the row slice of each splittable section: when a
     * block spans sheets, each page renders the block's chrome again and
     * only the rows in its own range.
     */
    const renderSection = (
      key: SectionKey,
      ranges?: Partial<Record<SectionKey, { from: number; to: number }>>,
    ): ReactNode => {
      const rowRange = ranges?.[key];
      switch (key) {
        /* ---------------------------------------------------------------
          2 — Title.

          The subject line is the first thing a reader looks for on a Saudi
          quotation, so it sits on the page's centre line rather than tucked
          into the start corner, and it is the LOUDEST text on the sheet —
          `text-2xl font-black` against a `text-[12px]` body. The Arabic
          sub-line keeps its own `dir="rtl"` so the letters and ligatures
          render correctly.

          The title stands alone: the quotation number and the date are no
          longer printed under it, so the sheet shows only the subject line.
         * --------------------------------------------------------------- */
        case "title":
          return (
            <div className="border-b-2 border-black/85 pb-3.5">
              <h1 className="flex items-baseline justify-center gap-2.5 text-2xl font-black tracking-tight">
                <span dir="ltr" className="uppercase">
                  {LABELS.docTitle.en}
                </span>

                <span className="text-lg font-normal text-black/40">-</span>

                <span dir="rtl" className="text-xl font-bold normal-case tracking-normal">
                  {LABELS.docTitle.ar}
                </span>
              </h1>

            </div>
          );

        /* ---------------------------------------------------------------
          3 — Customer information ǀ Quotation details

          NOTE: grid column order follows DOM order, not writing direction.
          The customer block is first in the DOM, so it renders on the LEFT in
          English and on the RIGHT in Arabic — the customer-facing side in
          both languages. Do not reorder the DOM to "fix" this.
         * --------------------------------------------------------------- */
        case "customer":
          return (
            <div className="grid grid-cols-2 gap-8">
              {/* ---- Customer ---- */}
              <section className="print-keep min-w-0">
                <h2 className="mb-1.5 border-b border-black/20 pb-1.5">
                  <BiHeading variant="row" label={LABELS.customerHeading} />
                </h2>

                <div>
                  {/*
                    Every client field always renders, with an em-dash where
                    the value is blank. A client record with, say, no building
                    recorded must still show the "Building" line — otherwise the
                    client sees fields missing from the quotation and assumes
                    the lab left them out.
                  */}
                  <InfoRow
                    label={LABELS.customerName}
                    value={client.nameEn}
                    valueAr={client.nameAr}
                    alwaysShow
                  />
                  <InfoRow label={LABELS.mobile} value={client.mobile} mono alwaysShow />
                  <InfoRow label={LABELS.building} value={client.building} alwaysShow />
                  <InfoRow label={LABELS.address} value={client.address} alwaysShow />
                  <InfoRow label={LABELS.city} value={client.city} alwaysShow />
                  <InfoRow label={LABELS.area} value={client.area} alwaysShow />
                  <InfoRow
                    label={LABELS.postalCode}
                    value={client.postalCode}
                    mono
                    alwaysShow
                  />
                  <InfoRow label={LABELS.country} value={client.country} alwaysShow />
                  <InfoRow label={LABELS.vatRef} value={client.vatNo} mono alwaysShow />
                </div>
              </section>

              {/* ---- Quotation details ---- */}
              <section className="print-keep min-w-0">
                <h2 className="mb-1.5 border-b border-black/20 pb-1.5">
                  <BiHeading variant="row" label={LABELS.quotationHeading} />
                </h2>

                <div>
                  {/*
                    Status — the document states which version of the
                    quotation the client is holding: a re-issued quotation
                    and the one it replaced must not look alike.
                  */}
                  <InfoRow
                    label={LABELS.status}
                    value={statusLabel?.en}
                    valueAr={statusLabel?.ar}
                  />

                  {/*
                    Payment terms — editable on the document. The fallback to
                    the module default only applies while the field is empty
                    and the document is read-only; once the BDM types, their
                    text is what prints.

                    The direction is derived from the CONTENT, like the
                    requirements box: the default is in the app's language,
                    but the BDM may replace it with the other language, and a
                    direction pinned to the app's language would lay that
                    text out backwards.
                  */}
                  <InfoRow
                    label={LABELS.paymentTerms}
                    value={quotation.paymentTerms?.trim() || defaultPaymentTerms}
                    valueAr={quotation.paymentTerms?.trim() ? undefined : DEFAULT_PAYMENT_TERMS_AR}
                    render={
                      <EditableValue
                        value={quotation.paymentTerms ?? ""}
                        onChange={setPaymentTerms}
                        editable={canEdit}
                        ariaLabel={LABELS.paymentTerms.en}
                        dir="auto"
                      />
                    }
                  />

                  {/*
                    Validity — the document prints the date it is valid
                    UNTIL. The field the BDM edits is the day count, so the
                    editable control IS the day count and the date is what
                    the read-only document shows. One row, one value — the
                    row carries no extra element.
                  */}
                  <InfoRow
                    label={LABELS.validity}
                    value={quotation.validUntil}
                    mono
                    render={
                      <EditableValue
                        type="number"
                        value={String(validityDays)}
                        readOnlyValue={quotation.validUntil}
                        onChange={(v) => setValidityDays(Number(v))}
                        editable={canEdit}
                        ariaLabel={LABELS.validity.en}
                        mono
                        min={1}
                        max={3650}
                        className="w-12 text-center"
                      />
                    }
                  />

                  <InfoRow label={LABELS.vatNo} value={SELLER_VAT_NO} mono />

                  <InfoRow
                    label={LABELS.preparedBy}
                    value={quotation.createdBy}
                    mono
                  />
                </div>
              </section>
            </div>
          );

        /* ---------------------------------------------------------------
          4 — Line items table

          `table-fixed` + a percentage <colgroup> makes the declared widths
          authoritative, so every column lands on exactly the same boundary on
          every row and every page — which is what "aligned with the page
          size" needs. Percentages let the table scale between the wizard's
          `max-w-6xl` and the detail page's `max-w-4xl` container while the
          proportions stay identical.

          THE WIDTHS BELOW ARE A COMPROMISE between the three free-text
          columns and the seven numeric ones. A fixed layout denies a cell
          any width beyond its declared share, so text that does not fit
          spills over the neighbouring column instead of wrapping. The text
          cells therefore carry `break-words` (see the <td>s below), and the
          widths give those columns enough room that wrapping is the normal
          case rather than the exception.

          The numeric columns hold values of at most ~9 characters, so they
          were taking 60% of the table for a third of the content; that
          surplus has been moved to the columns that actually carry prose.
          The numeric columns kept just enough to hold their own values —
          they have no `break-words`, so a too-narrow one would overflow
          exactly the way the prose column did.

          The percentages live in `ITEM_TABLE_COLUMNS` — one named record, so
          the sum is checked in ONE place and a future edit cannot leave the
          table over- or under-flowing.
         * --------------------------------------------------------------- */
        case "items":
          return (
            <div>
              <h2 className="mb-2 border-b border-black/20 pb-1.5">
                <BiHeading variant="row" label={LABELS.itemsHdr} />
              </h2>
              <table
                data-item-table
                className="w-full text-[11px] table-fixed border-collapse"
              >
                <colgroup>
                  {ITEM_TABLE_COLUMNS.map((column) => (
                    <col key={column.key} style={{ width: column.width }} />
                  ))}
                </colgroup>
                <thead>
                  <tr className="border-t border-b border-black/70 bg-black/[0.04]">
                    <th className="text-center py-1.5 px-1">
                      {LABELS.itemNo.en}
                    </th>
                    <th className="text-center py-1.5 px-1">
                      <BiHeading variant="center" label={LABELS.productCode} />
                    </th>
                    <th className="text-center py-1.5 px-1">
                      <BiHeading variant="center" label={LABELS.productName} />
                    </th>
                    <th className="text-center py-1.5 px-1">
                      <BiHeading variant="center" label={LABELS.description} />
                    </th>
                    <th className="text-center py-1.5 px-0.5">
                      <BiHeading variant="center" label={LABELS.amount} />
                    </th>
                    <th className="text-center py-1.5 px-0.5">
                      <BiHeading variant="center" label={LABELS.unitPrice} />
                    </th>
                    <th className="text-center py-1.5 px-0.5">
                      <BiHeading variant="center" label={LABELS.discountPct} />
                    </th>
                    <th className="text-center py-1.5 px-0.5">
                      <BiHeading variant="center" label={LABELS.lineTotal} />
                    </th>
                    <th className="text-center py-1.5 px-0.5">
                      <BiHeading variant="center" label={LABELS.colVatPct} />
                    </th>
                    <th className="text-center py-1.5 px-0.5">
                      <BiHeading variant="center" label={LABELS.colVatAmount} />
                    </th>
                    <th className="text-center py-1.5 px-0.5">
                      <BiHeading variant="center" label={LABELS.colVatTotal} />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {quotation.lineItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={11}
                        className="py-6 text-center text-black/50 text-xs"
                      >
                        {LABELS.noItems.en}
                        <span dir="rtl" className="block">{LABELS.noItems.ar}</span>
                      </td>
                    </tr>
                  ) : (
                    visibleItems(rowRange).map(({ li, index }) => {
                      const row = lineTotals[index];
                      return (
                        <tr
                          key={li.id}
                          data-item-row
                          className="border-b border-black/[0.08]"
                        >
                          {/* <td className="py-1.5 pe-1.5 text-black/60">{index + 1}</td> */}
                          <td className="py-1 px-1 text-center align-top text-black/55">
                            {index + 1}
                          </td>
                          {/*
                            The three free-text cells carry `break-words`.
                            Under `table-fixed` a cell can never be wider than
                            its declared share, so text that does not fit
                            SPILLS over the neighbouring column. `break-words`
                            (overflow-wrap: break-word) breaks a word only
                            when it cannot fit on its own line, so the content
                            wraps inside the cell instead of overlapping.
                          */}
                          {/* <td className="py-1.5 pe-1.5 font-mono text-[10px]"> */}
                          <td className="py-1 px-1 font-mono text-[10px] align-top break-words">
                            {li.specCode || "—"}
                          </td>
                          {/* <td className="py-1.5 pe-1.5 font-medium"> */}
                          <td className="py-1 px-1 font-medium text-[10px] align-top break-words">
                            {li.productName || li.name || "—"}
                          </td>
                          {/* <td className="py-1.5 pe-1.5 text-black/70"> */}
                          <td className="py-1 px-1 font-normal text-[10px] align-top break-words">
                            {li.description || "—"}
                          </td>
                          {/*
                            The numeric cells hold short `font-mono` amounts
                            and cannot overflow, so they need no
                            `break-words` — but they take `align-top` so the
                            whole row shares one vertical alignment instead of
                            the numbers floating in the middle of a tall row.
                          */}
                          {/* <td className="text-end py-1.5 px-1 font-mono"> */}
                          <td className="py-1 px-0.5 font-mono text-end align-top">
                            {formatNumber(li.quantity)}
                          </td>
                          {/* <td className="text-end py-1.5 px-1 font-mono"> */}
                          <td className="py-1 px-0.5 font-mono text-end align-top">
                            {formatNumber(li.unitPrice)}
                          </td>
                          {/* <td className="text-end py-1.5 px-1 font-mono"> */}
                          <td className="py-1 px-0.5 font-mono text-end align-top">
                            {discountPctLabel}
                          </td>
                          <td className="py-1 px-0.5 font-mono text-end align-top">
                            {formatNumber(row.gross)}
                          </td>
                          {/* <td className="text-end py-1.5 px-1 font-mono"> */}
                          <td className="py-1 px-0.5 font-mono text-end align-top">
                            {vatPctLabel}
                          </td>
                          {/* <td className="text-end py-1.5 px-1 font-mono"> */}
                          <td className="py-1 px-0.5 font-mono text-end align-top">
                            {formatNumber(row.vatAmount)}
                          </td>
                          {/* <td className="text-end py-1.5 ps-1.5 font-mono font-semibold"> */}
                          <td className="py-1 px-0.5 font-mono text-end align-top">
                            {formatNumber(row.vatTotal)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          );

        /* ---------------------------------------------------------------
          5 — Payment instructions & bank details ǀ Totals.

          Two columns on one row: the payment instructions and bank details
          fill the left side, the Totals stay on the right.

          Grid column order follows DOM order, not writing direction — the
          payment block is first in the DOM, so it renders on the LEFT in
          English and on the RIGHT in Arabic. The Totals follow it.
         * --------------------------------------------------------------- */
        case "payment":
          return (
            <div className="grid grid-cols-[3fr_2fr] items-start gap-6">
              {/* ---- Payment instructions & bank details ---- */}
              <div className="min-w-0">
                <h3 className="mb-2 border-b border-black/20 pb-1.5">
                  <BiHeading variant="row" label={LABELS.paymentInstructions} />
                </h3>

                <BiRow
                  className="text-[11px] leading-relaxed"
                  en={
                    <p dir="ltr" className="text-start">
                      {PAYMENT_INSTRUCTIONS_EN}
                    </p>
                  }
                  ar={
                    <p dir="rtl"  className="m-0 w-full text-right leading-relaxed"
                      style={{
                        paddingRight: 0,
                        paddingLeft: 0,
                        textIndent: 0,
                        marginRight: 0,
                        marginLeft: 0,
                      }}>
                      {PAYMENT_INSTRUCTIONS_AR}
                    </p>
                  }
                />

                {/*
                  The bank details are their OWN block, separated from the
                  instructions by a hairline. They used to be a sub-heading
                  inside a bordered box, which made them read as a footnote
                  of the payment instructions rather than as the payment
                  instructions' own destination.

                  The IBAN drops from `text-[20px]` to `text-[13px]` mono: at
                  20px it was the loudest thing on the sheet — louder than the
                  grand total — which is not what a bank account number is.
                */}
                <div className="mt-4 border-t border-black/15 pt-3">
                  <h3 className="mb-2">
                    <BiHeading variant="row" label={LABELS.bankDetails} />
                  </h3>

                  <div className="flex items-baseline justify-between gap-4">
                    <span className="text-[10px] font-medium uppercase tracking-wide text-black/55">
                      <span dir="ltr">Bank</span>
                      <span className="mx-1.5 text-black/25">/</span>
                      <span dir="rtl">البنك</span>
                    </span>
                    <span className="text-[12px] font-semibold">{SELLER_BANK_NAME}</span>
                  </div>

                  <div className="mt-1 flex items-baseline justify-between gap-4">
                    <span className="text-[10px] font-medium uppercase tracking-wide text-black/55">
                      <span dir="ltr">IBAN</span>
                    </span>
                    <span dir="ltr" className="font-mono text-[13px] tracking-wide">
                      {SELLER_IBAN}
                    </span>
                  </div>
                </div>
              </div>

              {/* ---- Totals ---- */}
              {/*
                The grand total is the STRONGEST financial element on the
                sheet: a heavy rule above it, the label in bold caps, and the
                amount in `text-xl` mono. It used to be a `bg-black/[0.04]`
                row inside a boxed table — a tint, in a 40%-wide column,
                which made it read as one line among three.

                No fill and no box: the document is ruled, not boxed, and the
                total's weight comes from the rule and the type size.
              */}
              <div className="w-full min-w-0">
                <table className="w-full table-fixed border-collapse">
                  <colgroup>
                    <col style={{ width: "52%" }} />
                    <col style={{ width: "48%" }} />
                  </colgroup>

                  <tbody>
                    <tr>
                      {/*
                        `text-start` pins every label to the START edge of its
                        cell, so the three rows of the block line up on one
                        edge and the amounts on the other. The Subtotal and VAT
                        labels used to be CENTRED (via `BiHeading`) while the
                        grand total was start-aligned, so the amounts sat at
                        three different indents.

                        The English and Arabic labels sit on ONE LINE: a flex
                        row with the English first and the Arabic after it.
                        Each keeps its own `dir`, so the Arabic renders in its
                        natural order and the pair reads left-to-right on the
                        sheet whatever the app's language is — the totals
                        block is a fixed-layout table whose column order must
                        not mirror itself.
                      */}
                      <td className="border-b border-black/10 px-0 py-1.5 text-start">
                        <span className="flex items-baseline gap-2">
                          <span
                            dir="ltr"
                            className="text-start text-[10px] font-semibold uppercase tracking-[0.1em] text-black/60"
                          >
                            {LABELS.subtotal.en}
                          </span>
                          <span
                            dir="rtl"
                            className="text-start text-[10px] font-medium text-black/45"
                          >
                            {LABELS.subtotal.ar}
                          </span>
                        </span>
                      </td>
                      <td className="border-b border-black/10 px-0 py-1.5 text-end font-mono text-[12px] whitespace-nowrap">
                        {SAR(totals.subtotal)}
                      </td>
                    </tr>

                    {totals.discountAmount > 0 && (
                      <tr>
                        <td className="border-b border-black/10 px-0 py-1.5 text-start text-black/70">
                          <span className="flex items-baseline gap-2">
                            <span
                              dir="ltr"
                              className="text-start text-[10px] font-semibold uppercase tracking-[0.1em]"
                            >
                              {LABELS.discount.en}
                              {quotation.discountType === "percent" &&
                              quotation.discountValue > 0
                                ? ` (${quotation.discountValue}%)`
                                : ""}
                            </span>
                            <span
                              dir="rtl"
                              className="text-start text-[10px] font-medium"
                            >
                              {LABELS.discount.ar}
                            </span>
                          </span>
                        </td>
                        <td className="border-b border-black/10 px-0 py-1.5 text-end font-mono text-[12px] whitespace-nowrap text-black/70">
                          - {SAR(totals.discountAmount)}
                        </td>
                      </tr>
                    )}

                    <tr>
                      <td className="border-b border-black/10 px-0 py-1.5 text-start">
                        <span className="flex items-baseline gap-2">
                          <span
                            dir="ltr"
                            className="text-start text-[10px] font-semibold uppercase tracking-[0.1em] text-black/60"
                          >
                            {LABELS.vat.en}
                          </span>
                          <span
                            dir="rtl"
                            className="text-start text-[10px] font-medium text-black/45"
                          >
                            {LABELS.vat.ar}
                          </span>
                        </span>
                      </td>
                      <td className="border-b border-black/10 px-0 py-1.5 text-end font-mono text-[12px] whitespace-nowrap">
                        {SAR(totals.vatAmount)}
                      </td>
                    </tr>

                    {/*
                      THE GRAND TOTAL — the strongest financial element on the
                      sheet.

                      A heavy rule above it, the label in bold caps, and the
                      amount in `text-xl` mono. It used to be a
                      `bg-black/[0.04]` row inside a boxed table — a tint, in a
                      40%-wide column, which made it read as one line among
                      three.

                      The label column is 52% and the amount 48%, and the
                      amount cell is `whitespace-nowrap`: the label used to be
                      centred in a narrow column and the amount wrapped its
                      currency onto a second line, so "SAR 8,970.00" printed
                      as "SAR" over "8,970.00" — the one number on the sheet
                      that must never break.

                      No fill and no box: the document is ruled, not boxed, and
                      the total's weight comes from the rule and the type size.
                    */}
                    <tr>
                      <td className="border-t-2 border-black px-0 pt-2 pb-2.5">
                        {/*
                          `text-start` pins the label to the START edge of its
                          cell. The table inherits the document's direction, so
                          without it the label sat at the END of the cell —
                          hard against the amount — while the Subtotal and VAT
                          labels above it sat in the middle.

                          One line, like the rows above it: English first,
                          Arabic after it, each with its own `dir`.
                        */}
                        <span className="flex items-baseline gap-2">
                          <span
                            dir="ltr"
                            className="text-start text-[11px] font-bold uppercase tracking-[0.12em]"
                          >
                            {LABELS.total.en}
                          </span>
                          <span dir="rtl" className="text-start text-[11px] font-bold">
                            {LABELS.total.ar}
                          </span>
                        </span>
                      </td>
                      <td className="border-t-2 border-black px-0 pt-2 pb-2.5 text-end font-mono text-xl font-bold tracking-tight whitespace-nowrap">
                        {SAR(totals.total)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          );

        /* ---------------------------------------------------------------
          6 — Approval & lab stamp.

          The stamp sits on the LEFT and the approval on the RIGHT, and
          that ordering is fixed regardless of the app's language. The
          container is direction-pinned with `dir="ltr"` because the
          document root flips to `dir="rtl"` in Arabic — without the pin,
          flexbox would put the first DOM child (the stamp) on the RIGHT
          in Arabic and the layout would mirror itself.
         * --------------------------------------------------------------- */
        case "approval":
          return (
            <div
              dir="ltr"
              className="flex items-end justify-between gap-8 border-t border-black/15 pt-3"
            >
              {/* ---- Left: the Green Lab stamp ---- */}
              {/*
                The stamp sits on a plain white block so it reads as part of the
                page rather than as a transparent PNG floating over the
                document's own background. No shadow and no rounding — the block
                is the paper, not a card.

                `h-20 w-20` (80px) rather than `h-28 w-28` (112px): the old
                stamp was taller than the approval block beside it, so the
                right-hand column sat in a dead zone with ~70px of air under
                the approver's name. The approval is now `items-end`, so the
                signature sits on the stamp's baseline.

                `object-contain` is deliberate and must stay — html2canvas
                does not honour `object-fit`, so the image is sized by its box.
              */}
              <div className="shrink-0 bg-white p-1">
                <img
                  src="/branding/stamp-greenlab.svg"
                  alt={LABELS.labStamp.en}
                  className="h-32 w-32 object-contain"
                />
              </div>

              {/* ---- Right: who approved it ---- */}
              {/*
                The heading is RIGHT-aligned, not centred, so it sits directly
                over the signature line below it. Centred, it floated in the
                middle of the column with the signature hard against the
                right edge — the heading and the thing it labels were not on
                the same axis.

                The English and Arabic sit on ONE LINE, right-aligned as a
                pair: the English leads on the LEFT and the Arabic follows on
                the RIGHT. Each keeps its own `dir`, so the Arabic renders in
                its natural order, and the pair is right-aligned as a unit
                because the signature below it is.
              */}
              <div className="text-end">
                <h1 className="mb-1.5 border-b border-black/25 pb-1">
                  <span className="flex items-baseline justify-end gap-25">
                    <span dir="ltr" className="text-end text-[9px] font-semibold uppercase tracking-[0.12em] text-black/50">
                      {LABELS.approvedBy.en}
                    </span>
                    <span dir="rtl" className="text-end text-[11px] font-bold">
                      {LABELS.approvedBy.ar}
                    </span>
                  </span>
                </h1>
                <ApproverSelect
                  value={quotation.approvedBy ?? ""}
                  onChange={(v) => patch({ approvedBy: v || undefined })}
                  editable={canEdit}
                />
              </div>
            </div>
          );

        /* ---------------------------------------------------------------
          7 — Terms & Conditions.

          The block has two parts: an editable boilerplate paragraph that is
          specific to this quotation, and the five standing clauses
          (Transportation, Sampling, Disposing, OOS, Outsource) that every
          Green Lab quotation carries unchanged.

          The clauses are separated by rules so each one reads as its own
          item rather than running together as a wall of text.
         * --------------------------------------------------------------- */
        case "terms":
          return (
            <div className="border-t border-black/15 pt-3">
              <h2 className="mb-2 border-b border-black/20 pb-1.5">
                <BiHeading variant="row" label={LABELS.terms} />
              </h2>

              {/*
                7a — The per-quotation boilerplate paragraph, editable.

                Full width, sitting above the clause grid. It is a
                `contentEditable` div rather than a `<textarea>` — html2canvas
                draws a textarea's value as a single clipped line, while a
                contentEditable div renders as ordinary text and wraps
                correctly in the PDF raster.
              */}
              {/* <EditableText
                value={quotation.terms ?? ""}
                onChange={setTerms}
                editable={canEdit}
                ariaLabel={LABELS.terms.en}
                className="text-xs leading-relaxed"
              /> */}

              {/*
                7b — the five standing clauses.

                A real `<table>`, not a CSS grid. The browser's print
                pagination fragments a GRID at its row boundaries: when the
                grid straddles a sheet edge it renders the first row and
                drops the rest, so four of the five clauses silently vanished
                from the last sheet. A table is a table — its rows are the
                only thing the paginator may split.

                The table is tagged `data-terms-table` so the print CSS can
                let it break: the paginator splits it between clauses, and
                the heading above is repeated on the continuation sheet.

                `dir="ltr"` is pinned on the TABLE so the column order is
                fixed — English left, Arabic right — whatever the app's
                language toggle says. The document root flips to `dir="rtl"`
                in Arabic, and a table inherits its writing direction, so
                without the pin the two columns swap sides and the Arabic
                clause ends up on the LEFT of the English one. The printed
                document is bilingual and must read the same way in both
                languages, so the direction is pinned here rather than
                allowed to follow the UI.

                The clause box is symmetric. The old table drew only a
                LEFT edge (`border-t border-l` on the table, `border-r` on the
                English cell for the middle rule) and never a right one, so
                the box was open on the Arabic side. The frame is now
                `border` on the table — all four sides — with the inner rule
                between the two languages drawn by the cells
                (`border-e` / `border-s`, which follow the pinned LTR
                direction).
              */}
              <table
                data-terms-table
                dir="ltr"
                className="mt-3 w-full table-fixed border-collapse border border-black/25"
              >
                <colgroup>
                  <col style={{ width: "50%" }} />
                  <col style={{ width: "50%" }} />
                </colgroup>
                <tbody>
                  {visibleClauses(rowRange).map(({ clause, number }) => (
                    <tr key={clause.titleEn} data-term-row>
                      {/* English — left column */}
                      <td
                        dir="ltr"
                        className="border-e border-black/25 px-3 py-1.5 align-top"
                      >
                        <p className="text-xs font-semibold">
                          {number}. {clause.titleEn}
                        </p>
                        <p className="mt-1 text-xs leading-relaxed">
                          {clause.bodyEn}
                        </p>
                      </td>

                      {/* Arabic — right column */}
                      <td
                        dir="rtl"
                        lang="ar"
                        className="border-s border-black/25 px-3 py-1.5 text-right align-top"
                      >
                        <p className="text-xs font-semibold">
                          {number}. {clause.titleAr}
                        </p>
                        <p className="mt-1 text-xs leading-relaxed">
                          {clause.bodyAr}
                        </p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );

        /* ---------------------------------------------------------------
          8 — Customer Requirements

          A ruled block: a heading and one ruled line per requirement.

          The block may SPLIT: the paginator hands each page a slice of the
          ruled lines, and the heading band is repeated on every page that
          carries part of the section — the same trick the line-items table
          uses with its `<thead>`. A continuation page's half of the block
          drops its own TOP border, so the two halves read as one block split
          across the sheet boundary rather than as two separate blocks.
         * --------------------------------------------------------------- */
        case "requirements": {
          /*
            THE ROWS ARE THE DATA.

            One ruled line per stored requirement. The count is derived from
            the data, NEVER hardcoded to five: the paginator measures one
            `[data-requirement-row]` per line and the real pages render the
            same list, so the two must agree — and a sixth requirement must
            add a sixth row, or the paginator would split a box that is one
            line longer than it measured.

            The row INDEX is the requirement INDEX. The padding lines are at
            the END, so a requirement typed on the fifth line stays on the
            fifth line (a blank line, a blank line, a blank line, a blank
            line, then the text) — which is what a ruled-line form means.

            The five blank lines exist only in the EDITABLE wizard. On the
            printed document they are dead space — see `requirementRowCount`.
          */
          const entries = quotation.clientRequirements ?? [];
          const from = rowRange?.from ?? 0;
          const to = rowRange?.to ?? requirementRowCount;
          // A continuation page starts mid-block, so it must not draw a top
          // border — the previous sheet's block already has one.
          const isContinuation = from > 0;

          return (
            <div
              className={`mt-1 w-full border border-black/25 ${
                isContinuation ? "border-t-0" : ""
              }`}
            >
              {/* Centered bilingual heading */}
              <div className="border-b border-black/25 px-3 py-2.5 text-center">
                <h3 className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-bold uppercase tracking-[0.12em]">
                  <span dir="ltr">Requirements from Client</span>
                  <span className="text-black/40">-</span>
                  <span dir="rtl" lang="ar" className="normal-case tracking-normal">
                    متطلبات العميل
                  </span>
                </h3>

                <div className="mt-1 flex flex-wrap items-center justify-center gap-2 text-[10px] font-normal text-black/55">
                  <span dir="ltr">
                    The customer must provide the requirements listed below.
                  </span>
                  <span className="text-black/30">-</span>
                  <span dir="rtl" lang="ar">
                    يجب على العميل توفير المتطلبات المذكورة أدناه.
                  </span>
                </div>
              </div>

              {/*
                Writing area with horizontal lines — each line is editable.

                The row's height GROWS with its text (`min-h-8`, not `h-8`): a
                requirement that does not fit on one ruled line wraps onto the
                next, and the whole requirement is what the customer sees and
                what the PDF prints. Clipping it would hide the customer's own
                obligations from the client.

                The editable and the read-only renders must WRAP THE SAME WAY,
                because the paginator measures one and prints the other: the
                row carries the minimum height and the wrapping, and the
                control inside it only carries the type. `EditableText` is
                used for exactly this reason — a `<textarea>` would be drawn
                by html2canvas as a single clipped line, and an `<input>`
                cannot wrap at all.

                THE DIRECTION IS DERIVED FROM THE TEXT, not from the app's
                language. A requirement is free-form: the client may ask for
                "Provide 5 sterile samples" on one line and write a Latin
                name or a reference on the next. A direction pinned to the
                app's language would lay a Latin name out backwards — RTL
                reorders the runs, so "fahimshahriar" would read as
                "riahr ahsmihaf". `dir="auto"` lets the browser read the
                direction off the first strong character of each line, so
                every line lays out the way it is written, in either
                language.
              */}
              <div className="px-3 py-2">
                {Array.from({ length: requirementRowCount })
                  .slice(from, to)
                  .map((_, idx) => (
                    <div
                      key={from + idx}
                      data-requirement-row
                      className="min-h-8 border-b border-dotted border-black/30"
                    >
                      <EditableText
                        value={entries[from + idx] ?? ""}
                        onChange={(next) => setRequirement(from + idx, next)}
                        editable={canEdit}
                        ariaLabel={`${LABELS.clientRequirement.en} ${from + idx + 1}`}
                        minHeight="min-h-0"
                        dir="auto"
                        className="text-[13px] font-medium leading-snug"
                      />
                    </div>
                  ))}
              </div>
            </div>
          );
        }
      }
    };

    return (
      <div
        ref={wrapperRef}
        data-printable
        dir={isRtl ? "rtl" : "ltr"}
        style={{ backgroundColor: "#ffffff", color: "#000000" }}
        className="w-full overflow-hidden"
      >
        {/*
          ---- The measuring pass ----
          The body sections are rendered once, off the page flow, purely so
          the browser can lay them out and we can read their heights. The
          masthead, the body and the footer are probed alongside them, so
          the page budget comes from the real DOM rather than a guess.

          It is `inert` and off-canvas: out of the tab order, out of the
          accessibility tree, and never on the paper. The PDF builder only
          captures `[data-pdf-page]` nodes, so it is not in the PDF either.

          It is NOT marked `no-print`. That class is `display: none` in print
          media, and a hidden element has no height — so under print media
          the probe would measure 0 and the pagination would collapse into a
          single page. The browser's Print re-lays the document out under
          print rules, so the probe must stay laid out there too.

          WIDTH: the probe must be laid out at the SAME width the real pages
          will be, or the measured row heights do not match the rendered
          ones and the paginator over-fills a sheet. A real page is
          `min(210mm, containerWidth)` — `.print-a4-page` is `width: 210mm`
          with `max-width: 100%` — so the probe is given the container's
          width, capped at 210mm, and the two agree at every viewport.
        */}
        <div
          ref={measureRef}
          aria-hidden="true"
          className="print-measure pointer-events-none absolute -left-[9999px] top-0 opacity-0"
          style={{ width: measureWidth }}
        >
          <div data-measure-header>{renderMasthead()}</div>

          <div data-measure-body className="px-5 py-6 space-y-3">
            {SECTION_KEYS.map((key) => (
              <div key={key} data-section-key={key}>
                {renderSection(key)}
              </div>
            ))}
          </div>

          <div data-measure-footer>{renderFooter(1, 1)}</div>
        </div>

        {/*
          ---- The real pages ----
          Rendered FROM the computed assignment, so the screen preview, the
          browser print and the PDF capture are the same pages by
          construction.

            - every page carries the masthead and the footer with its own
              "Page N of M";
            - a section that does not fit moved WHOLE to the next page;
            - the line-items table splits between rows, repeating its
              column header on each continuation sheet.
        */}
        {pages.map((page, i) => (
          <div
            key={i}
            data-pdf-page={i + 1}
            data-page-oversized={page.oversized ? "true" : undefined}
            className={`print-a4-page ${i > 0 ? "print-break-before-page" : ""}`}
          >
            {renderMasthead()}

            <div className="px-5 py-6 space-y-3">
              {page.sections.map((key) => (
                <div
                  key={`${key}-${page.rowRanges?.[key]?.from ?? "all"}`}
                  data-section-key={key}
                >
                  {renderSection(key, page.rowRanges)}
                </div>
              ))}
            </div>

            {renderFooter(i + 1, pages.length)}
          </div>
        ))}
      </div>
    );
  },
);

/**
 * A column header carrying BOTH languages: Arabic on the first line, English
 * on the second.
 *
 * Each line gets its own `dir` so the Arabic word renders in its natural
 * right-to-left shape regardless of the document's writing direction — mixing
 * an Arabic run into an LTR paragraph reverses the word's letters and breaks
 * the ligatures. The block itself stays aligned to the column's text-align, so
 * a right-aligned numeric column has both of its lines right-aligned.
 */
/**
 * The styling shared by every editable control on the document.
 *
 * The PDF is a rasterisation of the DOM, and html2canvas paints an `<input>`
 * from its own computed styles — border, background, shadow and all. The
 * shadcn `Input` would therefore show up in the PDF as a white box with a
 * grey border and a 16px value, while the surrounding document is 11-13px
 * type with no chrome. These classes strip the chrome and match the
 * document's own type so the raster looks like the page rather than a form.
 *
 * `placeholder` is deliberately absent: html2canvas falls back to the
 * placeholder when an input is empty, which would print the hint text onto
 * the client's quotation. Every editable control uses `aria-label` instead.
 *
 * `appearance-none` strips the browser's native widget chrome. It matters for
 * the `<select>` used by the approver picker: without it the platform's
 * dropdown arrow paints into the PDF as a form artefact. A custom caret is
 * deliberately NOT added — a CSS-drawn arrow would rasterise as a foreign
 * object, which html2canvas does not reproduce.
 */
const EDITABLE_CLASS =
  "w-full bg-transparent border-0 shadow-none rounded-none appearance-none " +
  "px-1 py-0.5 text-[13px] font-medium text-black outline-none " +
  "focus-visible:ring-1 focus-visible:ring-black/40 " +
  "disabled:cursor-default disabled:opacity-100";

/**
 * A single-line editable document value.
 *
 * Renders a plain `<input>` styled to match the document. When `editable` is
 * false it falls back to the same text the read-only document shows, so the
 * markup and the printed result are identical either way.
 */
function EditableValue({
  value,
  readOnlyValue,
  onChange,
  editable,
  ariaLabel,
  mono = false,
  type = "text",
  dir,
  className = "",
  ...rest
}: {
  value: string;
  /**
   * What the read-only document shows, when it differs from `value`. The
   * Validity row is the case: the BDM edits a day count, but the printed
   * document states the date the quotation is valid until.
   */
  readOnlyValue?: string;
  onChange: (next: string) => void;
  editable: boolean;
  ariaLabel: string;
  /** Render in the monospace face — dates, day counts, references. */
  mono?: boolean;
  type?: "text" | "number";
  /**
   * The writing direction of the control.
   *
   * Pinned explicitly, because `dir` is an INHERITED attribute: a control
   * that sets no `dir` of its own inherits the document root's direction,
   * and under `<html dir="rtl">` the caret sits at the right edge and each
   * typed character is appended to the LEFT — so typing English into a
   * free-text field produces "eroqlohC".
   *
   * Left unset for the mono controls (dates, numbers, references), whose
   * values are direction-neutral and are laid out by the document's own
   * writing mode.
   *
   * `"auto"` derives the direction from the CONTENT — the right choice for a
   * free-text field whose language is not known in advance, so an Arabic
   * value lays out right-to-left and a Latin one left-to-right in the SAME
   * field. A hard-pinned `"rtl"` would lay a Latin value out backwards.
   */
  dir?: "ltr" | "rtl" | "auto";
  /**
   * Extra classes for the EDITABLE control only — the sizing a caller wants
   * for its input (e.g. the Validity row's `w-12` box for the day count).
   *
   * The read-only render deliberately does NOT take these: the same
   * `EditableValue` shows the day count while editable and the validity
   * DATE when read-only, and a fixed width meant for the number would clip
   * the date and push it past the table's right border. The read-only
   * branch sizes to its own content instead.
   */
  className?: string;
  min?: number;
  max?: number;
}) {
  if (!editable) {
    return (
      <span
        dir={dir}
        className={`inline-block ${mono ? "font-mono" : ""}`}
        aria-label={ariaLabel}
      >
        {readOnlyValue ?? value}
      </span>
    );
  }

  return (
    <input
      type={type}
      value={value}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value)}
      dir={dir}
      className={`${EDITABLE_CLASS} ${mono ? "font-mono" : ""} ${className}`}
      {...rest}
    />
  );
}

/**
 * A multi-line editable document value — the terms boilerplate paragraph.
 *
 * This is a `contentEditable` div, NOT a `<textarea>`, and the distinction is
 * not cosmetic:
 *
 *   - html2canvas draws a `<textarea>`'s value as a SINGLE clipped line —
 *     `renderTextWithLetterSpacing(new TextBounds(container.value, …))` is
 *     one `fillText` call with no wrapping — so a long paragraph would be
 *     truncated to its first line in the PDF.
 *   - html2canvas has no special handling for `contentEditable` at all, so
 *     the div's text renders through the ordinary text path, which uses the
 *     browser's real layout (`getClientRects`) to produce one line box per
 *     visual line. The paragraph wraps correctly.
 *
 * The div is left UNCONTROLLED: it renders no children, the text is
 * injected imperatively in a layout effect, and edits are read back out
 * of the DOM with `textContent`.
 *
 * Uncontrolled is not optional here. A rebuild of the text replaces the
 * text node, and the caret lives in that node — so the caret is torn down
 * and reappears at the start of the line. The old sync rebuilt the text on
 * ordinary keystrokes (see the notes on `lastEmitted` below), which is why
 * the caret jumped back to the start of the line after EVERY character, in
 * English and in Arabic alike.
 */
function EditableText({
  value,
  onChange,
  editable,
  ariaLabel,
  dir = "ltr",
  minHeight = "min-h-[3rem]",
  className = "",
}: {
  value: string;
  onChange: (next: string) => void;
  editable: boolean;
  ariaLabel: string;
  /**
   * The writing direction of BOTH renders.
   *
   * It must be pinned on the editable control too, not just the read-only
   * one: `dir` is an INHERITED attribute and `direction` an inherited CSS
   * property, so a control that sets no `dir` of its own inherits the
   * document root's direction. Under `<html dir="rtl">` an un-pinned
   * `contentEditable` puts the caret at the right edge and appends each
   * typed character to the LEFT — so typing English produces "eroqlohC".
   * Pinning the direction is what makes the caret behave the way the text is
   * written.
   *
   * `"auto"` is the right choice for a FREE-TEXT field whose content is not
   * known in advance: the browser derives the direction from the first strong
   * character in the content, so an Arabic requirement lays out right-to-left
   * and an English one left-to-right, in the SAME field. A hard-pinned
   * `"rtl"` would lay a Latin name out backwards — "fahimshahriar" would
   * read as "riahr ahsmihaf".
   *
   * `"auto"` derives from the CONTENT, not from the app's language, so an
   * empty field has nothing to derive from and falls back to the inherited
   * direction until the first character is typed. That is acceptable here:
   * the caret only jumps for a field the user has not written in yet.
   */
  dir?: "ltr" | "rtl" | "auto";
  /**
   * The control's minimum height.
   *
   * `min-h-[3rem]` by default — the terms boilerplate is a tall paragraph.
   * A caller whose OWN wrapper carries the minimum passes `min-h-0`, so the
   * two do not stack and the row stays the height its ruled line demands.
   */
  minHeight?: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  /*
    The text the DOM is believed to hold.

    It is the ONLY thing that decides whether an incoming value is a change
    the user made (which the DOM already reflects) or a change made from the
    OUTSIDE (which the DOM does not reflect and must be injected).

    `lastEmitted` holds the text this component last read out of the DOM and
    reported upward. When the parent hands the SAME text back, the DOM
    already shows it and nothing needs to happen.

    A LAYOUT-DERIVED string (`innerText`) cannot be used for this
    comparison: it collapses whitespace runs, drops a trailing newline and
    normalises the soft line breaks the browser inserts when text wraps, so
    it disagrees with the stored value often enough that the sync would
    re-inject the text on ordinary keystrokes. The LOGICAL text
    (`textContent`) is what is stored, so it is what is compared.

    It starts as `null`, not as `value`, because the DOM starts EMPTY: the
    div renders no children, so the first layout effect has to inject the
    initial text. Starting at `value` would make the guard swallow that
    first injection and the field would render blank.
  */
  const lastEmitted = useRef<string | null>(null);

  /*
    The text is injected imperatively, in a LAYOUT effect.

    A layout effect runs after the DOM is built but BEFORE the browser
    paints and before the paginator measures the document — and the
    measurement matters: a `contentEditable` div whose text were injected
    only after paint would measure as EMPTY on the first pass, so the height
    budget would be computed against blank rows while the real page shows
    the text, and the sheet would overflow into the footer.

    Leaving the div UNCONTROLLED is what keeps the caret still. The old
    sync compared a LAYOUT-DERIVED string (`innerText`) against the stored
    value and re-injected the text with `el.innerText = value` whenever they
    disagreed. Assigning `innerText` throws the element child nodes away
    and builds new ones, so the caret - which lives in the old node - was
    torn down with them, and the caret reappeared at the start of the line.
    The two strings disagree often enough for that to happen on ordinary
    keystrokes: `innerText` collapses whitespace runs, drops a trailing
    newline and normalises the soft breaks the browser inserts when text
    wraps, none of which the stored value does.

    The rebuild was direction-independent, which is why it hit English and
    Arabic alike.
  */
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;

    // The value came back to us unchanged: the DOM already shows it.
    if (value === lastEmitted.current) return;

    // The value changed from the outside — the language-switch default, or
    // a reloaded draft — so the DOM has to catch up. Assigning
    // `textContent` replaces the child nodes, which is fine here: the user
    // is not typing into this field at this moment.
    el.textContent = value;
    lastEmitted.current = value;
  }, [value]);

  const handleInput = () => {
    const el = ref.current;
    if (!el) return;
    // `textContent`, not `innerText`: the logical text is what is stored
    // and compared, and it is not affected by how the line happens to wrap.
    const text = el.textContent ?? "";
    lastEmitted.current = text;
    onChange(text);
  };

  if (!editable) {
    /*
      A `<span>`, not a `<p>`: a paragraph carries default margins, which
      would push the text off its ruled line and make the row taller than
      the editable render — and the paginator measures one and prints the
      other, so they must lay out alike.
    */
    return (
      <span dir={dir} className={`block whitespace-pre-wrap break-words ${className}`}>
        {value}
      </span>
    );
  }

  /*
    The div renders NO CHILDREN — deliberately.

    Its text is injected by the layout effect above, imperatively, so the
    DOM owns it and nothing rebuilds it behind the user's back. A rebuild
    replaces the text node, and the caret lives in that node — which is
    exactly the reported bug: the caret jumped to the start of the line
    after every character, in English and in Arabic alike.

    `suppressContentEditableWarning` is kept because React warns about
    managing the children of a `contentEditable` element — there are none.
  */
  return (
    <div
      ref={ref}
      role="textbox"
      aria-label={ariaLabel}
      aria-multiline="true"
      contentEditable
      suppressContentEditableWarning
      onInput={handleInput}
      onBlur={handleInput}
      dir={dir}
      className={`${minHeight} whitespace-pre-wrap break-words outline-none focus-visible:ring-1 focus-visible:ring-black/40 ${className}`}
    />
  );
}

/**
 * The approver picker on the quotation document.
 *
 * A NATIVE `<select>`, deliberately. The shadcn `Select` renders its listbox
 * into a portal on `document.body` — outside the `[data-printable]` node — so
 * html2canvas would capture only the closed trigger and never the option
 * list. A native select paints its selected option as ordinary text, which
 * rasterises correctly.
 *
 * The picked person's name is ALSO printed as plain text beneath the control.
 * A closed native select renders its value inconsistently across engines in
 * the raster, so the explicit text is what guarantees the approver's name
 * reaches the client's PDF.
 *
 * The printed block reads in three steps — the signature, then the name, then
 * the position — mirroring how a signed approval is actually presented.
 *
 * When the document is read-only (the detail page, the save step) the whole
 * control degrades to a plain text block — exactly like `EditableValue` does,
 * so the markup and the printed result are identical either way.
 */
function ApproverSelect({
  value,
  onChange,
  editable,
}: {
  value: string;
  onChange: (next: string) => void;
  editable: boolean;
}) {
  const approver = mockBdms.find((b) => b.id === value);

  const nameBlock = approver ? (
    <>
      {/*
        1 — The signature. A hand-written PNG when the BDM has one on file;
        otherwise the name in a script face stands in for it.
      */}
      {approver.signatureUrl ? (
        <img
          src={approver.signatureUrl}
          alt={approver.name}
          className="h-16 max-w-[220px] object-contain ms-auto"
        />
      ) : (
        <span dir="ltr" className="block font-serif italic text-2xl text-black/80">
          {approver.name}
        </span>
      )}

      {/* 2 — The name, in both languages. */}
      <span dir="ltr" className="mt-2 block text-center text-sm font-semibold text-black">
        {approver.name}
      </span>
      {/* <span dir="rtl" className="block text-xs font-normal text-black/70">
        {approver.nameAr}
      </span> */}

      {/*
        3 — The position. The same title for every approver.

        ENGLISH ONLY. The Arabic form of the title is deliberately not
        printed here — the approval block carries one language for the
        role, and the Arabic of the pair is used for the approver's own
        name instead. The label keeps both halves because `Label` is a
        bilingual contract: the pair stays available for wherever the
        title is shown in Arabic.
      */}
      <span dir="ltr" className="mt-1 block text-center text-xs font-medium text-black/60">
        {LABELS.bdmPosition.en}
      </span>
    </>
  ) : null;

  if (!editable) {
    return (
      <div className="inline-block" aria-label={LABELS.approvedBy.en}>
        {nameBlock ?? <span className="text-black/40">—</span>}
      </div>
    );
  }

  return (
    <>
      <select
        value={value}
        aria-label={LABELS.approvedBy.en}
        onChange={(e) => onChange(e.target.value)}
        className={`${EDITABLE_CLASS} text-end cursor-pointer`}
      >
        <option value="">—</option>
        {mockBdms.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
      {approver && <span className="mt-1 block">{nameBlock}</span>}
    </>
  );
}

/**
 * One field inside a customer- or quotation-info block.
 *
 * A LABEL AND ITS VALUE, on one line, separated by a hairline — not a table
 * cell. The old three-column table (English label │ centred value │ Arabic
 * label) gave the value a fixed 52% column and centred it, so a long value
 * such as "Net 30 days from invoice date" ran straight into the label that
 * followed it and was clipped mid-word. Here the label is `shrink-0` and the
 * value is `text-end`, so the label can never be squeezed and the value
 * always has room to breathe.
 *
 * The two labels sit side by side — English in small caps, Arabic beside it —
 * so a client reading either language finds their own label. The Arabic is
 * slightly quieter, so the two do not compete.
 *
 * `print-keep` on the enclosing `<section>` replaces the `break-inside: avoid`
 * the old `<table>` got from the print stylesheet: a `<div>` is not a table,
 * so without it the browser's print pagination could fragment the block and
 * drop half of it.
 *
 * Renders nothing when the value is empty, unless `alwaysShow` is set — the
 * CUSTOMER block opts into `alwaysShow` so no client field can silently drop
 * off the document.
 */
function InfoRow({
  label,
  value,
  valueAr,
  mono = false,
  render,
  alwaysShow = false,
}: {
  label: Label;
  value?: string | null;
  /**
   * Arabic counterpart of `value`, shown as a second line under the value when
   * the value has a built-in Arabic form (payment terms, status). Free-text
   * values have no Arabic equivalent, so this stays undefined for them.
   */
  valueAr?: string;
  /** Render the value in the monospace face (VAT no., dates, refs). */
  mono?: boolean;
  /**
   * Replaces the plain text value with a control — used for the fields the
   * BDM can set directly on the document. When supplied, the row renders even
   * when `value` is empty, so an empty field still has something to click.
   */
  render?: ReactNode;
  /**
   * Always render the row, even when the value is empty — showing an em-dash
   * instead. The CUSTOMER block uses this so that no client field can ever
   * silently drop off the document: a quotation issued to a client with, say,
   * no building recorded must still show the "Building" line, or the client
   * sees a section with fields missing and assumes the lab omitted them.
   */
  alwaysShow?: boolean;
}) {
  if (!render && !alwaysShow && (!value || !value.trim())) return null;
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-black/[0.07] py-[5px] last:border-b-0">
      <span className="flex shrink-0 items-baseline gap-1.5">
        <span
          dir="ltr"
          className="text-[10px] font-medium uppercase tracking-wide text-black/55"
        >
          {label.en}
        </span>
        <span dir="rtl" className="text-[10px] font-medium text-black/40">
          {label.ar}
        </span>
      </span>

      <span
        className={`min-w-0 text-end text-[12px] leading-snug ${
          // The mono values (dates, VAT no., refs) are single tokens that must
          // not wrap — but they must also not paint past the column's right
          // border, so they are clipped instead. The prose values keep their
          // own wrapping.
          mono
            ? "font-mono whitespace-nowrap overflow-hidden text-ellipsis"
            : "font-normal break-words"
        }`}
      >
        {render ?? (
          <>
            {value?.trim() || (alwaysShow ? "—" : value)}
            {valueAr && (
              <span dir="rtl" className="block text-[10px] font-normal text-black/55">
                {valueAr}
              </span>
            )}
          </>
        )}
      </span>
    </div>
  );
}

/**
 * A bilingual pair laid out as one row — English on the left, Arabic on the
 * right — with both halves carrying the same visual weight.
 *
 * `BiInline` is the opposite order (Arabic first) and suits short labels;
 * this is for the payment-instruction paragraphs, where the English leads
 * and the Arabic follows across the row.
 *
 * Each half is its own `dir` run so the Arabic keeps its natural letter order
 * and ligatures. Both halves are `flex-1`, so the row splits evenly and the
 * Arabic hugs the end edge of its own half.
 */
function BiRow({
  en,
  ar,
  className = "",
}: {
  en: ReactNode;
  ar: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-start gap-6 ${className}`}>
      <div dir="ltr" className="flex-1 text-start">
        {en}
      </div>
      <div dir="rtl" className="flex-1 text-end">
        {ar}
      </div>
    </div>
  );
}

/**
 * A bilingual heading, in the three layouts the document uses.
 *
 *  - `stack`  — Arabic on top, English below, left-aligned. The default.
 *  - `center` — the same, centred. Used for the table's column headers.
 *  - `row`    — English on the left, Arabic on the right, on one line. Used
 *               for section headings that sit above a two-column block.
 *
 * The three were separate components that shared every style except the
 * alignment and the order; they differ now only in that axis.
 */
function BiHeading({
  label,
  variant = "stack",
}: {
  label: Label;
  variant?: "stack" | "center" | "row";
}) {
  if (variant === "row") {
    return (
      <span className="flex w-full items-center justify-between gap-2 leading-tight">
        <span
          dir="ltr"
          className="text-left text-[9px] font-semibold uppercase tracking-[0.12em] text-black/50"
        >
          {label.en}
        </span>
        <span dir="rtl" className="text-right text-[11px] font-bold">
          {label.ar}
        </span>
      </span>
    );
  }

  const align = variant === "center" ? "text-center" : "";

  return (
    <span className={`block leading-tight ${align}`}>
      <span dir="rtl" className={`block text-[11px] font-bold ${align}`}>
        {label.ar}
      </span>
      <span
        dir="ltr"
        className={`block text-[9px] font-semibold uppercase tracking-[0.12em] text-black/50 ${align}`}
      >
        {label.en}
      </span>
    </span>
  );
}
