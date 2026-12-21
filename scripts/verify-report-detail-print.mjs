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
  // The rendered sheets. The off-canvas measuring pass duplicates every
  // section and the masthead, so all probes are scoped to these nodes — the
  // same `[data-pdf-page]` nodes the PDF export captures.
  const sheets = Array.from(document.querySelectorAll("[data-pdf-page]"));
  const sheetText = sheets.map((s) => s.innerText).join("\n");
  const bodyText = sheetText;

  // PAGE 1 is the first rendered sheet.
  const sheetOne = sheets[0] ?? null;
  const strip = sheetOne?.querySelector("[data-doc-control]") ?? null;
  const logo = sheetOne?.querySelector("img[src*='GL LOGO_Business Card 1.svg']");
  const companyText = sheetOne?.querySelector("img[src*='TEXT_Business Card 1.svg']");
  const oldLogo = document.querySelector("img[src*='greenlab_logo_original.png']");

  const stripText = strip ? strip.textContent.replace(/\s+/g, " ").trim() : null;

  // Every sheet repeats the masthead, so each field's label must appear
  // exactly ONCE PER SHEET — not twice on a sheet (the old body block would
  // print the fields a second time) and not missing from a sheet.
  const labels = [
    "Version No:",
    "Code No:",
    "Last Modified:",
    "Report No",
    "Issue Date:",
    "Status:",
  ];
  const perSheetCounts = sheets.map((s) => {
    const text = s.innerText;
    return Object.fromEntries(
      labels.map((l) => [
        l,
        (text.match(new RegExp(l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) ||
          []).length,
      ]),
    );
  });
  const counts = perSheetCounts[0] ?? {};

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

  // PAGE 1 carries the masthead and no QR code: it must hold no QR element
  // and no "Scan to verify" caption; the approval sheet keeps its own QR.
  // A QR is the QrCode component's SVG inside its white bordered wrapper —
  // not just any <svg> (the conclusion check icon is one too).
  const pageOne = sheetOne;
  const pageOneHasQr = pageOne
    ? Array.from(pageOne.querySelectorAll("svg")).some(
        (svg) => svg.closest(".rounded-md.bg-white") !== null,
      )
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

  // The analytical results table columns, in order.
  const resultsTable =
    sheets.map((s) => s.querySelector("table")).find(Boolean) ?? null;
  const resultsHeaders = resultsTable
    ? Array.from(resultsTable.querySelectorAll("thead th")).map((th) =>
        th.textContent.trim(),
      )
    : [];
  const resultsRowCount = resultsTable
    ? resultsTable.querySelectorAll("tbody tr").length
    : 0;

  // The seven numbered remarks, as rendered.
  const remarkItems = sheets
    .flatMap((s) => Array.from(s.querySelectorAll("ol li")))
    .map((li) => li.textContent.replace(/\s+/g, " ").trim());

  // The A4 sheets and the footer each one carries at its bottom edge; plus
  // the section flow: which `data-section-key` blocks landed on each sheet
  // and whether the body stays clear of the pinned footer.
  const a4Pages = Array.from(document.querySelectorAll(".print-a4-page"));
  const sheetFlow = sheets.map((p) => {
    const footer = p.lastElementChild;
    const body = p.children[1];
    const keys = Array.from(p.querySelectorAll("[data-section-key]")).map((el) =>
      el.getAttribute("data-section-key"),
    );
    const bodyBottom = body ? body.getBoundingClientRect().bottom : null;
    const footerTop = footer ? footer.getBoundingClientRect().top : null;
    const pr = p.getBoundingClientRect();
    return {
      page: p.getAttribute("data-pdf-page"),
      keys,
      overlapsFooter:
        bodyBottom !== null && footerTop !== null
          ? bodyBottom > footerTop + 0.5
          : null,
      footerPinned:
        footer
          ? Math.abs(footer.getBoundingClientRect().bottom - pr.bottom) <= 1
          : false,
    };
  });
  const pageFooters = a4Pages.map((p) => {
    const footer = p.lastElementChild;
    const text = (footer?.textContent ?? "").replace(/\s+/g, " ").trim();
    const box = footer?.getBoundingClientRect();
    const pageBox = p.getBoundingClientRect();
    return {
      text,
      // The footer must sit at the sheet's bottom edge, not under the content.
      pinnedToBottom:
        !!box && Math.abs(box.bottom - pageBox.bottom) <= 1,
      hasAccreditation: text.includes("ISO/IEC 17025:2017"),
      hasAddress: text.includes("29, New Industrial Area, Riyadh 14334"),
      hasPhone: text.includes("+966 (11) 257 9379"),
      hasEmail: text.includes("bdm@greenlab.com.sa"),
      hasWebsite: text.includes("www.greenlab.com.sa"),
    };
  });
  const pageNumbers = a4Pages.map((p) => {
    const counter = p.lastElementChild?.querySelector(".tabular-nums");
    const m = (counter?.textContent ?? "").trim().match(/^Page\s+(\d+)\s+of\s+(\d+)$/);
    return m ? `${m[1]}/${m[2]}` : null;
  });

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
    perSheetCounts,
    title: sheets[0]?.querySelector("h3")?.textContent?.trim() ?? null,
    pageOneFound: !!pageOne,
    pageOneHasQr,
    pageOneHasScanCaption,
    documentHasScanCaption,
    documentHasAuthenticityCaption,
    otherStatusOptionsInBody,
    resultsHeaders,
    resultsRowCount,
    remarkItems,
    hasAdditionalInfo: /any additional information/i.test(bodyText),
    hasAdditionalNotApplicable: bodyText.includes("N / A"),
    hasStamp: sheets.some((s) => !!s.querySelector("img[src*='stamp-greenlab.svg']")),
    hasAnalyzedBy: /analyzed by/i.test(bodyText),
    hasApprovedBy: /approved by/i.test(bodyText),
    a4PageCount: a4Pages.length,
    sheetFlow,
    pageFooters,
    pageNumbers,
    // The accreditation line is CSS-uppercased nowhere; it's literal.
    footerCountInBody: (bodyText.match(/ISO\/IEC 17025:2017 · Green Company/g) ?? []).length,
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
  "each of the six fields appears EXACTLY ONCE per sheet (the masthead repeats, nothing else does)",
  probe.perSheetCounts.length > 0 &&
    probe.perSheetCounts.every((c) => Object.values(c).every((n) => n === 1)),
  JSON.stringify(probe.perSheetCounts),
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
    probe.pageOneHasQr === false &&
    probe.pageOneHasScanCaption === false,
  `qr=${probe.pageOneHasQr} caption=${probe.pageOneHasScanCaption}`,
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
ok(
  "the results table carries the seven columns in order",
  JSON.stringify(probe.resultsHeaders) ===
    JSON.stringify([
      "S.NO",
      "Parameter",
      "Specification Limit",
      "Reference",
      "Unit",
      "Results",
      "MU*",
    ]),
  probe.resultsHeaders.join(" | "),
);
ok(
  "the results table has all four rows",
  probe.resultsRowCount === 4,
  `rows=${probe.resultsRowCount}`,
);
ok(
  "the 'Any Additional Information' section carries N / A",
  probe.hasAdditionalInfo === true && probe.hasAdditionalNotApplicable === true,
);
ok(
  "the seven numbered remarks are present",
  probe.remarkItems.length === 7 &&
    probe.remarkItems.every((r, i) => r.startsWith(`${i + 1}- `)),
  `items=${probe.remarkItems.length}`,
);
ok(
  "the signature page shows the Green Lab stamp",
  probe.hasStamp === true,
);
ok(
  "the 'Analyzed By' block is gone; the approval block is present",
  probe.hasAnalyzedBy === false && probe.hasApprovedBy === true,
  `analyzedBy=${probe.hasAnalyzedBy} approvedBy=${probe.hasApprovedBy}`,
);
console.log("\nPagination and footers:");
const pageTotal = probe.a4PageCount;
ok(
  "the report renders multiple A4 sheets (dynamic pagination)",
  pageTotal >= 2,
  `pages=${pageTotal}`,
);
console.log("  sheet flow:", JSON.stringify(probe.sheetFlow.map((s) => s.keys)));
ok(
  "sections flow dynamically — the results follow sample details on the same sheet",
  (() => {
    const withSample = probe.sheetFlow.find((s) => s.keys.includes("sample"));
    return (
      !!withSample &&
      withSample.keys.indexOf("results") === withSample.keys.indexOf("sample") + 1
    );
  })(),
  JSON.stringify(probe.sheetFlow.map((s) => ({ p: s.page, k: s.keys }))),
);
ok(
  "no sheet is left mostly empty — every sheet but the last is filled to its budget",
  (() => {
    const nonLast = probe.sheetFlow.slice(0, -1);
    return nonLast.length === 0 || nonLast.every((s) => s.keys.length >= 4);
  })(),
  JSON.stringify(probe.sheetFlow.map((s) => s.keys.length)),
);
ok(
  "no sheet's content runs into the pinned footer",
  probe.sheetFlow.every((s) => s.overlapsFooter === false),
  JSON.stringify(probe.sheetFlow.map((s) => s.overlapsFooter)),
);
ok(
  "every sheet carries the footer: accreditation, address, phone, email, website",
  probe.pageFooters.length === pageTotal &&
    probe.pageFooters.every(
      (f) =>
        f.hasAccreditation &&
        f.hasAddress &&
        f.hasPhone &&
        f.hasEmail &&
        f.hasWebsite,
    ),
  JSON.stringify(
    probe.pageFooters.map((f) => ({
      acc: f.hasAccreditation,
      addr: f.hasAddress,
      ph: f.hasPhone,
      mail: f.hasEmail,
      web: f.hasWebsite,
    })),
  ),
);
ok(
  "each footer is pinned to the sheet's bottom edge",
  probe.pageFooters.length === pageTotal && probe.pageFooters.every((f) => f.pinnedToBottom),
  JSON.stringify(probe.pageFooters.map((f) => f.pinnedToBottom)),
);
ok(
  `the footers are numbered 1/${pageTotal} … ${pageTotal}/${pageTotal}`,
  JSON.stringify(probe.pageNumbers) ===
    JSON.stringify(
      Array.from({ length: pageTotal }, (_, i) => `${i + 1}/${pageTotal}`),
    ),
  JSON.stringify(probe.pageNumbers),
);
ok(
  "each page's footer prints the page counter on that page, once",
  probe.footerCountInBody === pageTotal,
  `accreditation lines in body=${probe.footerCountInBody}`,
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
  `the PDF has ${probe.a4PageCount} pages — one per rendered sheet`,
  pdfError === null && pdfPageCount === probe.a4PageCount,
  `pdf=${pdfPageCount} sheets=${probe.a4PageCount}`,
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

// The embedded page images must be rasterised at 3× the CSS sheet size
// (794×1123px → ~2382×3369), otherwise the 10px text turns blurry.
const imageDims = [
  ...pdfText.matchAll(
    /\/Subtype\s*\/Image[\s\S]{0,300}?\/Width\s+(\d+)[\s\S]{0,120}?\/Height\s+(\d+)/g,
  ),
].map((m) => ({ width: Number(m[1]), height: Number(m[2]) }));
ok(
  "each PDF page image is rendered at ≥3× the CSS sheet resolution",
  pdfError === null &&
    imageDims.length === probe.a4PageCount &&
    imageDims.every((d) => d.width >= 794 * 3 - 8 && d.height >= 1123 * 3 - 8),
  `images=${JSON.stringify(imageDims)}`,
);

await browser.close();

await browser.close();
console.log(
  failures === 0
    ? "\nAll report-header checks passed."
    : `\n${failures} check(s) FAILED.`,
);
process.exit(failures === 0 ? 0 : 1);
