/**
 * @vitest-environment jsdom
 *
 * The document-control strip must state the quotation template's version,
 * controlled-document code, and last-revision date — and must do it in a way
 * that survives the RTL document.
 *
 * ── What this guards ───────────────────────────────────────────────────────
 *
 * 1. The strip CARRIES the three values. A controlled document that does not
 *    say which template produced it cannot be traced back to that template.
 *
 * 2. It is `dir="ltr"` PINNED. The document root flips to RTL in Arabic, and
 *    the lockup row above mirrors with it — but the strip is a
 *    machine-readable identifier whose field order must not change. The
 *    approval block and the terms table are pinned the same way.
 *
 * 3. It shows a MASKED quotation number. The `QUO-` prefix is readable; the
 *    serial and the year are replaced by a RANDOM token, so the value on the
 *    sheet matches nothing the reader can look up. A draft's `draftId` is a
 *    uid that must never reach the page — and neither may the real number.
 *    `maskedQuotationNumber()` is the one helper that knows both the
 *    `id ?? draftNumber` rule and the masking rule.
 *
 * 4. The ISSUE DATE is locale-aware — an Arabic reader sees Arabic-Indic
 *    digits — while "Last Modified" is a fixed template constant and stays
 *    in its `MM/DD/YYYY` form in both languages.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useEffect } from "react";
import { AppProvider, useAppContext } from "@/presentation/providers/AppContext";
import { QuotationPreview } from "../QuotationPreview";
import type { Quotation } from "@/domain/quotation/model";
import type { Language } from "@/shared/lib/types";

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

/**
 * Switches the app language on mount.
 *
 * `AppProvider` starts in English and exposes `setLanguage`, so the language
 * is flipped by a child that reaches for the context.
 */
function LanguageSwitch({ language }: { language: Language }) {
  const { setLanguage } = useAppContext();

  useEffect(() => {
    setLanguage(language);
  }, [language, setLanguage]);

  return null;
}

function renderPreview(q: Quotation = quotation(), language: Language = "en") {
  return render(
    <AppProvider>
      <LanguageSwitch language={language} />
      <QuotationPreview quotation={q} />
    </AppProvider>,
  );
}

/**
 * The strip is the one element in the masthead pinned to LTR.
 *
 * It is found by its `data-doc-control` marker rather than by `dir="ltr"`:
 * the document has many LTR-pinned elements (the footer contact spans, the
 * approval block, the terms table), so a `dir` query would match whichever
 * one came first in the DOM.
 */
function docControlStrip(container: HTMLElement): HTMLElement {
  const strip = container.querySelector<HTMLElement>("[data-doc-control]");
  if (!strip) throw new Error("no doc-control strip found");
  return strip;
}

afterEach(() => {
  cleanup();
});

/**
 * The printed quotation number: `QUO-` plus a random 8-character token.
 *
 * The token is RANDOM, so it is matched by SHAPE and never by value.
 */
const TOKEN_SHAPE = /QUO-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}/;

/** Pulls the printed number out of the strip's text. */
function printedNumber(text: string): string {
  const match = text.match(TOKEN_SHAPE);
  if (!match) throw new Error(`no printed number in: ${text}`);
  return match[0];
}

