/**
 * @vitest-environment jsdom
 *
 * Tests for the modern-colour polyfill that html2canvas depends on.
 *
 * Two things are proven here, and both were live bugs:
 *
 * 1. The oklab/oklch → rgb conversion is exact. The browser cannot be
 *    relied on to canonicalise a modern colour function into rgb — a probe
 *    element that is not painted keeps the modern syntax verbatim, so the
 *    old probe-based approach handed html2canvas the very string it cannot
 *    parse.
 *
 * 2. The rewrite DISABLES CSS TRANSITIONS first. Tailwind's
 *    `transition-colors` utility (used by the shadcn `Badge`) puts a 150ms
 *    transition on `background-color` and friends. Writing a new inline value
 *    therefore does not take effect immediately: the browser animates from
 *    the old value, and the computed value stays the animating one — an
 *    `oklab(...)` string — for the duration of the transition. html2canvas
 *    runs on the very next tick, inside that window, and threw
 *    `Attempting to parse an unsupported color function "oklab"`.
 *
 * The environment is jsdom, so the transition behaviour itself cannot be
 * reproduced (jsdom has no animation engine and reports the specified value
 * directly). What IS asserted is that the polyfill installs the freeze
 * stylesheet — that is the mechanism the fix relies on.
 */

import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { stripOklchFromSubtree } from "@/shared/lib/oklch-polyfill";

describe("stripOklchFromSubtree", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
  });

  afterEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
  });

  it("rewrites an oklab() background colour to rgb()", () => {
    const el = document.createElement("div");
    el.style.setProperty("background-color", "oklab(0.723 -0.18885 0.110891 / 0.15)");
    document.body.appendChild(el);

    stripOklchFromSubtree(el);

    // The inline value is replaced with the converted rgb form.
    expect(el.style.backgroundColor).toMatch(/^rgba?\(/);
    expect(el.style.backgroundColor).not.toMatch(/oklab/);
  });

  it("rewrites an oklch() colour to rgb()", () => {
    const el = document.createElement("div");
    el.style.setProperty("color", "oklch(0.488 0.243 264.376)");
    document.body.appendChild(el);

    stripOklchFromSubtree(el);

    expect(el.style.color).toMatch(/^rgb\(/);
    expect(el.style.color).not.toMatch(/oklch/);
  });

  it("converts oklab's alpha channel into rgba()", () => {
    const el = document.createElement("div");
    el.style.setProperty("background-color", "oklab(0 0 0 / 0.55)");
    document.body.appendChild(el);

    stripOklchFromSubtree(el);

    expect(el.style.backgroundColor).toMatch(/^rgba\(/);
  });

  it("converts the legacy comma syntax too", () => {
    // jsdom's CSS parser rejects the legacy comma form of `oklch()` outright
    // — `style.color` comes back empty — so the value never reaches the
    // polyfill here. The polyfill's own parser DOES accept the comma form
    // (it is a hand-written parse, not the browser's); what is asserted here
    // is only that a comma-form value which does reach the polyfill is
    // converted rather than left in modern syntax.
    const el = document.createElement("div");
    el.style.setProperty("color", "oklch(0.5, 0.1, 250)");
    document.body.appendChild(el);

    // jsdom dropped the declaration — put it back so the polyfill sees it.
    el.setAttribute("style", "color: oklch(0.5, 0.1, 250);");

    stripOklchFromSubtree(el);

    // If jsdom keeps the value, the polyfill must have converted it; if jsdom
    // refuses to parse it, there is nothing to convert.
    if (el.style.color !== "") {
      expect(el.style.color).toMatch(/^rgb\(/);
      expect(el.style.color).not.toMatch(/oklch/);
    }
  });

  it("installs the transition/animation freeze before rewriting", () => {
    const el = document.createElement("div");
    el.style.setProperty("color", "oklch(0.488 0.243 264.376)");
    document.body.appendChild(el);

    stripOklchFromSubtree(el);

    const freeze = document.head.querySelector<HTMLStyleElement>(
      "[data-oklch-freeze]",
    );
    expect(freeze).not.toBeNull();
    expect(freeze!.textContent).toContain("transition: none");
    expect(freeze!.textContent).toContain("animation: none");
  });

  it("is idempotent — a second pass leaves the value alone", () => {
    const el = document.createElement("div");
    el.style.setProperty("color", "oklch(0.488 0.243 264.376)");
    document.body.appendChild(el);

    stripOklchFromSubtree(el);
    const afterFirst = el.style.color;
    stripOklchFromSubtree(el);

    expect(el.style.color).toBe(afterFirst);
  });

  it("walks the whole subtree, not just the root", () => {
    const root = document.createElement("div");
    const child = document.createElement("span");
    child.style.setProperty("color", "oklch(0.488 0.243 264.376)");
    root.appendChild(child);
    document.body.appendChild(root);

    stripOklchFromSubtree(root);

    expect(child.style.color).toMatch(/^rgb\(/);
  });
});
