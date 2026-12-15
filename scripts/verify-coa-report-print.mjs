/**
 * Runtime verification of the Certificate of Analysis print layout.
 *
 * Drives the real app in Chromium and inspects the rendered DOM:
 *   - the COA renders as A4 sheets, each 210mm wide (794px);
 *   - the masthead (business-card lockup + document-control strip) is on
 *     EVERY page, not just the first;
 *   - every page carries a footer whose "Page N of M" total EQUALS the real
 *     number of rendered sheets — the page count is derived, not fixed;
 *   - the footer is the LAST child of its sheet, so the stylesheet pins it
 *     to the sheet's bottom edge;
 *   - no sheet's body overflows its 297mm height (the wrapper has
 *     `overflow: hidden`, so overflowing content would be silently cropped);
 *   - no sheet but the last ends more than a sliver above the footer — a
 *     half-empty sheet means the paginator is not filling the paper;
 *   - no field label wraps onto a second line;
 *   - the images are sized by HEIGHT, not by width — html2canvas ignores
 *     `object-fit`, so a width-sized image rasterises taller than its box
 *     and the sheet crops the top off it.
 */
import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const SAMPLE_ID = process.env.SAMPLE_ID ?? "FD-2024-0001";

/**
 * How much empty space is tolerated at the bottom of a sheet.
 *
 * The last sheet may legitimately end short — the document simply ran out
 * of content. Every OTHER sheet must be filled, or the paginator left a
 * gap it could have used.
 */
const MAX_FILL_GAP_PX = 120;