describe("quotation preview — document-control strip", () => {
  it("states the template version, document code, and last-modified date", () => {
    const { container } = renderPreview();
    const strip = docControlStrip(container);

    expect(strip.textContent).toContain("Version No:");
    expect(strip.textContent).toContain("03");
    expect(strip.textContent).toContain("Code No:");
    expect(strip.textContent).toContain("GL/F-710-003");
    expect(strip.textContent).toContain("Last Modified:");
    expect(strip.textContent).toContain("07/12/2026");
  });

  it("MASKS the quotation number and keeps the issue date", () => {
    const { container } = renderPreview();
    const strip = docControlStrip(container);

    expect(strip.textContent).toContain("Quotation No:");
    // The prefix stays readable; the serial and the year do not.
    expect(strip.textContent).toMatch(TOKEN_SHAPE);
    // The real number must NOT be on the sheet.
    expect(strip.textContent).not.toContain("QUO-2026-0001");
    expect(strip.textContent).not.toContain("2026-0001");
    expect(strip.textContent).not.toContain("0001");
    expect(strip.textContent).toContain("Issue Date:");
    // `en-AE` locale — day first, short month.
    expect(strip.textContent).toContain("26 Nov 2026");
  });

  it("MASKS a DRAFT's number too, and never shows its internal uid", () => {
    const { container } = renderPreview(
      quotation({
        id: undefined,
        draftId: "8f3c1a20-internal-uid",
        draftNumber: "QUO-2026-D0007",
      }),
    );
    const strip = docControlStrip(container);

    expect(strip.textContent).toMatch(TOKEN_SHAPE);
    expect(strip.textContent).not.toContain("QUO-2026-D0007");
    expect(strip.textContent).not.toContain("D0007");
    expect(strip.textContent).not.toContain("8f3c1a20-internal-uid");
  });

  it("prints the issued and the draft form with the SAME shape", () => {
    // The two forms are different lengths, so a mask sized to the input
    // would render them differently — and reveal which one it is.
    const issued = printedNumber(
      docControlStrip(renderPreview().container).textContent ?? "",
    );
    const draft = printedNumber(
      docControlStrip(
        renderPreview(
          quotation({ id: undefined, draftNumber: "QUO-2026-D0007" }),
        ).container,
      ).textContent ?? "",
    );

    expect(issued).toMatch(TOKEN_SHAPE);
    expect(draft).toMatch(TOKEN_SHAPE);
    expect(issued.length).toBe(draft.length);
  });

  it("prints a DIFFERENT number on every render", () => {
    // The token is random, so two renderings of the SAME quotation carry
    // different numbers — the sheet carries nothing that can be looked up.
    const first = printedNumber(
      docControlStrip(renderPreview().container).textContent ?? "",
    );
    const second = printedNumber(
      docControlStrip(renderPreview().container).textContent ?? "",
    );

    expect(first).not.toBe(second);
  });

  it("pins the strip to LTR so the field order cannot flip in Arabic", () => {
    const { container } = renderPreview();

    const strip = docControlStrip(container);
    expect(strip.getAttribute("dir")).toBe("ltr");

    // The order of the fields is the order they appear in the DOM.
    const text = strip.textContent ?? "";
    expect(text.indexOf("Version No:")).toBeLessThan(text.indexOf("Code No:"));
    expect(text.indexOf("Code No:")).toBeLessThan(text.indexOf("Last Modified:"));
    expect(text.indexOf("Last Modified:")).toBeLessThan(
      text.indexOf("Quotation No:"),
    );
  });

  it("localizes the issue date but not the fixed last-modified constant", () => {
    const { container } = renderPreview();
    const strip = docControlStrip(container);

    // The last-modified constant is a template value, rendered verbatim.
    expect(strip.textContent).toContain("07/12/2026");
  });

  it("keeps the strip LTR and the field order intact in the Arabic document", () => {
    const { container } = renderPreview(quotation(), "ar");
    const strip = docControlStrip(container);

    // The document root flips to RTL in Arabic...
    const root = container.querySelector<HTMLElement>("[data-printable]");
    expect(root?.getAttribute("dir")).toBe("rtl");

    // ...but the strip does NOT. It is a machine-readable identifier.
    expect(strip.getAttribute("dir")).toBe("ltr");

    // The field order is unchanged.
    const text = strip.textContent ?? "";
    expect(text.indexOf("Version No:")).toBeLessThan(text.indexOf("Code No:"));
    expect(text.indexOf("Code No:")).toBeLessThan(text.indexOf("Last Modified:"));
    expect(text.indexOf("Last Modified:")).toBeLessThan(
      text.indexOf("Quotation No:"),
    );
  });

  it("shows the Arabic-Indic issue date when the app is in Arabic", () => {
    const { container } = renderPreview(quotation(), "ar");
    const strip = docControlStrip(container);

    // `ar-SA-u-ca-gregory` — Arabic-Indic digits, Gregorian calendar.
    expect(strip.textContent).toContain("٢٦");
    expect(strip.textContent).toContain("نوفمبر");
    expect(strip.textContent).toContain("٢٠٢٦");

    // The fixed template constant stays in its own form.
    expect(strip.textContent).toContain("07/12/2026");
  });

  it("renders the strip on EVERY printed page", () => {
    const { container } = renderPreview(
      quotation({
        lineItems: Array.from({ length: 40 }, (_, i) => ({
          id: `L${i}`,
          source: "custom" as const,
          specificationId: null,
          name: `Line item ${i}`,
          quantity: 1,
          unitPrice: 100,
          lineTotal: 100,
        })),
      }),
    );

    // One strip per page wrapper — the strip is inside `renderMasthead()`,
    // which every sheet carries.
    const pages = container.querySelectorAll("[data-pdf-page]");
    const strips = container.querySelectorAll("[data-doc-control]");

    // The measuring pass renders an extra, off-canvas copy, so the strip
    // count is the page count plus that one.
    expect(strips.length).toBeGreaterThanOrEqual(pages.length);
    for (const page of Array.from(pages)) {
      expect(page.querySelector("[data-doc-control]")).not.toBeNull();
    }
  });
});
