/**
 * Runtime verification of the analysis-report header at /reports/:id.
 *
 * Drives the real app in Chromium and inspects the rendered DOM:
 *   - the header carries the business-card lockup — the logo on the LEFT and
 *     the company text on the RIGHT;
 *   - the document-control strip carries all FIVE fields, in the documented
 *     order, as ONE continuous run;
 *   - the strip shows the report's own number and its ISO issue date;
 *   - each of the five fields appears EXACTLY ONCE in the whole document —
 *     the old body block would print them a second time;
 *   - the strip does not wrap onto a second line;
 *   - the PDF export still produces a 3-page A4 document (the page has three
 *     `PdfSection` refs) and does not die on an unsupported colour function.
 */
import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:3102";
const REPORT_ID = process.env.REPORT_ID ?? "RPT-2024-089";

let failures = 0;
const ok = (name, cond, detail = "") => {
  if (cond) {
    console.log(`  PASS  ${name}`);
  } else {
    failures++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });

const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));

console.log(`Opening the analysis report ${REPORT_ID}…`);
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);

// The mock adapter accepts any credentials. A full page load drops the
// in-memory session, so the route is entered by a client-side navigation.
await page.getByPlaceholder("admin").fill("admin");
await page.locator('input[type="password"]').fill("admin");
await page
  .getByRole("button", { name: /Sign In|تسجيل الدخول/i })
  .first()
  .click();
await page.waitForTimeout(1200);

await page.evaluate((rid) => {
  window.history.pushState({}, "", `/reports/${rid}`);
  window.dispatchEvent(new PopStateEvent("popstate"));
}, REPORT_ID);
await page.waitForTimeout(1500);

