/**
 * @vitest-environment jsdom
 *
 * The bilingual LABELS on the printed quotation must sit on ONE line.
 *
 * ── The bug ───────────────────────────────────────────────────────────────
 *
 * The totals block (Subtotal / Discount / VAT / Total) and the "Approved by"
 * heading each stacked their English and Arabic labels on top of one
 * another — the English in a `block` span, the Arabic in another `block`
 * span below it.
 *
 * That read as a stack of separate headings rather than as one bilingual
 * label, and it wasted a line of the sheet on every one of the five.
 *
 * ── The fix ───────────────────────────────────────────────────────────────
 *
 * Each pair is now a flex ROW: `flex items-baseline gap-2`, with the two
 * languages as flex items. Each language keeps its own `dir`, so the Arabic
 * renders in its natural letter order while the pair as a whole is laid out
 * by the row's direction — the same rule the rest of the document follows.
 *
 * The classes are utility classes rather than a `@media print` rule on
 * purpose: the PDF is an html2canvas rasterisation of this same DOM, and
 * html2canvas renders in screen media — a print-only rule would fix the
 * browser print and leave the PDF broken.
 *
 * ── The order ──────────────────────────────────────────────────────────────
 *
 * English comes FIRST (on the left) and the Arabic follows (on the right) in
 * every pair on the sheet, including the "Approved by" heading. Each
 * language keeps its own `dir`, so the Arabic still renders in its natural
 * letter order — the pair's ORDER is the sheet's, not the script's.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { AppProvider } from "@/presentation/providers/AppContext";
import { QuotationPreview } from "../QuotationPreview";
import type { Quotation } from "@/domain/quotation/model";

function quotation(overrides: Partial<Quotation> = {}): Quotation {
  return {
    id: "QUO-2026-0001",
    clientId: "c-1",
    clientSnapshot: { nameEn: "Al Kharj Water Co." },
    // The totals block derives its figures from the LINE ITEMS, so the
    // fixture needs one — and the discount row only renders when the
    // discount is non-zero.
    lineItems: [
      {
        id: "li-1",
        source: "catalog",
        specificationId: null,
        name: "Drinking Water",
        specCode: "TC-MB-001",
        productName: "Drinking Water",
        description: "Drinking water analysis",
        quantity: 1,
        unitPrice: 100,
        lineTotal: 100,
      },
    ],
    subtotal: 100,
    discountType: "percent",
    discountValue: 10,
    discountAmount: 10,
    vatRate: 0.15,
    vatAmount: 13.5,
    total: 103.5,
    status: "issued",
    issueDate: "2026-11-26",
    validUntil: "2026-12-26",
    createdAt: "2026-11-26",
    updatedAt: "2026-11-26",
    createdBy: "b.almansouri",
    ...overrides,
  };
}

function renderPreview(q: Quotation = quotation()) {
  return render(
    <AppProvider>
      <QuotationPreview quotation={q} />
    </AppProvider>,
  );
}

/** The printed page — what the PDF rasterises. */
function printedPage(container: HTMLElement): HTMLElement {
  const page = container.querySelector("[data-pdf-page]");
  if (!page) throw new Error("no printed page rendered");
  return page as HTMLElement;
}

/**
 * The row that holds a bilingual label pair.
 *
 * The pair is a flex row whose two children are the two languages — so the
 * row is the PARENT of the language spans.
 *
 * The search is scoped to `scope`, so the totals block's "Total" is not
 * confused with the items table's "Total" column header, and the "Approved
 * by" heading is not confused with the customer block's field labels.
 */
function bilingualRow(
  container: HTMLElement,
  en: string,
  scope: string = '[data-section-key="payment"]',
): HTMLElement {
  const page = printedPage(container);
  const section = page.querySelector(scope);
  if (!section) throw new Error(`no "${scope}" section rendered`);

  const label = Array.from(section.querySelectorAll<HTMLElement>("span")).find(
    (el) => {
      // The English label span is the one carrying `dir="ltr"` — the
      // enclosing flex row holds BOTH languages and must not match.
      if (el.getAttribute("dir") !== "ltr") return false;

      const text = el.textContent?.replace(/\s+/g, " ").trim() ?? "";
      // Exact match, or the label with a trailing percentage — the Discount
      // row renders "Discount (10%)".
      return text === en || text.startsWith(`${en} (`);
    },
  );
  if (!label) throw new Error(`no "${en}" label rendered`);

  const row = label.parentElement;
  if (!row) throw new Error(`no row for "${en}"`);

  return row;
}

