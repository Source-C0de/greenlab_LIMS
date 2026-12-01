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
 * A requirement is FREE-FORM: the client may ask for "Provide 5 sterile
 * samples" on one line and write a Latin name on the next. So the direction
 * must come from the CONTENT of the line, not from the app's language.
 *
 * Pinning it to the app's language is wrong in BOTH directions, and the
 * visible symptom is the same either way: an RTL line reorders the runs, so
 * "fahimshahriar" reads as "riahr ahsmihaf" and "Chocolate" as "eroqlohC" —
 * the characters are laid out right-to-left, so the text reads backwards.
 *
 * The fix is `dir="auto"`: the browser derives the direction from the first
 * strong character in the content, so an Arabic requirement lays out
 * right-to-left and a Latin one left-to-right, in the SAME field.
 *
 * These tests pin that pin. Without them, deleting the `dir` attribute puts
 * the bug straight back.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { useEffect, useState } from "react";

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

  it("derives the requirement direction from the text, not from the app language", () => {
    // The requirement is free-form: the client may ask for "Provide 5
    // sterile samples" on one line and write a Latin name or a reference on
    // the next. The direction is therefore read off the CONTENT — a direction
    // pinned to the app's language would lay a Latin name out backwards.
    for (const language of ["en", "ar"] as const) {
      const { container } = renderPreview({ language });

      for (const control of requirementControls(container)) {
        expect(control.getAttribute("dir")).toBe("auto");
      }
      for (const text of requirementText(container)) {
        expect(text.getAttribute("dir")).toBe("auto");
      }
    }
  });

  it("keeps the requirement control off the inherited root direction", () => {
    // The root is RTL in Arabic mode. The control must NOT inherit it —
    // `dir="auto"` overrides the inheritance and derives from the content.
    const { container } = renderPreview({ language: "ar" });

    expect(document.documentElement.getAttribute("dir")).toBe("rtl");

    const control = requirementControls(container)[0];
    expect(control.getAttribute("dir")).toBe("auto");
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
    expect(text!.getAttribute("dir")).toBe("auto");
  });

  it("derives the payment-terms direction from the text too", () => {
    // The other free-text control on the document. Its default is in the
    // app's language, but the BDM may replace it with the other language —
    // so the direction comes from the content, not from the app.
    const { container } = renderPreview({ language: "ar" });

    const terms = container.querySelector<HTMLInputElement>(
      '[data-pdf-page] input[aria-label="Payment terms"]',
    );
    expect(terms).not.toBeNull();
    expect(terms!.getAttribute("dir")).toBe("auto");
  });
});

