/**
 * @vitest-environment jsdom
 *
 * The printed quotation's line-items table must not let a cell's content
 * overlap the neighbouring column.
 *
 * ── The bug ───────────────────────────────────────────────────────────────
 *
 * The table is `table-fixed`, so a column's declared percentage is the most
 * it can ever be. Content that does not fit SPILLS into the next column
 * instead of wrapping — so a long description printed on top of the QTY
 * and Unit Price columns, and two columns' text was unreadable.
 *
 * ── The fix ───────────────────────────────────────────────────────────────
 *
 *   1. The three free-text cells carry `break-words`
 *      (`overflow-wrap: break-word`), so content wraps INSIDE its own cell.
 *   2. The widths give those columns enough room that wrapping is the normal
 *      case rather than the exception.
 *
 * This file pins the first half — that the classes are actually on the
 * cells that carry prose. The second half (the percentages) is pinned by
 * `item-table-layout.test.ts`.
 *
 * The classes are utility classes rather than a `@media print` rule on
 * purpose: the PDF is an html2canvas rasterisation of this same DOM, and
 * html2canvas renders in screen media — a print-only rule would fix the
 * browser print and leave the PDF broken.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { AppProvider } from "@/presentation/providers/AppContext";
import { QuotationPreview } from "../QuotationPreview";
import type { Quotation } from "@/domain/quotation/model";

const LONG_DESCRIPTION =
  "Comprehensive analytical testing of drinking water quality including " +
  "chemical, microbiological and heavy metals analysis at our accredited laboratory";

function quotation(): Quotation {
  return {
    id: "QUO-2026-0001",
    clientId: "c-1",
    clientSnapshot: { nameEn: "Al Kharj Water Co." },
    lineItems: [
      {
        id: "li-1",
        source: "catalog",
        specificationId: null,
        name: "Drinking Water",
        specCode: "TC-MB-001",
        productName: "Drinking Water",
        description: LONG_DESCRIPTION,
        quantity: 3,
        unitPrice: 450,
        lineTotal: 1350,
      },
    ],
    subtotal: 1350,
    discountType: "percent",
    discountValue: 0,
    discountAmount: 0,
    vatRate: 0.15,
    vatAmount: 202.5,
    total: 1552.5,
    status: "issued",
    issueDate: "2026-11-26",
    validUntil: "2026-12-26",
    createdAt: "2026-11-26",
    updatedAt: "2026-11-26",
    createdBy: "b.almansouri",
  };
}

function renderPreview() {
  return render(
    <AppProvider>
      <QuotationPreview quotation={quotation()} />
    </AppProvider>,
  );
}

/**
 * The REAL page's items table.
 *
 * The preview renders the sections TWICE: once in the off-canvas measuring
 * pass (`.print-measure`), whose heights drive the paginator, and once in
 * the pages that actually print (`[data-pdf-page]`). Both must carry the
 * fix — the measuring pass is what the browser print shows, and the real
 * pages are what html2canvas rasterises into the PDF.
 */
function realPageTable(container: HTMLElement): HTMLTableElement {
  const table = container.querySelector("[data-pdf-page] [data-item-table]");
  if (!table) throw new Error("no items table in the real pages");
  return table as HTMLTableElement;
}

/** The body row's cells, in column order. */
function bodyCells(container: HTMLElement): HTMLElement[] {
  const row = realPageTable(container).querySelector("[data-item-row]");
  if (!row) throw new Error("no item row rendered");
  return Array.from(row.querySelectorAll("td"));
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

describe("quotation preview — line items table", () => {
  it("renders the items table with a fixed layout", () => {
    const { container } = renderPreview();
    const table = realPageTable(container);
    expect(table.className).toContain("table-fixed");
  });

  it("gives every column a declared width", () => {
    const { container } = renderPreview();
    const cols = realPageTable(container).querySelectorAll("colgroup col");
    expect(cols).toHaveLength(11);
    for (const col of Array.from(cols)) {
      expect((col as HTMLElement).style.width).toMatch(/^\d+(\.\d+)?%$/);
    }
  });

  it("renders the measuring pass with the same table as the real page", () => {
    // The measuring pass drives the paginator's row heights, and the real
    // page is what the PDF rasterises. If the two diverged, the browser
    // print and the PDF would show different layouts.
    const { container } = renderPreview();

    const measured = container.querySelector(
      ".print-measure [data-item-table]",
    ) as HTMLTableElement | null;
    expect(measured).not.toBeNull();

    const measuredCols = Array.from(measured!.querySelectorAll("colgroup col")).map(
      (c) => (c as HTMLElement).style.width,
    );
    const realCols = Array.from(
      realPageTable(container).querySelectorAll("colgroup col"),
    ).map((c) => (c as HTMLElement).style.width);

    expect(measuredCols).toEqual(realCols);
  });

  it("wraps the three free-text cells instead of letting them overflow", () => {
    const { container } = renderPreview();
    const cells = bodyCells(container);

    // Cell order: #, code, name, description, qty, unit price, disc, total,
    // vat %, vat, total (vat).
    const code = cells[1];
    const name = cells[2];
    const description = cells[3];

    for (const cell of [code, name, description]) {
      expect(cell.className).toContain("break-words");
    }
  });

  it("does not add word-breaking to the numeric cells", () => {
    // They hold short `font-mono` amounts that cannot overflow, and
    // `break-words` on a number is meaningless.
    const { container } = renderPreview();
    const cells = bodyCells(container);

    for (const cell of cells.slice(4)) {
      expect(cell.className).not.toContain("break-words");
    }
  });

  it("aligns every cell in the row to the top", () => {
    // So the short numbers do not float in the middle of a row whose
    // description wrapped onto several lines.
    const { container } = renderPreview();
    const cells = bodyCells(container);

    for (const cell of cells) {
      expect(cell.className).toContain("align-top");
    }
  });

  it("puts the long description in the description cell", () => {
    // Guards the cell-order assumption the assertions above rely on.
    const { container } = renderPreview();
    const cells = bodyCells(container);

    expect(cells[3].textContent).toContain("Comprehensive analytical");
    expect(cells[1].textContent).toContain("TC-MB-001");
  });
});