let failures = 0;
const ok = (name, cond, detail = "") => {
  if (cond) {
    console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ""}`);
  } else {
    failures++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
};

/** Read the rendered sheets out of the document. */
const readPages = () =>
  Array.from(document.querySelectorAll("[data-pdf-page]")).map((p, i) => {
    const box = p.getBoundingClientRect();
    const children = Array.from(p.children);
    const last = children[children.length - 1];
    const footerSpan = Array.from(p.querySelectorAll("span")).find((s) =>
      /^Page \d+ of \d+$/.test(s.textContent.trim()),
    );

    // The body sits between the masthead and the footer.
    const body = children.length >= 3 ? children[1] : null;

    // The footer's own top edge — the gap above it is the empty space.
    const footerBox = footerSpan
      ? footerSpan.closest(".border-t")?.getBoundingClientRect()
      : null;

    // Every field label — a wrapped label reports more than one client rect.
    const labelRects = Array.from(p.querySelectorAll("th[scope='row']")).map(
      (el) => ({
        text: el.textContent.replace(/\s+/g, " ").trim().slice(0, 30),
        lines: el.getClientRects().length,
        height: Math.round(el.getBoundingClientRect().height),
      }),
    );

    // The results table's rows, with their index, so a split can be checked
    // for gaps and overlaps.
    const resultRows = Array.from(p.querySelectorAll("[data-result-row]")).map(
      (el) => Number(el.getAttribute("data-result-row-index") ?? -1),
    );

    return {
      index: i + 1,
      width: Math.round(box.width),
      height: Math.round(box.height),
      hasMastheadLogo: !!p.querySelector("img[src*='GL LOGO_Business Card 1.svg']"),
      hasCompanyText: !!p.querySelector("img[src*='TEXT_Business Card 1.svg']"),
      hasDocControl: !!p.querySelector("[data-doc-control]"),
      docControlText: (p.querySelector("[data-doc-control]")?.textContent ?? "").trim(),
      footerText: footerSpan ? footerSpan.textContent.trim() : null,
      footerIsLastChild: last === footerSpan?.parentElement?.parentElement?.parentElement
        ? true
        : !!(last && last.textContent?.includes("Page ")),
      hasIsoLine: (p.textContent ?? "").includes("ISO/IEC 17025:2017"),
      hasContactRow:
        (p.textContent ?? "").includes("29, New Industrial Area, Riyadh 14334") &&
        (p.textContent ?? "").includes("www.greenlab.com.sa"),
      // How far the body reaches, relative to the sheet's bottom edge.
      bodyBottom: body ? Math.round(body.getBoundingClientRect().bottom) : null,
      sheetBottom: Math.round(box.bottom),
      // The empty space between the body and the footer.
      fillGap: body && footerBox ? Math.round(footerBox.top - body.getBoundingClientRect().bottom) : null,
      labelRects,
      resultRows,
      // A width-sized image would be wider than its natural aspect implies.
      logoHeight: (() => {
        const img = p.querySelector("img[src*='GL LOGO_Business Card 1.svg']");
        if (!img) return null;
        const r = img.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height) };
      })(),
    };
  });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });

const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));

console.log(`Opening the COA for sample ${SAMPLE_ID}…`);
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });

// The mock adapter accepts any credentials; the role picker writes the
// ambient role. A full page load drops the in-memory session, so the route
// is entered by a client-side navigation.
await page.getByPlaceholder("admin").fill("admin");
await page.locator('input[type="password"]').fill("admin");
await page
  .getByRole("button", { name: /Sign In|تسجيل الدخول/i })
  .first()
  .click();
await page.waitForTimeout(1200);

await page.evaluate((sid) => {
  window.history.pushState({}, "", `/samples/${sid}/report`);
  window.dispatchEvent(new PopStateEvent("popstate"));
}, SAMPLE_ID);
await page.waitForTimeout(1500);

const pages = await page.evaluate(readPages);
const sheetCount = pages.length;

console.log("\nRendered sheets:");
for (const p of pages) {
  console.log(
    `  sheet ${p.index}: ${p.width}×${p.height}px  masthead=${p.hasMastheadLogo}/${p.hasCompanyText}  docControl=${p.hasDocControl}  footer="${p.footerText}"  gap=${p.fillGap}px  rows=[${p.resultRows.join(",")}]`,
  );
}

console.log("\nChecks:");
ok("at least one sheet rendered", sheetCount >= 1, `${sheetCount} sheet(s)`);
ok(
  "every sheet is 210mm wide (794px)",
  sheetCount > 0 && pages.every((p) => Math.abs(p.width - 794) <= 2),
  pages.map((p) => p.width).join(", "),
);
ok(
  "every sheet is one A4 page tall (1122px)",
  sheetCount > 0 && pages.every((p) => Math.abs(p.height - 1122) <= 2),
  pages.map((p) => p.height).join(", "),
);
ok(
  "the masthead logo is on EVERY sheet",
  sheetCount > 0 && pages.every((p) => p.hasMastheadLogo && p.hasCompanyText),
  pages.map((p) => `${p.index}:${p.hasMastheadLogo && p.hasCompanyText}`).join(" "),
);
ok(
  "the document-control strip is on EVERY sheet",
  sheetCount > 0 && pages.every((p) => p.hasDocControl),
  pages.map((p) => `${p.index}:${p.hasDocControl}`).join(" "),
);
ok(
  "the doc-control strip carries the REPORT's own code (780), not the quotation's (710)",
  sheetCount > 0 && pages.every((p) => p.docControlText.includes("GL/F-780-001")),
  pages[0]?.docControlText.slice(0, 90),
);
ok(
  "the doc-control strip is LTR-pinned",
  sheetCount > 0 &&
    pages.every(
      (p) =>
        (p.docControlText.indexOf("Version No:") ?? -1) <
        (p.docControlText.indexOf("Code No:") ?? -1),
    ),
);
ok(
  "the doc-control strip reads as ONE run in the documented order",
  sheetCount > 0 &&
    pages.every((p) => {
      const order = [
        "Version No:",
        "Code No:",
        "Last Modified:",
        "Report No:",
        "Issue Date:",
      ];
      const positions = order.map((label) => p.docControlText.indexOf(label));
      // Every label is present, and they appear in this order.
      return (
        positions.every((pos) => pos >= 0) &&
        positions.every((pos, i) => i === 0 || pos > positions[i - 1])
      );
    }),
  pages[0]?.docControlText.slice(0, 110),
);
ok(
  "the doc-control strip's issue date is ISO (YYYY-MM-DD)",
  sheetCount > 0 &&
    pages.every((p) => /Issue Date:\s*\d{4}-\d{2}-\d{2}/.test(p.docControlText)),
  pages[0]?.docControlText.match(/Issue Date:\s*\S+/)?.[0] ?? "—",
);
ok(
  "every sheet's footer says 'Page N of <the real sheet count>'",
  sheetCount > 0 &&
    pages.every((p) => p.footerText === `Page ${p.index} of ${sheetCount}`),
  pages.map((p) => p.footerText).join(" | "),
);
ok(
  "every sheet has the ISO accreditation line",
  sheetCount > 0 && pages.every((p) => p.hasIsoLine),
);
ok(
  "every sheet has the lab contact row",
  sheetCount > 0 && pages.every((p) => p.hasContactRow),
);
ok(
  "the footer is the LAST child of its sheet (so it pins to the bottom edge)",
  sheetCount > 0 && pages.every((p) => p.footerIsLastChild),
);
ok(
  "no sheet's body overflows the 297mm height (content would be cropped)",
  sheetCount > 0 &&
    pages.every(
      (p) =>
        p.bodyBottom === null ||
        // The footer is ~34px tall and sits at the sheet bottom; the body must
        // clear it. A 4px tolerance covers the footer's border.
        p.bodyBottom <= p.sheetBottom - 30,
    ),
  pages.map((p) => `${p.index}: ${p.bodyBottom}/${p.sheetBottom}`).join(" "),
);
ok(
  "every sheet but the last is FILLED (no half-empty page)",
  sheetCount > 0 &&
    pages
      .slice(0, -1)
      .every((p) => p.fillGap !== null && p.fillGap <= MAX_FILL_GAP_PX),
  pages.map((p) => `${p.index}:${p.fillGap}px`).join(" "),
);
ok(
  "no field label wraps onto a second line",
  sheetCount > 0 &&
    pages.every((p) => p.labelRects.every((l) => l.lines <= 1)),
  pages
    .flatMap((p) => p.labelRects.filter((l) => l.lines > 1).map((l) => l.text))
    .slice(0, 5)
    .join(" | ") || "none wrapped",
);
ok(
  "the results table's rows are complete and non-overlapping across sheets",
  (() => {
    const all = pages.flatMap((p) => p.resultRows);
    if (all.length === 0) return true; // no parameters on this sample
    const sorted = [...all].sort((a, b) => a - b);
    return sorted.every((v, i) => v === i);
  })(),
  pages.flatMap((p) => p.resultRows).join(","),
);
ok(
  "the masthead logo is sized by HEIGHT (not cropped by the sheet)",
  sheetCount > 0 &&
    pages.every((p) => p.logoHeight === null || p.logoHeight.h <= 66),
  pages.map((p) => (p.logoHeight ? `${p.logoHeight.w}×${p.logoHeight.h}` : "—")).join(" "),
);
ok("no runtime errors", errors.length === 0, errors.slice(0, 3).join(" | "));

/* ------------------------------------------------------------------ *
 * THE PDF EXPORT.
 *
 * The screen preview and the downloaded PDF are two different renderers:
 * the preview is the browser, the PDF is html2canvas rasterising a clone of
 * the document. html2canvas@1.4.1 only understands rgb()/rgba()/hsl()/hsla(),
 * and Tailwind v4 emits oklch()/oklab() — so the export used to die with
 * `Attempting to parse an unsupported color function "oklab"`.
 *
 * The page count is checked against the preview: a PDF with a different number
 * of pages means the paginator and the exporter disagree.
 * ------------------------------------------------------------------ */
console.log("\nPDF export:");

let pdfText = "";
let pdfPageCount = 0;
let pdfError = null;
try {
  const downloadPromise = page.waitForEvent("download", { timeout: 90000 });
  await page.getByRole("button", { name: /Download PDF/i }).click();
  const download = await downloadPromise;
  const path = await download.path();
  pdfText = readFileSync(path).toString("latin1");
  pdfPageCount = (pdfText.match(/\/Type\s*\/Page[^s]/g) || []).length;
} catch (err) {
  pdfError = err instanceof Error ? err.message : String(err);
  // The failure is usually logged by the page's own error handler.
  for (const e of errors) {
    if (/unsupported color function|PDF generation error/i.test(e)) pdfError ??= e;
  }
}

ok(
  "the PDF download completes without an error",
  pdfError === null,
  pdfError ? pdfError.slice(0, 160) : `${pdfPageCount} page(s)`,
);
ok(
  "the PDF has the SAME page count as the preview",
  pdfError === null && pdfPageCount === sheetCount,
  `pdf=${pdfPageCount} preview=${sheetCount}`,
);
ok(
  "every PDF page is A4 portrait (595×842pt)",
  pdfError === null &&
    [...pdfText.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)].every(
      (m) => Math.abs(Number(m[1]) - 595) <= 2 && Math.abs(Number(m[2]) - 842) <= 2,
    ),
  [...pdfText.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)]
    .map((m) => `${m[1]}×${m[2]}`)
    .join(", "),
);

await browser.close();
console.log(
  failures === 0 ? "\nAll COA print checks passed." : `\n${failures} check(s) FAILED.`,
);
process.exit(failures === 0 ? 0 : 1);
