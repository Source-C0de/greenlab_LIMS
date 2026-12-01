/**
 * @vitest-environment jsdom
 *
 * The Validity row must stay inside the quotation-details column.
 *
 * ── The bug ───────────────────────────────────────────────────────────────
 *
 * The Validity row is the one row whose EDITABLE value and its READ-ONLY
 * value are different things: the BDM edits a day count ("30"), while the
 * printed document states the date the quotation is valid until
 * ("2026-12-26").
 *
 * Both renders come from the same `<EditableValue>`, and the sizing class
 * the caller passed for the day-count box (`w-12`, 48px) was applied to
 * BOTH branches. The read-only branch therefore laid the ISO date out in a
 * 48px box with `whitespace-nowrap` inherited from the row — the date is
 * ~70px wide, so it painted straight past the column's right border.
 *
 * ── The fix ───────────────────────────────────────────────────────────────
 *
 *   1. `EditableValue`'s `className` sizes the EDITABLE control only; the
 *      read-only render sizes to its own content.
 *   2. The row's mono values are clipped rather than allowed to overflow,
 *      so a long token can never paint past the border even in principle.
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

function quotation(overrides: Partial<Quotation> = {}): Quotation {
  return {
    id: "QUO-2026-0001",
    clientId: "c-1",
    clientSnapshot: { nameEn: "Al Kharj Water Co." },
    lineItems: [],
    subtotal: 0,
    discountType: "percent",
    discountValue: 0,
    discountAmount: 0,
    vatRate: 0.15,
    vatAmount: 0,
    total: 0,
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

/** The wizard's EDITABLE render — the BDM's copy, with live controls. */
function renderEditablePreview(q: Quotation = quotation()) {
  return render(
    <AppProvider>
      <QuotationPreview
        quotation={q}
        editable
        onChange={() => {
          /* the control's value is not asserted here */
        }}
      />
    </AppProvider>,
  );
}

/**
 * The Validity row's value cell, in the REAL pages.
 *
 * The preview renders the sections TWICE: once in the off-canvas measuring
 * pass (`.print-measure`), whose heights drive the paginator, and once in
 * the pages that actually print (`[data-pdf-page]`). Both must carry the
 * fix — the measuring pass is what the browser print shows, and the real
 * pages are what html2canvas rasterises into the PDF.
 */
function validityValue(container: HTMLElement): HTMLElement {
  const page = container.querySelector("[data-pdf-page]");
  if (!page) throw new Error("no printed page rendered");

  const row = page.querySelector('[aria-label="Validity"]');
  if (!row) throw new Error("no validity value rendered");

  // The value cell is the row's value span — the one that WRAPS the
  // `aria-label="Validity"` element.
  const cell = row.parentElement;
  if (!cell) throw new Error("no validity value cell");

  return cell as HTMLElement;
}

/** The same value cell, in the measuring pass. */
function measuredValidityValue(container: HTMLElement): HTMLElement {
  const measure = container.querySelector(".print-measure");
  if (!measure) throw new Error("no measuring pass rendered");

  const row = measure.querySelector('[aria-label="Validity"]');
  if (!row) throw new Error("no measured validity value rendered");

  return row.parentElement as HTMLElement;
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

describe("quotation preview — validity row", () => {
  it("prints the validity date in the read-only document", () => {
    const { container } = renderPreview();
    expect(validityValue(container).textContent).toContain("2026-12-26");
  });

  it("does not squeeze the validity date into the day-count box", () => {
    const { container } = renderPreview();
    const value = validityValue(container);

    // The day-count box was `w-12` (48px). The read-only render must not
    // inherit it, or the date is laid out in a box narrower than itself and
    // spills past the column border.
    expect(value.className).not.toContain("w-12");

    // The date itself is inside the value cell, and that cell is free too.
    const inner = value.querySelector("span");
    expect(inner).not.toBeNull();
    expect(inner!.className).not.toContain("w-12");
  });

  it("clips a mono value instead of letting it paint past the border", () => {
    const { container } = renderPreview();
    const value = validityValue(container);

    expect(value.className).toContain("overflow-hidden");
    expect(value.className).toContain("whitespace-nowrap");
  });

  it("keeps the prose values wrapping rather than clipping them", () => {
    const { container } = renderPreview();
    const page = container.querySelector("[data-pdf-page]")!;

    // The payment-terms row is prose. Clipping it would silently cut the
    // boilerplate off the document.
    const terms = page.querySelector('[aria-label="Payment terms"]');
    expect(terms).not.toBeNull();

    const cell = terms!.parentElement as HTMLElement;
    expect(cell.className).not.toContain("overflow-hidden");
    expect(cell.className).toContain("break-words");
  });

  it("shows the day count as the editable control", () => {
    // The BDM edits days, not the date — the input must stay a number box.
    const { container } = renderEditablePreview();
    const input = container.querySelector<HTMLInputElement>(
      'input[type="number"][aria-label="Validity"]',
    );
    expect(input).not.toBeNull();
    expect(input!.className).toContain("w-12");
  });

  it("measures the same layout as the printed page", () => {
    // The measuring pass drives the paginator's row heights and the real
    // page is what the PDF rasterises. If the two diverged, the browser
    // print and the PDF would show different layouts.
    const { container } = renderPreview();

    const real = validityValue(container);
    const measured = measuredValidityValue(container);

    expect(measured.className).toBe(real.className);
    expect(measured.textContent).toBe(real.textContent);
  });
});
