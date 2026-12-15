/**
 * Tailwind v4 generates `oklch()` color values in its compiled CSS. The
 * bundled `html2canvas@1.4.1` library does NOT understand `oklch()` and
 * throws `Attempting to parse an unsupported color function "oklch"`. This
 * silently kills PDF generation.
 *
 * This module walks a DOM subtree and, for every element, rewrites the inline
 * `style.color`, `style.backgroundColor`, `style.borderColor`, etc. with the
 * COMPUTED rgb equivalent of whatever Tailwind wrote. Once the values are
 * rgb(), html2canvas can parse them.
 *
 * Why this works:
 *   - `getComputedStyle(el).color` always resolves to a `rgb(...)` /
 *     `rgba(...)` string, even if the underlying stylesheet uses `oklch()`.
 *   - We then write that resolved value back to `el.style.color`, which
 *     makes it the inline (highest-specificity) value and the one html2canvas
 *     will use.
 *
 * Caveats:
 *   - We only rewrite the color-bearing properties html2canvas cares about
 *     (color, background, border, outline, fill, stroke, box-shadow, text-shadow).
 *     Other properties are left alone.
 *   - The polyfill is idempotent — running it twice is safe.
 */

const COLOR_PROPS = [
  "color",
  "background-color",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "outline-color",
  "fill",
  "stroke",
  "caret-color",
  "text-decoration-color",
  "column-rule-color",
  "accent-color",
] as const;

const SHADOW_PROPS = [
  "box-shadow",
  "text-shadow",
] as const;

/**
 * Match any modern CSS color function html2canvas@1.4.1 doesn't understand:
 *   - `oklch()` (Tailwind v4 default)
 *   - `oklab()` (Tailwind v4 secondary)
 *   - `color()` with named color spaces
 *   - `lab()`, `lch()`, `hsl()` (with modern syntax Tailwind uses)
 *
 * The probe below resolves ALL of these — the browser's `getComputedStyle()`
 * always returns rgb()/rgba() as the canonical form for any parseable color.
 */
function hasUnsupportedColorFunction(value: string): boolean {
  return /\b(?:oklch|oklab|lab|lch|color|hsl|hwb)\s*\(/i.test(value);
}

/* ------------------------------------------------------------------ *
 * Converting oklab / oklch to rgb IN JAVASCRIPT.
 *
 * The original approach — set the value on a probe element and read it
 * back — relied on the browser canonicalising a modern color function to
 * rgb(). That assumption is FALSE on some builds: Chromium keeps the
 * modern syntax verbatim when the element is not actually painted (the
 * probe is `visibility: hidden`), so the probe returned `oklab(...)`
 * unchanged and the polyfill wrote that straight back — the very value
 * html2canvas cannot parse. The PDF export then failed with
 * `Attempting to parse an unsupported color function "oklab"`.
 *
 * So the conversion is done here, by hand, from the CSS Color 4
 * definitions. It is exact, it does not depend on the browser's
 * canonicalisation behaviour, and it needs no DOM.
 * ------------------------------------------------------------------ */

/** A colour in the Oklab cone, with straight (non-premultiplied) alpha. */
interface OklabColor {
  l: number;
  a: number;
  b: number;
  alpha: number;
}

/**
 * Parse `oklab(L a b / alpha)` and `oklch(L C H / alpha)`.
 *
 * The alpha may be written as a percentage or a number, and the whole
 * function may use the legacy comma syntax (`oklch(0.5, 0.1, 250)`) —
 * Tailwind emits the modern space-separated form, but both are accepted
 * here so a hand-written value does not slip through.
 *
 * Returns `null` for anything it does not recognise.
 */
function parseModernColor(value: string): OklabColor | null {
  const match = value
    .trim()
    .match(/^(oklab|oklch)\s*\(([^)]*)\)$/i);
  if (!match) return null;

  const fn = match[1].toLowerCase();
  const body = match[2].trim();

  // Split the components. The legacy comma syntax puts an alpha in a
  // fourth comma-separated slot; the modern syntax separates the alpha
  // with a slash.
  let components: string[];
  let alphaText: string | null = null;

  if (body.includes("/")) {
    const [main, alpha] = body.split("/");
    components = main.trim().split(/\s+/);
    alphaText = alpha.trim();
  } else if (body.includes(",")) {
    components = body.split(",").map((part) => part.trim());
    if (components.length === 4) {
      alphaText = components.pop()!;
    }
  } else {
    components = body.split(/\s+/);
  }

  if (components.length < 3) return null;

  const l = parseFloat(components[0]);
  const second = parseFloat(components[1]);
  const third = parseFloat(components[2]);
  if (!Number.isFinite(l) || !Number.isFinite(second) || !Number.isFinite(third)) {
    return null;
  }

  let a: number;
  let b: number;
  if (fn === "oklab") {
    a = second;
    b = third;
  } else {
    // oklch → oklab: a = C·cos(H°), b = C·sin(H°)
    const chroma = second;
    const hue = (third * Math.PI) / 180;
    a = chroma * Math.cos(hue);
    b = chroma * Math.sin(hue);
  }

  let alpha = 1;
  if (alphaText) {
    alpha = alphaText.endsWith("%")
      ? parseFloat(alphaText) / 100
      : parseFloat(alphaText);
    if (!Number.isFinite(alpha)) alpha = 1;
  }

  return { l, a, b, alpha: Math.min(1, Math.max(0, alpha)) };
}