beforeEach(() => {
  // jsdom does not implement the CSS Font Loading API, and the preview waits
  // on `document.fonts.ready` before it measures its sections for the
  // paginator. Without a stub the render throws on every mount.
  if (!("fonts" in document)) {
    Object.defineProperty(document, "fonts", {
      value: { ready: Promise.resolve() },
      configurable: true,
    });
  }
});

afterEach(() => {
  cleanup();
});

describe("quotation preview — bilingual labels on one line", () => {
  it.each([
    ["Subtotal", "الإجمالي الفرعي"],
    ["Discount", "الخصم"],
    ["VAT (15%)", "ضريبة القيمة المضافة (15٪)"],
    ["Total", "الإجمالي"],
  ])("puts %s and its Arabic on one line", (en, ar) => {
    const { container } = renderPreview();
    const row = bilingualRow(container, en);

    // The pair is a flex ROW, so the two languages sit side by side.
    expect(row.className).toContain("flex");
    expect(row.className).toContain("items-baseline");

    // Neither language is a block of its own any more.
    const labels = row.querySelectorAll<HTMLElement>(":scope > span");
    for (const label of labels) {
      expect(label.className).not.toContain("block");
    }

    // Both languages are in that one row.
    expect(row.textContent).toContain(en);
    expect(row.textContent).toContain(ar);
  });

  it("gives each language in a totals row its own direction", () => {
    // The Arabic must render in its natural order, so it carries `dir="rtl"`
    // — and the English `dir="ltr"`.
    const { container } = renderPreview();
    const row = bilingualRow(container, "Subtotal");

    const labels = row.querySelectorAll<HTMLElement>(":scope > span");
    expect(labels).toHaveLength(2);
    expect(labels[0].getAttribute("dir")).toBe("ltr");
    expect(labels[1].getAttribute("dir")).toBe("rtl");
  });

  it("puts the Approved-by heading on one line", () => {
    const { container } = renderPreview();
    const row = bilingualRow(
      container,
      "Approved by",
      '[data-section-key="approval"]',
    );

    expect(row.className).toContain("flex");
    expect(row.className).toContain("items-baseline");

    const labels = row.querySelectorAll<HTMLElement>(":scope > span");
    for (const label of labels) {
      expect(label.className).not.toContain("block");
    }

    expect(row.textContent).toContain("Approved by");
    expect(row.textContent).toContain("اعتمده");
  });

  it("right-aligns the Approved-by pair as a unit", () => {
    // The heading sits directly over the signature, which is right-aligned,
    // so the pair must be too — `justify-end`, not `justify-between`.
    const { container } = renderPreview();
    const row = bilingualRow(
      container,
      "Approved by",
      '[data-section-key="approval"]',
    );

    expect(row.className).toContain("justify-end");
  });

  it("puts the Approved-by English on the left and the Arabic on the right", () => {
    // The heading reads English-first, the same way the totals rows do.
    const { container } = renderPreview();
    const row = bilingualRow(
      container,
      "Approved by",
      '[data-section-key="approval"]',
    );

    const labels = row.querySelectorAll<HTMLElement>(":scope > span");
    expect(labels[0].getAttribute("dir")).toBe("ltr");
    expect(labels[0].textContent).toContain("Approved by");
    expect(labels[1].getAttribute("dir")).toBe("rtl");
    expect(labels[1].textContent).toContain("اعتمده");
  });

  it("prints the approver's role in English only", () => {
    // The Arabic form of the position is deliberately not printed in the
    // approval block — the Arabic there is the approver's own name.
    const { container } = renderPreview(
      quotation({ approvedBy: "B003" }),
    );

    const section = printedPage(container).querySelector(
      '[data-section-key="approval"]',
    )!;

    expect(section.textContent).toContain("Business Development Manager");
    expect(section.textContent).not.toContain("مدير تجاري");
  });
});
