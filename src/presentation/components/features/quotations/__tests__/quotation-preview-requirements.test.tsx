/**
 * @vitest-environment jsdom
 *
 * The printed quotation's "Client Requirements" box must be editable on the
 * wizard's preview step, and its ruled lines must stay ONE PER LINE.
 *
 * ── Why the row count matters ─────────────────────────────────────────────
 *
 * The document is paginated DYNAMICALLY. The paginator measures every
 * `[data-requirement-row]`'s height and hands each page a `{from, to}` index
 * range over those rows — the same mechanism the line-items table and the
 * terms clauses use.
 *
 * So the row list and the stored requirements must be the SAME list. If the
 * box rendered a fixed five rows while six requirements were stored, the
 * paginator would measure five rows and the sheet would over-fill. And if the
 * row index did not equal the requirement index, a continuation page's slice
 * would show the wrong requirements.
 *
 * These tests pin that correspondence, and the fact that the measuring pass
 * and the real pages carry the same rows — the measuring pass is what drives
 * the paginator, and the real page is what the PDF rasterises.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { AppProvider } from "@/presentation/providers/AppContext";
import { QuotationPreview } from "../QuotationPreview";
import type { Quotation } from "@/domain/quotation/model";

function quotation(overrides: Partial<Quotation> = {}): Quotation {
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
    ...overrides,
  };
}

/** Render the preview, optionally as the editable wizard preview step. */
function renderPreview(options: {
  quotation?: Quotation;
  editable?: boolean;
  onChange?: (next: Quotation) => void;
} = {}) {
  return render(
    <AppProvider>
      <QuotationPreview
        quotation={options.quotation ?? quotation()}
        editable={options.editable ?? false}
        onChange={options.onChange}
      />
    </AppProvider>,
  );
}

/** The ruled lines on the pages that actually print. */
function realPageRows(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      "[data-pdf-page] [data-requirement-row]",
    ),
  );
}

/** The ruled lines in the off-canvas measuring pass. */
function measuredRows(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      ".print-measure [data-requirement-row]",
    ),
  );
}

/**
 * Types into a requirement control the way a browser does.
 *
 * The browser owns the text of a `contentEditable` element: it mutates the
 * text in the DOM and then fires an `input` event. The control reads the
 * text back out of the DOM, so the test has to put the text IN the DOM —
 * passing a fake `innerText` through `fireEvent` does not change what the
 * control actually reads.
 */