/** The Oklab → linear sRGB matrix from CSS Color 4 §12. */
function oklabToLinearSrgb(c: OklabColor): [number, number, number] {
  const l_ = c.l + 0.3963377774 * c.a + 0.2158037573 * c.b;
  const m_ = c.l - 0.1055613458 * c.a - 0.0638541728 * c.b;
  const s_ = c.l - 0.0894841775 * c.a - 1.291485548 * c.b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** The sRGB transfer function (linear → encoded), CSS Color 4 §12. */
function encodeSrgb(channel: number): number {
  const sign = channel < 0 ? -1 : 1;
  const abs = Math.abs(channel);
  if (abs <= 0.0031308) return channel * 12.92;
  return sign * (1.055 * Math.pow(abs, 1 / 2.4) - 0.055);
}

/**
 * Convert an `oklab()` / `oklch()` string to the `rgb()` / `rgba()` string
 * html2canvas can parse.
 *
 * The channels are clamped to 0..255 — a colour outside the sRGB gamut is
 * brought to the nearest representable one, which is what the browser's own
 * painter does.
 *
 * Returns `null` when the value is not a colour this function understands.
 */
function modernColorToRgb(value: string): string | null {
  const parsed = parseModernColor(value);
  if (!parsed) return null;

  const [r, g, b] = oklabToLinearSrgb(parsed);

  const r8 = Math.round(Math.min(1, Math.max(0, encodeSrgb(r))) * 255);
  const g8 = Math.round(Math.min(1, Math.max(0, encodeSrgb(g))) * 255);
  const b8 = Math.round(Math.min(1, Math.max(0, encodeSrgb(b))) * 255);

  if (parsed.alpha >= 1) {
    return `rgb(${r8}, ${g8}, ${b8})`;
  }
  return `rgba(${r8}, ${g8}, ${b8}, ${parsed.alpha})`;
}

/**
 * Resolve `oklch()` in a single property by reading the computed style (which
 * always returns rgb/rgba) and writing it back to the inline style. If the
 * computed value still contains `oklch()` (very rare — only if the browser
 * itself doesn't support it), fall back to a neutral default.
 */
function rewriteProp(
  el: HTMLElement,
  prop: (typeof COLOR_PROPS)[number] | (typeof SHADOW_PROPS)[number],
  isShadow: boolean,
): void {
  const computed = window.getComputedStyle(el);
  // For shadow props, read the property; for colors, use getPropertyValue with
  // the standard naming so we get the resolved color out of any shorthand.
  const value = computed.getPropertyValue(prop);
  if (!value || value === "none" || value === "initial") return;
  if (!hasUnsupportedColorFunction(value)) return;

  /*
    Convert the modern color function BY HAND first.

    The browser cannot be relied on to canonicalise it: a probe element that
    is not painted keeps the modern syntax verbatim, so reading it back
    would hand html2canvas the very string it cannot parse.
  */
  const converted = modernColorToRgb(value);
  if (converted) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (el.style as any)[prop] = converted;
    return;
  }

  // Resolve via a temporary element — this forces the browser to give us the
  // final rgb value for any color-bearing string (incl. shadow stacks).
  const probe = document.createElement("div");
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  probe.style.pointerEvents = "none";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (probe.style as any)[prop] = value;
  document.body.appendChild(probe);
  const resolved = window.getComputedStyle(probe).getPropertyValue(prop);
  document.body.removeChild(probe);

  if (!resolved || hasUnsupportedColorFunction(resolved)) {
    // Couldn't resolve. For shadows, drop to "none" to avoid the parser error.
    // For colors, fall back to a neutral that always parses.
    if (isShadow) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (el.style as any)[prop] = "none";
    } else if (prop === "color") {
      el.style.color = "#000000";
    } else if (prop.startsWith("background")) {
      el.style.backgroundColor = "transparent";
    } else if (prop.startsWith("border")) {
      el.style.borderColor = "currentColor";
    }
    return;
  }

  // Write the resolved value back to the inline style. This shadows whatever
  // the stylesheet says with a same-meaning rgb value html2canvas understands.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (el.style as any)[prop] = resolved;
}