const probe = await page.evaluate(() => {
  const strip = document.querySelector("[data-doc-control]");
  const logo = document.querySelector(
    "img[src*='GL LOGO_Business Card 1.svg']",
  );
  const companyText = document.querySelector(
    "img[src*='TEXT_Business Card 1.svg']",
  );
  const oldLogo = document.querySelector("img[src*='greenlab_logo_original.png']");
  const bodyText = document.body.innerText;

  const stripText = strip ? strip.textContent.replace(/\s+/g, " ").trim() : null;

  // Each field's label must appear exactly once in the whole document.
  const labels = [
    "Version No:",
    "Code No:",
    "Last Modified:",
    "Report No",
    "Issue Date:",
    "Status:",
  ];
  const counts = Object.fromEntries(
    labels.map((l) => [
      l,
      (bodyText.match(new RegExp(l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) ||
        []).length,
    ]),
  );

  // A strip that wraps shows more than one client rect for its children.
  const stripLines = strip
    ? new Set(
        Array.from(strip.children).map(
          (c) => Math.round(c.getBoundingClientRect().top),
        ),
      ).size
    : null;

  const logoBox = logo ? logo.getBoundingClientRect() : null;
  const textBox = companyText ? companyText.getBoundingClientRect() : null;

  // PAGE 1 is the section that carries the masthead. The QR code was
  // removed from it, so it must hold no QR element and no "Scan to
  // verify" caption; page 3 keeps its own verification QR.
  const pageOne = strip?.closest("div[class*='p-8']") ?? null;
  const pageOneSvgCount = pageOne
    ? pageOne.querySelectorAll("svg").length
    : null;
  const pageOneHasScanCaption = pageOne
    ? (pageOne.textContent ?? "").includes("Scan to verify")
    : null;
  const documentHasScanCaption = bodyText.includes("Scan to verify");
  const documentHasAuthenticityCaption = bodyText.includes(
    "Scan to verify authenticity",
  );
  // The radio group's OTHER options must be gone from the body. If the
  // group is still rendered, both alternatives are in the text.
  const otherStatusOptionsInBody = (
    bodyText.match(/Re-issued Report|Supplement Report/g) ?? []
  ).length;

  return {
    stripText,
    hasStrip: !!strip,
    stripDir: strip ? strip.getAttribute("dir") : null,
    stripLines,
    stripOverflows:
      strip && strip.scrollWidth > strip.clientWidth + 1
        ? strip.scrollWidth - strip.clientWidth
        : 0,
    hasLogo: !!logo,
    hasCompanyText: !!companyText,
    hasOldLogo: !!oldLogo,
    // The logo must be LEFT of the company text.
    logoLeftOfText:
      logoBox && textBox ? logoBox.right <= textBox.left + 1 : null,
    // Both images sized by HEIGHT — html2canvas ignores object-fit.
    logoHeight: logoBox ? Math.round(logoBox.height) : null,
    textHeight: textBox ? Math.round(textBox.height) : null,
    counts,
    title: document.querySelector("h3")?.textContent?.trim() ?? null,
    pageOneFound: !!pageOne,
    pageOneSvgCount,
    pageOneHasScanCaption,
    documentHasScanCaption,
    documentHasAuthenticityCaption,
    otherStatusOptionsInBody,
  };
});

console.log(`\nStrip text: ${probe.stripText}`);
console.log(
  `  logo=${probe.hasLogo} (left of text: ${probe.logoLeftOfText})  companyText=${probe.hasCompanyText}  oldLogo=${probe.hasOldLogo}  stripLines=${probe.stripLines}  overflow=${probe.stripOverflows}px`,
);

console.log("\nChecks:");
ok("the document-control strip rendered", probe.hasStrip);
ok(
  "the strip is LTR-pinned",
  probe.stripDir === "ltr",
  `dir=${probe.stripDir}`,
);
ok("the business-card LOGO is present", probe.hasLogo);
ok("the business-card COMPANY TEXT is present", probe.hasCompanyText);
ok(
  "the logo is on the LEFT of the company text",
  probe.logoLeftOfText === true,
);
ok(
  "the OLD logo (greenlab_logo_original.png) is gone from the header",
  probe.hasOldLogo === false,
);
ok(
  "the strip reads as ONE run in the documented order",
  (() => {
    if (!probe.stripText) return false;
    const order = [
      "Version No:",
      "Code No:",
      "Last Modified:",
      "Report No:",
      "Issue Date:",
      "Status:",
    ];
    const positions = order.map((l) => probe.stripText.indexOf(l));
    return (
      positions.every((p) => p >= 0) &&
      positions.every((p, i) => i === 0 || p > positions[i - 1])
    );
  })(),
  probe.stripText ?? "—",
);
ok(
  "the strip carries the report's own number",
  !!probe.stripText && /GL\/AR\/D\/\d{4}\/\d{4}/.test(probe.stripText),
  probe.stripText?.match(/GL\/AR\/D\/\d{4}\/\d{4}/)?.[0] ?? "—",
);
ok(
  "the strip's issue date is ISO (YYYY-MM-DD)",
  !!probe.stripText && /Issue Date:\s*\d{4}-\d{2}-\d{2}/.test(probe.stripText),
  probe.stripText?.match(/Issue Date:\s*\S+/)?.[0] ?? "—",
);
ok(
  "the strip does not wrap onto a second line",
  probe.stripLines === 1 && probe.stripOverflows === 0,
  `lines=${probe.stripLines} overflow=${probe.stripOverflows}px`,
);
ok(
  "each of the six fields appears EXACTLY ONCE in the document",
  Object.values(probe.counts).every((n) => n === 1),
  JSON.stringify(probe.counts),
);
ok(
  "the strip carries the CURRENT status value (not a choice)",
  !!probe.stripText && /Status:\s*New Report/.test(probe.stripText),
  probe.stripText?.match(/Status:\s*\S+(\s+\S+)?/)?.[0] ?? "—",
);
ok(
  "the 'Status of Report' RADIO group is gone from the body",
  probe.counts["Status:"] === 1 && probe.otherStatusOptionsInBody === 0,
  `other options found: ${probe.otherStatusOptionsInBody}`,
);
ok(
  "PAGE 1 carries NO QR code",
  probe.pageOneFound === true &&
    probe.pageOneSvgCount === 0 &&
    probe.pageOneHasScanCaption === false,
  `svg=${probe.pageOneSvgCount} caption=${probe.pageOneHasScanCaption}`,
);
ok(
  "the verification QR on the SIGNATURE page is still there",
  probe.documentHasAuthenticityCaption === true &&
    probe.documentHasScanCaption === true,
);
ok(
  "the 'Analysis Report' title is still present",
  probe.title === "Analysis Report",
  probe.title ?? "—",
);

/* ------------------------------------------------------------------ *
 * THE PDF EXPORT.
 *
 * The page has three `PdfSection` refs, so the PDF must have three pages.
 * The capture must also survive html2canvas's colour parser — the oklch
 * polyfill has to have rewritten every computed colour into rgb().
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
  "the PDF has 3 pages (one per PdfSection ref)",
  pdfError === null && pdfPageCount === 3,
  `pdf=${pdfPageCount}`,
);
ok(
  "every PDF page is A4 portrait (595×842pt)",
  pdfError === null &&
    [
      ...pdfText.matchAll(
        /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g,
      ),
    ].every(
      (m) =>
        Math.abs(Number(m[1]) - 595) <= 2 &&
        Math.abs(Number(m[2]) - 842) <= 2,
    ),
  [
    ...pdfText.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g),
  ]
    .map((m) => `${m[1]}×${m[2]}`)
    .join(", "),
);
ok("no runtime errors", errors.length === 0, errors.slice(0, 3).join(" | "));

await browser.close();
console.log(
  failures === 0
    ? "\nAll report-header checks passed."
    : `\n${failures} check(s) FAILED.`,
);
process.exit(failures === 0 ? 0 : 1);