function typeInto(control: Element, text: string) {
  const node = control.firstChild;
  if (node && node.nodeType === Node.TEXT_NODE) {
    (node as Text).data = text;
  } else {
    control.textContent = text;
  }
  fireEvent.input(control);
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

describe("quotation preview — client requirements", () => {
  it("renders five ruled lines in the editable wizard when nothing is typed", () => {
    // The template's five blank lines are the printed form's space to write
    // in — in the EDITABLE wizard the box must look the same whether or not
    // the BDM typed anything.
    const { container } = renderPreview({ editable: true, onChange: vi.fn() });
    expect(realPageRows(container)).toHaveLength(5);
  });

  it("renders only the lines that hold a requirement on the read-only document", () => {
    // On the ISSUED quotation — and therefore on everything the PDF
    // captures — five empty ruled lines are dead space. The read-only
    // document draws one line per stored requirement and nothing more.
    const { container } = renderPreview({
      quotation: quotation({
        clientRequirements: ["Provide 5 water samples", "Send the CoA"],
      }),
    });
    expect(realPageRows(container)).toHaveLength(2);
  });

  it("draws a single ruled line when the read-only document has no requirement", () => {
    // Not zero lines: the block still needs its one ruled line so the
    // section's chrome and its height stay measurable.
    const { container } = renderPreview();
    expect(realPageRows(container)).toHaveLength(1);
  });

  it("renders one ruled line per requirement in the editable wizard", () => {
    const { container } = renderPreview({
      quotation: quotation({
        clientRequirements: ["Provide 5 water samples", "Send the CoA"],
      }),
      editable: true,
      onChange: vi.fn(),
    });
    // Five is the minimum in the editable form, so two requirements still
    // print five lines.
    expect(realPageRows(container)).toHaveLength(5);
  });

  it("adds a sixth ruled line when a sixth requirement is stored", () => {
    // The count is derived from the DATA, never hardcoded to five — the
    // paginator measures one row per requirement, so the two must agree.
    const { container } = renderPreview({
      quotation: quotation({
        clientRequirements: ["a", "b", "c", "d", "e", "f"],
      }),
    });
    expect(realPageRows(container)).toHaveLength(6);
  });

  it("shows each requirement's text on its own line", () => {
    // The row INDEX is the requirement INDEX — the paginator slices the rows
    // by index range, so the two must be the same number.
    const { container } = renderPreview({
      quotation: quotation({
        clientRequirements: ["first", "second", "third"],
      }),
    });
    const rows = realPageRows(container);
    expect(rows[0].textContent).toContain("first");
    expect(rows[1].textContent).toContain("second");
    expect(rows[2].textContent).toContain("third");
    expect(rows.length).toBe(3);
  });

  it("keeps a requirement on its own line when another is edited", () => {
    // The array is stored VERBATIM — an emptied line is not removed, because
    // removing it would shift the lines below it up.
    const { container } = renderPreview({
      quotation: quotation({
        clientRequirements: ["first", "", "third"],
      }),
    });
    const rows = realPageRows(container);
    expect(rows[0].textContent).toContain("first");
    expect(rows[1].textContent).toBe("");
    expect(rows[2].textContent).toContain("third");
  });

  it("keeps the ruled lines in the measuring pass identical to the real page", () => {
    // The measuring pass drives the paginator's row heights, and the real
    // page is what the PDF rasterises. If the two diverged, the browser print
    // and the PDF would show different layouts — and the paginator would
    // split a box it had measured at a different length.
    const { container } = renderPreview({
      quotation: quotation({
        clientRequirements: ["a", "b", "c", "d", "e", "f"],
      }),
    });
    expect(measuredRows(container)).toHaveLength(realPageRows(container).length);
    expect(measuredRows(container)).toHaveLength(6);
  });

  it("renders the requirement controls only when the document is editable", () => {
    const onChange = vi.fn();
    const { container } = renderPreview({
      quotation: quotation({ clientRequirements: ["first"] }),
      editable: true,
      onChange,
    });
    const controls = container.querySelectorAll(
      "[data-pdf-page] [data-requirement-row] [contenteditable]",
    );
    expect(controls).toHaveLength(5);
    expect(controls[0].textContent).toBe("first");
  });

  it("renders the requirements as plain text when the document is read-only", () => {
    // The detail page and the wizard's save step render the same markup
    // without an `onChange` — the box must still show the requirement.
    const { container } = renderPreview({
      quotation: quotation({ clientRequirements: ["first"] }),
    });
    const controls = container.querySelectorAll(
      "[data-pdf-page] [data-requirement-row] [contenteditable]",
    );
    expect(controls).toHaveLength(0);
    expect(realPageRows(container)[0].textContent).toContain("first");
  });

  it("calls onChange with the requirement written on that row", () => {
    const onChange = vi.fn();
    const { container } = renderPreview({
      quotation: quotation({
        clientRequirements: ["first", "second"],
      }),
      editable: true,
      onChange,
    });
    const controls = container.querySelectorAll(
      "[data-pdf-page] [data-requirement-row] [contenteditable]",
    );
    typeInto(controls[1], "changed");

    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as Quotation;
    expect(next.clientRequirements).toEqual(["first", "changed"]);
  });

  it("writes a requirement beyond the stored entries", () => {
    // Writing past the end appends — the array is padded with empty lines
    // so the row index always equals the entry index.
    const onChange = vi.fn();
    const { container } = renderPreview({
      quotation: quotation({ clientRequirements: ["first"] }),
      editable: true,
      onChange,
    });
    const controls = container.querySelectorAll(
      "[data-pdf-page] [data-requirement-row] [contenteditable]",
    );
    typeInto(controls[3], "fourth");

    const next = onChange.mock.calls[0][0] as Quotation;
    expect(next.clientRequirements).toEqual(["first", "", "", "fourth"]);
  });

  it("shows the requirement text in the measuring pass, not just the page", () => {
    // The paginator budgets against the MEASURING pass. A contentEditable
    // div whose text is injected after mount would measure as an empty row
    // while the real page shows the text — so the sheet would overflow into
    // the footer, and `overflow: hidden` would clip it away silently.
    const { container } = renderPreview({
      quotation: quotation({
        clientRequirements: [
          "The customer must provide 5 sterile water samples in sealed containers",
        ],
      }),
    });
    expect(measuredRows(container)[0].textContent).toContain(
      "The customer must provide 5 sterile water samples in sealed containers",
    );
  });

  it("grows the requirement row with its text instead of clipping it", () => {
    // The row's height is a MINIMUM (`min-h-8`), never a fixed `h-8`, and
    // nothing clips the overflow — a requirement that wraps onto a second
    // line must show that line. jsdom has no layout, so the classes are the
    // thing to pin.
    const { container } = renderPreview({
      quotation: quotation({ clientRequirements: ["a"] }),
    });
    for (const row of realPageRows(container)) {
      expect(row.className).toContain("min-h-8");
      expect(row.className).not.toContain("overflow-hidden");
    }
  });

  it("wraps the requirement text instead of scrolling it out of sight", () => {
    // The control is a `contentEditable` div, not an `<input>`: an input
    // cannot wrap, so a long requirement would scroll sideways inside its
    // own scrollport and never be seen. `whitespace-pre-wrap` is what makes
    // the text break onto the next line — and it is also what makes
    // html2canvas rasterise the paragraph correctly in the PDF.
    const { container } = renderPreview({
      quotation: quotation({ clientRequirements: ["a"] }),
      editable: true,
      onChange: vi.fn(),
    });
    const controls = container.querySelectorAll(
      "[data-pdf-page] [data-requirement-row] [contenteditable]",
    );
    for (const control of controls) {
      expect(control.className).toContain("whitespace-pre-wrap");
    }
  });

  it("lays the editable and the read-only renders out alike", () => {
    // The paginator measures one and the browser prints the other, so the
    // two must carry the SAME type — a difference in font size or line
    // height would make the measured height wrong.
    const editable = renderPreview({
      quotation: quotation({ clientRequirements: ["first"] }),
      editable: true,
      onChange: vi.fn(),
    });
    const readOnly = renderPreview({
      quotation: quotation({ clientRequirements: ["first"] }),
    });

    const editableControl = editable.container.querySelector(
      "[data-pdf-page] [data-requirement-row] [contenteditable]",
    )!;
    const readOnlyControl = readOnly.container.querySelector(
      "[data-pdf-page] [data-requirement-row] span",
    )!;

    for (const className of ["text-[13px]", "font-medium", "leading-snug"]) {
      expect(editableControl.className).toContain(className);
      expect(readOnlyControl.className).toContain(className);
    }
  });

  it("keeps a long requirement whole rather than truncating it", () => {
    const long =
      "The customer must provide 5 sterile water samples in sealed, labelled containers within 48 hours of sampling";
    const { container } = renderPreview({
      quotation: quotation({ clientRequirements: [long] }),
    });
    // The whole sentence is in the document — nothing is cut off.
    expect(realPageRows(container)[0].textContent).toContain(long);
  });

  it("renders the bilingual heading unchanged", () => {
    const { container } = renderPreview();
    const section = container.querySelector('[data-section-key="requirements"]');
    expect(section).not.toBeNull();
    expect(section!.textContent).toContain("Requirements from Client");
    expect(section!.textContent).toContain("متطلبات العميل");
  });

  it("gives every requirement control an aria-label", () => {
    // No placeholder is used — html2canvas would print the hint text onto
    // the client's PDF — so the label must be an aria-label.
    const { container } = renderPreview({
      quotation: quotation({ clientRequirements: ["a"] }),
      editable: true,
      onChange: vi.fn(),
    });
    const controls = Array.from(
      container.querySelectorAll<HTMLElement>(
        "[data-pdf-page] [data-requirement-row] [contenteditable]",
      ),
    );
    expect(controls).toHaveLength(5);
    for (const [index, control] of controls.entries()) {
      expect(control.getAttribute("aria-label")).toBe(
        `Client requirement ${index + 1}`,
      );
      expect(control.getAttribute("placeholder")).toBeNull();
    }
  });
});