describe("quotation preview — the requirement caret survives typing", () => {
  /*
    ── The bug ───────────────────────────────────────────────────────────────

    Every keystroke in the requirements box moved the CARET to the far left,
    for English and for Arabic alike.

    The direction of the text is derived from its content (`dir="auto"`), so
    the caret lands at the END of the line — and it stayed there for exactly
    one keystroke before jumping back to the start of the line. Typing
    "fahimshahriar" produced "rriiaahrhsaamhfi".

    A direction problem cannot produce that: the symptom is the same for
    both scripts, and `dir="auto"` already picks the direction from the
    content. So the cause is not WHERE the caret is placed but the DOM being
    REBUILT under it.

    ── The cause ─────────────────────────────────────────────────────────────

    The sync effect rebuilt the text on ordinary keystrokes:

         if (el.innerText === value) return;
         el.innerText = value;

    `innerText` is LAYOUT-DERIVED. It collapses whitespace runs, drops a
    trailing newline, and normalises the soft line breaks the browser
    inserts when text wraps. The stored value is the raw string the user
    typed. The two disagree often enough that the effect re-injected on
    many keystrokes - and assigning `innerText` THROWS THE CHILD NODES AWAY
    and builds new ones, which is where the caret went: it lived in the old
    node, and the new node had no caret to give.

    The rebuild was direction-independent, which is why the bug hit Arabic
    too.


    ── The fix ───────────────────────────────────────────────────────────────

    The `contentEditable` div is made UNCONTROLLED, exactly like an
    uncontrolled `<input>`:

      - It renders NO children. The DOM owns the text, so no re-render can
        rebuild it under the caret.
      - The text is injected imperatively, and thereafter the DOM is the
        source of truth.
      - The text is read back with `textContent` - the LOGICAL text - so it
        round-trips exactly and does not depend on how the line wraps.
      - A re-sync is driven by an explicit "the value changed from OUTSIDE"
        signal rather than by comparing a layout-derived string against the
        stored one, so a keystroke can never trigger a re-injection.

    The measuring pass needs the text IN the DOM at first layout (a
    `contentEditable` div whose text is injected afterwards measures as
    EMPTY), so the text is injected in a layout effect — which runs before
    the browser paints and before the paginator measures.

    The regression tests below assert two things: that the text node the
    user is typing into SURVIVES the keystroke, and that the component does
    not REBUILD the text while the user types. A text node that is preserved
    cannot have moved the caret; a rebuild always does.
  */

  /**
   * Renders the preview the way the REAL PAGE does: the quotation is held in
   * state, and every edit is written straight back into it.
   *
   * The echo is the point. It is what makes the parent hand the control a
   * NEW `value` prop on every keystroke, which is what triggers the re-render
   * that used to rebuild the text node. A test whose parent does not echo
   * would never re-render, and would never see the bug.
   */
  function renderControlled(options: { language?: Language } = {}) {
    function Controlled() {
      const [q, setQ] = useState(() =>
        quotation({ clientRequirements: [""] }),
      );
      return (
        <QuotationPreview
          quotation={q}
          editable
          onChange={(next) => setQ(next)}
        />
      );
    }

    return render(
      <AppProvider>
        <LanguageToggle to={options.language ?? "en"} />
        <Controlled />
      </AppProvider>,
    );
  }

  /**
   * The requirement control, as the user sees it.
   *
   * The FIRST control in the printed page is the one the user types into.
   */
  function firstRequirementControl(container: HTMLElement): HTMLElement {
    const control = container.querySelector<HTMLElement>(
      "[data-pdf-page] [data-requirement-row] [contenteditable]",
    );
    if (!control) throw new Error("no requirement control rendered");
    return control;
  }

  /**
   * Writes text into the control's text node, bypassing any spy on it.
   *
   * The browser mutates the character data of the existing text node as the
   * user types. The test does the same, through the PROTOTYPE's setter, so
   * the spy that watches for the COMPONENT's writes does not record the
   * test's own.
   */
  function writeText(control: HTMLElement, text: string) {
    const node = control.firstChild;
    if (node && node.nodeType === Node.TEXT_NODE) {
      const descriptor = Object.getOwnPropertyDescriptor(
        CharacterData.prototype,
        "data",
      ) as PropertyDescriptor;
      descriptor.set!.call(node, text);
    } else {
      control.textContent = text;
    }
  }

  /**
   * Types into the control the way a browser does.
   *
   * The browser owns the text of a `contentEditable` element: it MUTATES the
   * existing text node's data as the user types, and fires an `input` event
   * afterwards. It does NOT replace the node, and it does NOT rebuild the
   * element's children.
   *
   * So the test mutates the text node in place and then fires the event.
   * A component that rebuilds the text (React reconciling a child, or an
   * effect assigning `textContent`) will be visible here as a replaced
   * text node.
   *
   * The event is dispatched inside `act` so React flushes the state update
   * the handler triggers — the parent echoing the value back, and the
   * re-render that echo causes. Without it the re-render would happen after
   * the assertions, and the test would never see the bug.
   */
  function typeInto(control: HTMLElement, text: string) {
    writeText(control, text);
    act(() => {
      control.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  /**
   * Records every rebuild of the control's text.
   *
   * The caret cannot be measured in jsdom — there is no selection model —
   * so the test watches the two operations that MOVE it, both of which
   * replace the character data of the text node and collapse the selection
   * to the start of the line:
   *
   *   - assigning `nodeValue`/`data` on the text node (React's text-child
   *     update does exactly this), and
   *   - assigning `textContent`/`innerText` on the element, which throws the
   *     child nodes away and builds new ones.
   *
   * Either one is a rebuild, and a rebuild is the reported bug. The browser
   * mutates the node through the DOM API the test uses, so the test's own
   * writes would be recorded too — the helper therefore starts recording
   * only AFTER the first keystroke, which is the moment the component takes
   * over.
   */

  /**
   * Finds an accessor anywhere on an object's prototype chain.
   *
   * `textContent` is defined on `Node.prototype` and `innerText` is not on
   * the prototype at all in jsdom, so a single `getPrototypeOf` is not
   * enough to find either of them.
   */
  function findAccessor(
    target: object,
    property: string,
  ): PropertyDescriptor | undefined {
    let proto: object | null = Object.getPrototypeOf(target);
    while (proto) {
      const descriptor = Object.getOwnPropertyDescriptor(proto, property);
      if (descriptor) return descriptor;
      proto = Object.getPrototypeOf(proto);
    }
    return undefined;
  }

  function watchTextRebuilds(control: HTMLElement) {
    const rebuilds: string[] = [];
    const descriptor = Object.getOwnPropertyDescriptor(
      CharacterData.prototype,
      "data",
    ) as PropertyDescriptor;

    // A write to the character data of the CURRENT text node.
    const watchNode = (node: Node | null) => {
      if (!node || node.nodeType !== Node.TEXT_NODE) return;
      Object.defineProperty(node, "data", {
        configurable: true,
        get() {
          return descriptor.get!.call(this);
        },
        set(next: string) {
          rebuilds.push(`data:${next}`);
          descriptor.set!.call(this, next);
        },
      });
    };
    watchNode(control.firstChild);

    // A replacement of the element's children.
    //
    // The accessor is found by WALKING the prototype chain: `textContent`
    // lives on `Node.prototype`, not on `HTMLDivElement.prototype`, and
    // `innerText` is not on the prototype at all in jsdom.
    for (const property of ["textContent", "innerText"] as const) {
      const original = findAccessor(control, property);
      if (!original?.set) continue;
      Object.defineProperty(control, property, {
        configurable: true,
        get() {
          return original.get!.call(this);
        },
        set(next: string) {
          rebuilds.push(`${property}:${next}`);
          original.set!.call(this, next);
          // The replacement brought a NEW text node — watch it too.
          watchNode(control.firstChild);
        },
      });
    }

    return rebuilds;
  }

  it("does not rebuild the requirement's text while the user types", () => {
    // The parent echoes every edit straight back, so the control gets a new
    // `value` prop — and therefore a re-render — on every keystroke.
    //
    // That re-render must NOT rebuild the text. Replacing the character
    // data collapses the caret to the start of the line — the reported bug.
    const { container } = renderControlled({ language: "ar" });

    const control = firstRequirementControl(container);

    // The first keystroke creates the text node.
    typeInto(control, "f");

    // From here on, every rebuild is one the COMPONENT caused.
    const rebuilds = watchTextRebuilds(control);

    typeInto(control, "fa");
    typeInto(control, "fahimshahriar");

    expect(rebuilds).toEqual([]);
    expect(control.textContent).toBe("fahimshahriar");
  });

  it("does not rebuild the requirement's text while Arabic is typed", () => {
    // The symptom was the same in both scripts, so the fix must hold for
    // both — the bug was in the DOM rebuild, not in the direction.
    const { container } = renderControlled({ language: "ar" });

    const control = firstRequirementControl(container);

    typeInto(control, "ي");
    const rebuilds = watchTextRebuilds(control);

    typeInto(control, "يجب توفير 5 عينات");

    expect(rebuilds).toEqual([]);
    expect(control.textContent).toBe("يجب توفير 5 عينات");
  });

  it("keeps the requirement's text node while the user types", () => {
    // The node itself must survive too: a REPLACED node is rebuilt from
    // scratch, and the caret has no place to live in a node that did not
    // exist a moment ago.
    const { container } = renderControlled({ language: "ar" });

    const control = firstRequirementControl(container);

    typeInto(control, "f");
    const node = control.firstChild;
    expect(node).not.toBeNull();

    typeInto(control, "fa");
    typeInto(control, "fahimshahriar");

    expect(control.firstChild).toBe(node);
    expect(control.textContent).toBe("fahimshahriar");
  });

  it("keeps the requirement's text node while Arabic is typed", () => {
    // The symptom was the same in both scripts, so the fix must hold for
    // both — the bug was in the DOM rebuild, not in the direction.
    const { container } = renderControlled({ language: "ar" });

    const control = firstRequirementControl(container);

    typeInto(control, "ي");
    const node = control.firstChild;
    expect(node).not.toBeNull();

    typeInto(control, "يجب توفير 5 عينات");

    expect(control.firstChild).toBe(node);
    expect(control.textContent).toBe("يجب توفير 5 عينات");
  });

  it("keeps the requirement's text node when the parent echoes the value back", () => {
    // The parent stores the value and hands it straight back, so the prop
    // changes on every keystroke. That echo must NOT be mistaken for an
    // external change — the DOM already shows that text.
    const { container } = renderControlled({ language: "en" });

    const control = firstRequirementControl(container);

    typeInto(control, "f");
    const node = control.firstChild;

    typeInto(control, "fa");

    expect(control.firstChild).toBe(node);
    expect(control.textContent).toBe("fa");
  });

  it("reports the typed text up to the parent", () => {
    // The control is uncontrolled, so the text must be read OUT of the DOM
    // and pushed up — otherwise the requirement would never be saved.
    const onChange = vi.fn();
    const { container } = render(
      <AppProvider>
        <LanguageToggle to="en" />
        <QuotationPreview
          quotation={quotation({ clientRequirements: [""] })}
          editable
          onChange={onChange}
        />
      </AppProvider>,
    );

    typeInto(firstRequirementControl(container), "fahimshahriar");

    expect(onChange).toHaveBeenCalled();
    expect(JSON.stringify(onChange.mock.calls)).toContain("fahimshahriar");
  });

  it("shows a value the parent changed from the outside", () => {
    // The control is uncontrolled, so the ONLY way a new value reaches it is
    // the sync. The parent replaces the value — the language-switch default,
    // or a reloaded draft — and the DOM must show it.
    //
    // This is the case the "the DOM already shows the value" guard must not
    // swallow: the guard has to tell "the user typed this" apart from "the
    // parent changed this", and the parent's value is different from what
    // the user typed.
    const { container, rerender } = render(
      <AppProvider>
        <LanguageToggle to="en" />
        <QuotationPreview
          quotation={quotation({ clientRequirements: ["typed by hand"] })}
          editable
          onChange={vi.fn()}
        />
      </AppProvider>,
    );

    const control = firstRequirementControl(container);
    expect(control.textContent).toBe("typed by hand");

    rerender(
      <AppProvider>
        <LanguageToggle to="en" />
        <QuotationPreview
          quotation={quotation({ clientRequirements: ["replaced by the parent"] })}
          editable
          onChange={vi.fn()}
        />
      </AppProvider>,
    );

    expect(firstRequirementControl(container).textContent).toBe(
      "replaced by the parent",
    );
  });

  it("still shows the text the parent hands it", () => {
    // The div is uncontrolled, so the initial text has to be injected by the
    // component — a `contentEditable` div that renders no children would
    // otherwise start out BLANK.
    const { container } = renderPreview({
      language: "en",
      quotation: quotation({ clientRequirements: ["Provide 5 sterile samples"] }),
    });

    expect(firstRequirementControl(container).textContent).toBe(
      "Provide 5 sterile samples",
    );
  });
});