/**
 * The `<style>` element that neutralises transitions and animations while the
 * subtree is being rewritten. It is inserted into `<head>` (not into the
 * captured node) so it never appears in the captured output.
 */
let freezeStyleEl: HTMLStyleElement | null = null;

/**
 * Turn off CSS transitions and animations for the whole document.
 *
 * WHY THIS IS NECESSARY — and it is the reason the PDF export used to die with
 * `Attempting to parse an unsupported color function "oklab"` even though every
 * inline style had already been rewritten to rgb.
 *
 * Tailwind's `transition-colors` utility (used by the shadcn `Badge`, among
 * others) puts a 150ms transition on `background-color`, `color`,
 * `border-color`, `outline-color`, `text-decoration-color`, `fill` and
 * `stroke`. Writing a new inline value therefore does NOT take effect
 * immediately: the browser starts animating from the old value, and the
 * COMPUTED value stays the animating one — `oklab(...)` — for the duration of
 * the transition.
 *
 * The polyfill rewrites the value and returns; html2canvas is called on the
 * very next tick, well inside the 150ms window, so it reads the interpolated
 * `oklab(...)` and throws.
 *
 * Disabling the transition makes the new value apply immediately, so the
 * computed style is the rgb value the moment the polyfill returns.
 */
function freezeTransitions(): void {
  if (freezeStyleEl?.isConnected) return;
  freezeStyleEl = document.createElement("style");
  freezeStyleEl.setAttribute("data-oklch-freeze", "");
  freezeStyleEl.textContent =
    "*, *::before, *::after { transition: none !important; animation: none !important; }";
  document.head.appendChild(freezeStyleEl);
}

/**
 * Walk a DOM subtree and rewrite every element's color-bearing properties so
 * that no computed style returns an `oklch()` string. html2canvas can then
 * parse every color without throwing.
 *
 * Idempotent — safe to call multiple times on the same subtree.
 */
export function stripOklchFromSubtree(root: HTMLElement): void {
  // Must happen BEFORE the rewrite: with transitions on, the computed value
  // lags the inline value and html2canvas would capture the animation's
  // intermediate `oklab(...)` colour.
  freezeTransitions();

  const all = [root, ...root.querySelectorAll<HTMLElement>("*")];
  for (const el of all) {
    for (const prop of COLOR_PROPS) {
      rewriteProp(el, prop, false);
    }
    for (const prop of SHADOW_PROPS) {
      rewriteProp(el, prop, true);
    }
    rewriteTextStroke(el);
    rewriteBackgroundImage(el);
  }
}

/**
 * `-webkit-text-stroke-color` is read by html2canvas and, like `color`, it
 * resolves to the element's text colour. Its computed value therefore carries
 * the same `oklch(...)` string and has to be rewritten as well.
 *
 * The property has no `border`-style shorthand, so the longhand is the only
 * thing to set.
 */
function rewriteTextStroke(el: HTMLElement): void {
  const value = window.getComputedStyle(el).getPropertyValue("-webkit-text-stroke-color");
  if (!value || !hasUnsupportedColorFunction(value)) return;
  const converted = modernColorToRgb(value);
  if (!converted) return;
  el.style.webkitTextStrokeColor = converted;
}

/**
 * `background-image` carries gradients, and a gradient's colour stops are
 * full colour functions in their own right — `linear-gradient(to right,
 * oklch(...) 0%, oklch(...) 100%)`. html2canvas parses the stops, so a
 * gradient left in modern syntax is enough to kill the whole capture.
 *
 * The stops are converted in place, keeping the gradient's geometry untouched.
 */
function rewriteBackgroundImage(el: HTMLElement): void {
  const value = window.getComputedStyle(el).getPropertyValue("background-image");
  if (!value || value === "none" || !hasUnsupportedColorFunction(value)) return;

  // Replace every modern colour function inside the value with its rgb form.
  const converted = value.replace(
    /\b(oklab|oklch)\s*\([^)]*\)/gi,
    (match) => modernColorToRgb(match) ?? match,
  );

  // Anything still unresolved (an `hsl()`/`color()` we do not convert) would
  // make html2canvas throw, so drop the image rather than risk the capture.
  if (hasUnsupportedColorFunction(converted)) {
    el.style.backgroundImage = "none";
    return;
  }

  el.style.backgroundImage = converted;
}
