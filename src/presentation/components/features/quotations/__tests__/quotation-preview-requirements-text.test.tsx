/**
 * @vitest-environment jsdom
 *
 * The "Requirements from Client" box — the free-text area on the quotation
 * document — must not overflow its ruled line, and typing into it must
 * behave the way the text is written.
 *
 * ── The overflow ───────────────────────────────────────────────────────────
 *
 * The requirement text carried `whitespace-pre-wrap` but no word-breaking,
 * so a requirement made of one long unbreakable token (a reference number,
 * a long chemical name, a URL) was laid out on a single line and painted
 * straight out through the box's right border.
 *
 * ── The typing direction ───────────────────────────────────────────────────
 *
 * `AppProvider` writes the app's direction onto the DOCUMENT ROOT, and `dir`
 * is an INHERITED attribute — so under `<html dir="rtl">` every control that
 * sets no `dir` of its own inherits RTL.
 *
 * The visible symptom: the BDM opens the wizard in ARABIC and types ENGLISH
 * into a requirement. The caret sits at the right edge and each character is
 * appended to the LEFT, so the text reads backwards — "Chocolate" comes out
 * as "eroqlohC".
 *
 * The fix pins `dir` on the control itself, to the app's language.
 *
 * These tests pin that pin. Without them, deleting the `dir` attribute puts
 * the bug straight back.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useEffect } from "react";

import { AppProvider, useAppContext } from "@/presentation/providers/AppContext";
import { QuotationPreview } from "../QuotationPreview";
import type { Quotation } from "@/domain/quotation/model";
import type { Language } from "@/shared/lib/types";

const LONG_TOKEN =
  "SUPERCALIFRAGILISTICEXPIALIDOCIOUSNESSANTIDISESTABLISHMENTARIANISM";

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
 * Flips the app language from inside the SAME provider tree as the preview.
 *
 * `AppProvider` owns the language state, so the only way to change it is
 * through the context it publishes. This probe renders a button that calls
 * `setLanguage`, exactly like the Header's toggle does.
 */
function LanguageToggle({ to }: { to: Language }) {
  const { setLanguage } = useAppContext();
  useEffect(() => {
    setLanguage(to);
  }, [setLanguage, to]);
  return null;
}

function renderPreview(
  options: {
    language?: Language;
    quotation?: Quotation;
    editable?: boolean;
  } = {},
) {
  return render(
    <AppProvider>
      <LanguageToggle to={options.language ?? "en"} />
      <QuotationPreview
        quotation={options.quotation ?? quotation({ clientRequirements: ["first"] })}
        editable={options.editable ?? true}
        onChange={vi.fn()}
      />
    </AppProvider>,
  );
}

/** The requirement controls on the pages that actually print. */
function requirementControls(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      "[data-pdf-page] [data-requirement-row] [contenteditable]",
    ),
  );
}

/** The requirement text on the pages that actually print. */
function requirementText(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      "[data-pdf-page] [data-requirement-row] > span",
    ),
  );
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

describe("quotation preview — client requirements text", () => {
  it("breaks a long unbreakable requirement instead of overflowing the box", () => {
    const { container } = renderPreview({
      quotation: quotation({ clientRequirements: [LONG_TOKEN] }),
    });

    for (const control of requirementControls(container)) {
      expect(control.className).toContain("break-words");
    }
    for (const text of requirementText(container)) {
      expect(text.className).toContain("break-words");
    }
  });

  it("keeps the requirement text whole — breaking is wrapping, not truncating", () => {
    const { container } = renderPreview({
      quotation: quotation({ clientRequirements: [LONG_TOKEN] }),
    });

    const rows = container.querySelectorAll<HTMLElement>(
      "[data-pdf-page] [data-requirement-row]",
    );
    expect(rows[0].textContent).toContain(LONG_TOKEN);
  });

  it("pins the requirement control to LTR while the app language is English", () => {
    const { container } = renderPreview({ language: "en" });

    for (const control of requirementControls(container)) {
      expect(control.getAttribute("dir")).toBe("ltr");
    }
  });

  it("pins the requirement control to RTL while the app language is Arabic", () => {
    const { container } = renderPreview({ language: "ar" });

    for (const control of requirementControls(container)) {
      expect(control.getAttribute("dir")).toBe("rtl");
    }
  });

  it("pins the requirement control even when the document root is RTL", () => {
    // The root is RTL — so the control MUST override it, otherwise it
    // inherits RTL and typing English goes backwards.
    const { container } = renderPreview({ language: "ar" });

    expect(document.documentElement.getAttribute("dir")).toBe("rtl");

    const control = requirementControls(container)[0];
    expect(control.getAttribute("dir")).toBe("rtl");
  });

  it("pins the read-only requirement text as well", () => {
    // The printed document must lay the text out the same way the editable
    // one does — the paginator measures one and prints the other.
    const { container } = render(
      <AppProvider>
        <LanguageToggle to="ar" />
        <QuotationPreview
          quotation={quotation({ clientRequirements: ["first"] })}
        />
      </AppProvider>,
    );

    const text = container.querySelector<HTMLElement>(
      "[data-pdf-page] [data-requirement-row] > span",
    );
    expect(text).not.toBeNull();
    expect(text!.getAttribute("dir")).toBe("rtl");
  });

  it("pins the payment-terms field to the app language", () => {
    // The other free-text control on the document. It inherits RTL from the
    // root just the same.
    const { container } = renderPreview({ language: "ar" });

    const terms = container.querySelector<HTMLInputElement>(
      '[data-pdf-page] input[aria-label="Payment terms"]',
    );
    expect(terms).not.toBeNull();
    expect(terms!.getAttribute("dir")).toBe("rtl");
  });
});
