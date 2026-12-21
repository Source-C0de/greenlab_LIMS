import { useParams } from "wouter";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { mockReports, mockSamples } from "@/infrastructure/mock/data";
import { useClients } from "@/presentation/hooks/useClients";
import { Button } from "@/shared/ui/button";
import { QrCode } from "@/presentation/components/shared/QrCode";
import { Printer, Download, CheckCircle2, Loader2 } from "lucide-react";
import { APP_VERSION, DOC_CODE_NO, DOC_LAST_MODIFIED } from "@/shared/lib/app-meta";
import { PrintMasthead } from "@/presentation/components/features/shared/PrintMasthead";
import { toast } from "sonner";
import { buildAndDownloadPdf, type PdfSection } from "@/shared/lib/pdf-report";

/**
 * A ruled key:value row, styled after the quotation's `InfoRow`: a hairline
 * rule UNDER each row (not around the block, and no fill). The last row drops
 * its rule so the section does not end on a line that belongs to nothing.
 */
function FieldRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-black/[0.07] py-[5px] last:border-b-0">
      <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide text-black/55">
        {label}
      </span>
      <span
        className={`min-w-0 text-end text-[12px] leading-snug text-black ${
          mono
            ? "font-mono whitespace-nowrap overflow-hidden text-ellipsis"
            : "font-normal break-words"
        }`}
      >
        {value}
      </span>
    </div>
  );
}

/** The analytical results rows. */
interface ResultRow {
  parameter: string;
  specificationLimit: string;
  reference: string;
  unit: string;
  result: string;
  mu: string;
}

const RESULT_ROWS: ResultRow[] = [
  { parameter: "pH Level", specificationLimit: "6.5 - 8.5", reference: "ISO 10523", unit: "-", result: "7.2", mu: "—" },
  { parameter: "Total Dissolved Solids", specificationLimit: "< 500", reference: "APHA 2540 C", unit: "mg/L", result: "145", mu: "—" },
  { parameter: "Total Coliforms", specificationLimit: "Absent", reference: "ISO 9308-1", unit: "CFU/100ml", result: "Not Detected", mu: "—" },
  { parameter: "Heavy Metals (Pb)", specificationLimit: "< 0.01", reference: "EPA 200.8", unit: "mg/L", result: "0.005", mu: "—" },
];

const RESULT_TH =
  "py-1.5 px-1 text-[10px] font-semibold uppercase tracking-wide text-black/70";

/* ---------------------------------------------------------------------
 * Dynamic pagination — the same approach as the quotation preview.
 *
 * The body is a list of measurable sections. After layout, each section's
 * height is read off an off-canvas probe and assigned to a page by a greedy
 * paginator: a section joins the current page when it fits, otherwise it
 * starts a fresh page WHOLE (never cut in half). The masthead and footer
 * repeat on every sheet, so every page's budget is reduced by the masthead.
 *
 * The pages rendered on screen, the browser print and the PDF export are
 * the SAME nodes (`[data-pdf-page]`), so all three agree by construction.
 * ------------------------------------------------------------------- */

/** A4 portrait in CSS px at 96dpi (297mm). */
const A4_HEIGHT_PX = 1122;

/** A4 width in CSS px at 96dpi (210mm); caps the probe's layout width. */
const A4_WIDTH_PX = 794;

/** Slack kept between a page's content and the sheet edge (see quotation). */
const PAGE_SAFETY_PX = 12;

/** The gap between two sections (`gap-4` = 1rem = 16px). */
const SECTION_GAP_PX = 16;

const SECTION_KEYS = [
  "title",
  "customer",
  "sample",
  "results",
  "additional",
  "conclusion",
  "remarks",
  "approval",
  "disclaimer",
] as const;

type SectionKey = (typeof SECTION_KEYS)[number];

interface PageAssignment {
  sections: SectionKey[];
}

/**
 * Greedy page assignment: a section joins the current page when it fits,
 * otherwise it starts a fresh page. There are no hard-coded page breaks —
 * the results flow directly after sample details, the signature block
 * directly after the remarks, and so on, until the sheet is full. A section
 * taller than a page gets a page of its own.
 */
function assignPages(
  heights: Record<SectionKey, number>,
  contentPx: number,
  headerPx: number,
): PageAssignment[] {
  const pages: PageAssignment[] = [];
  let current: PageAssignment = { sections: [] };
  let used = 0;

  // EVERY page carries the masthead, so every page has the same reduced
  // budget for the body.
  const budget = contentPx - headerPx;

  const startFreshPage = () => {
    pages.push(current);
    current = { sections: [] };
    used = 0;
  };

  for (const key of SECTION_KEYS) {
    const h = heights[key] ?? 0;

    if (current.sections.length === 0) {
      current.sections.push(key);
      used = h;
      continue;
    }

    if (used + SECTION_GAP_PX + h <= budget) {
      current.sections.push(key);
      used += SECTION_GAP_PX + h;
    } else {
      startFreshPage();
      current.sections.push(key);
      used = h;
    }
  }

  pages.push(current);
  return pages;
}

function sameAssignment(a: PageAssignment[], b: PageAssignment[]): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (page, i) =>
      page.sections.length === b[i].sections.length &&
      page.sections.every((key, j) => key === b[i].sections[j]),
  );
}

/**
 * The page footer — the same two-row block the quotation prints on every
 * sheet: the accreditation line with the page counter above a hairline, the
 * contact details below it.
 *
 * It is rendered as the LAST child of each `.print-a4-page` wrapper, so the
 * stylesheet pins it to the sheet's bottom edge (`position: absolute;
 * bottom: 0`). The page wrapper's own padding does not inset an absolutely
 * positioned child, so the footer carries its own `px-5` to line its text up
 * with the page content.
 */
function ReportFooter({
  pageNumber,
  total,
}: {
  pageNumber: number;
  total: number;
}) {
  return (
    <div className="w-full border-t border-black/25 px-5 py-2.5 text-black">
      {/* Row 1: Certification and page number */}
      <div className="flex items-center justify-between gap-6 text-[9px] font-medium leading-tight">
        <span dir="ltr" className="truncate text-left tracking-wide text-black/55">
          ISO/IEC 17025:2017 · Green Company for Technical Consulting and Laboratories
        </span>

        <span className="shrink-0 font-semibold tabular-nums">
          Page {pageNumber} of {total}
        </span>
      </div>

      {/* Row 2: Contact information, separated by a hairline */}
      <div className="mt-1.5 flex items-center justify-between gap-6 border-t border-black/[0.08] pt-1.5 text-[9px] font-medium leading-tight">
        <span dir="ltr" className="whitespace-nowrap text-black/55">
          29, New Industrial Area, Riyadh 14334
        </span>

        <span dir="ltr" className="whitespace-nowrap text-black/55">
          +966 (11) 257 9379
        </span>

        <span dir="ltr" className="whitespace-nowrap text-black/55">
          bdm@greenlab.com.sa
        </span>

        <span dir="ltr" className="whitespace-nowrap text-black/55">
          www.greenlab.com.sa
        </span>
      </div>
    </div>
  );
}

const REMARKS = [
  "Result of sample as per the sample received by the customer, Green Lab is not responsible for Source of samples and sampling procedures.",
  "Results in this report are related only to the item tested.",
  "Green lab keeps all information obtained or created during the performance of the laboratory activities Confidentially unless it is required by law.",
  "Report shall not be reissued without written approval of the Lab manager.",
  "MU*: Measurement Uncertainty, Green Lab is responsible for Reporting Measurement Uncertainty Upon Customer Request.",
  "Statement of Conformity: Green Lab is responsible for Reporting Statement of Conformity Upon Customer Request.",
  '**: "The tests referenced by this mark have been conducted outside Green Lab, and the laboratory is responsible for conducting these tests at ISO 17025:2017 accredited Service Provider .',
];

export default function ReportDetail() {
  const params = useParams();
  const [isDownloading, setIsDownloading] = useState(false);

  const reportId = params.id;
  const report = mockReports.find(r => r.id === reportId) || mockReports[0];
  const sample = mockSamples.find(s => s.id === report.sampleId) || mockSamples[0];
  const { clients } = useClients();

  // Resolve the source client by matching the denormalized clientName on the
  // report against the client's name. Used to populate the Customer Details
  // block (contact person, phone, email, address).
  const client = clients.find(c => c.nameEn === report.clientName);

  // The report's status, as it prints on the sheet. A `Final` report is a
  // first issue; a `Draft` is a re-issue.
  const reportStatus =
    report.status === "Draft" ? "Re-issued Report" : "New Report";

  // Build the GL/AR/D/YYYY/NNNN report number from the source id and issue date.
  // For mock reports whose id is already RPT-YYYY-NNN we re-format to the new
  // template. If issueDate is missing we fall back to today's date.
  const issueDate = report.issueDate || new Date().toISOString().slice(0, 10);
  const formattedReportNo = `GL/AR/D/${issueDate.slice(0, 4)}/${report.id.replace(/[^0-9]/g, "").slice(-4).padStart(4, "0")}`;

  /* ---- Pagination state ---------------------------------------------- */
  const wrapperRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<PageAssignment[]>([
    { sections: [...SECTION_KEYS] },
  ]);
  const [measureWidth, setMeasureWidth] = useState<string>(`${A4_WIDTH_PX}px`);
  const [fontsReady, setFontsReady] = useState(false);

  // Wait for the web fonts before measuring — the fallback face is narrower
  // and would measure every section shorter than it really prints.
  useEffect(() => {
    let cancelled = false;

    const faces = [
      "400 12px Inter",
      "500 12px Inter",
      "600 12px Inter",
      "700 12px Inter",
    ];

    const load = async () => {
      const fonts = document.fonts as FontFaceSet | undefined;
      if (!fonts?.load) {
        if (!cancelled) setFontsReady(true);
        return;
      }
      try {
        await Promise.all(
          faces.map((face) =>
            fonts.load(face).catch(() => [] as FontFace[]),
          ),
        );
        await fonts.ready;
      } catch {
        // A face that cannot be fetched is not a reason to block forever:
        // the measurement runs against whatever the browser paints.
      }
      if (!cancelled) setFontsReady(true);
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  // Re-measure when the window changes size: the page width (capped at A4)
  // changes where lines wrap, and therefore where sections break.
  useEffect(() => {
    const onResize = () => {
      const wrapper = wrapperRef.current;
      if (!wrapper) return;
      const width = Math.min(wrapper.getBoundingClientRect().width, A4_WIDTH_PX);
      if (width > 0) {
        const next = `${Math.round(width)}px`;
        setMeasureWidth((prev) => (prev === next ? prev : next));
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Measure the off-canvas probe and recompute the page assignment.
  useLayoutEffect(() => {
    const host = measureRef.current;
    const wrapper = wrapperRef.current;
    if (!host || !wrapper) return;
    if (!fontsReady) return;

    // The probe must be laid out at the width the real pages render at.
    const width = Math.min(wrapper.getBoundingClientRect().width, A4_WIDTH_PX);
    if (width > 0) {
      const next = `${Math.round(width)}px`;
      setMeasureWidth((prev) => (prev === next ? prev : next));
    }

    const headerEl = host.querySelector<HTMLElement>("[data-measure-header]");
    const footerEl = host.querySelector<HTMLElement>("[data-measure-footer]");
    const bodyEl = host.querySelector<HTMLElement>("[data-measure-body]");
    if (!headerEl || !footerEl || !bodyEl) return;

    const heights = {} as Record<SectionKey, number>;
    for (const key of SECTION_KEYS) {
      const el = host.querySelector<HTMLElement>(`[data-section-key="${key}"]`);
      heights[key] = el ? el.offsetHeight : 0;
    }

    const bodyStyle = getComputedStyle(bodyEl);
    const bodyPad =
      parseFloat(bodyStyle.paddingTop) + parseFloat(bodyStyle.paddingBottom);

    // A4 height − body padding − the real footer height − safety margin.
    const contentPx = Math.max(
      200,
      A4_HEIGHT_PX - bodyPad - footerEl.offsetHeight - PAGE_SAFETY_PX,
    );

    const next = assignPages(heights, contentPx, headerEl.offsetHeight);
    setPages((prev) => (sameAssignment(prev, next) ? prev : next));
  }, [fontsReady, measureWidth, report, sample, client]);

  const renderSection = (key: SectionKey): ReactNode => {
    switch (key) {
      case "title":
        return (
          <div className="text-center">
            <h3 className="text-2xl font-bold text-black tracking-tight">
              Analysis Report
            </h3>
          </div>
        );

      case "customer":
        return (
          <section>
            <h4 className="mb-1.5 border-b border-black/20 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-black/50">
              Customer Details
            </h4>
            <div className="grid grid-cols-2 gap-x-8">
              <div>
                <FieldRow label="Customer" value={report.clientName} />
                <FieldRow label="Customer Address" value={client?.address ?? "—"} />
              </div>
              <div>
                <FieldRow label="Contact Person" value={client?.contactPerson ?? "—"} />
                <FieldRow label="Phone" value={client?.contactPhone ?? "—"} mono />
              </div>
            </div>
          </section>
        );

      case "sample":
        return (
          <section>
            <h4 className="mb-1.5 border-b border-black/20 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-black/50">
              Sample Details
            </h4>
            <div className="grid grid-cols-[1fr_1fr_80px] gap-x-6 items-start">
              <div>
                <FieldRow label="Sample Name" value={sample.sampleName ?? "—"} />
                <FieldRow label="Sample ID" value={sample.id} mono />
                <FieldRow label="Batch Number" value={sample.batchNumber ?? "—"} />
                <FieldRow label="Exp. Date" value={sample.expiryDate ?? "NA"} />
                <FieldRow label="Mfg. Date" value={sample.mfgDate ?? "NA"} />
              </div>
              <div>
                <FieldRow label="Sample Description" value={sample.description} />
                <FieldRow label="Receiving Date" value={sample.receivedDate} />
                <FieldRow label="Test Start Date" value={sample.testStartDate ?? "NA"} />
                <FieldRow label="Test Completion Date" value={sample.testCompletionDate ?? "NA"} />
                <FieldRow label="Environmental Conditions" value={sample.environmentalConditions ?? "NA"} />
              </div>
              <div className="row-span-2 flex flex-col items-center gap-1">
                <img
                  src="/images/sample-placeholder.svg"
                  alt="Sample"
                  className="h-20 w-20 object-contain border border-black/15 bg-white"
                />
                <p className="text-[10px] text-black/55">Photo</p>
              </div>
            </div>
          </section>
        );

      case "results":
        return (
          <section>
            <h4 className="mb-2 border-b border-black/20 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-black/50">
              Analytical Results
            </h4>
            <table className="w-full text-[11px] table-fixed border-collapse">
              <colgroup>
                <col style={{ width: "6%" }} />
                <col style={{ width: "25%" }} />
                <col style={{ width: "18%" }} />
                <col style={{ width: "16%" }} />
                <col style={{ width: "11%" }} />
                <col style={{ width: "14%" }} />
                <col style={{ width: "10%" }} />
              </colgroup>
              <thead>
                <tr className="border-t border-b border-black/70 bg-black/[0.04]">
                  <th className={`${RESULT_TH} text-center`}>S.NO</th>
                  <th className={`${RESULT_TH} text-start`}>Parameter</th>
                  <th className={`${RESULT_TH} text-start`}>Specification Limit</th>
                  <th className={`${RESULT_TH} text-start`}>Reference</th>
                  <th className={`${RESULT_TH} text-start`}>Unit</th>
                  <th className={`${RESULT_TH} text-end`}>Results</th>
                  <th className={`${RESULT_TH} text-center`}>MU*</th>
                </tr>
              </thead>
              <tbody>
                {RESULT_ROWS.map((row, i) => (
                  <tr key={row.parameter} className="border-b border-black/[0.08]">
                    <td className="py-1 px-1 text-center font-mono text-[10px] align-top text-black/55">{i + 1}</td>
                    <td className="py-1 px-1 font-medium align-top break-words text-[10px]">{row.parameter}</td>
                    <td className="py-1 px-1 font-mono text-[10px] align-top break-words">{row.specificationLimit}</td>
                    <td className="py-1 px-1 font-mono text-[10px] align-top break-words text-black/55">{row.reference}</td>
                    <td className="py-1 px-1 font-mono text-[10px] align-top text-black/55">{row.unit}</td>
                    <td className="py-1 px-1 font-mono text-end align-top">{row.result}</td>
                    <td className="py-1 px-1 font-mono text-[10px] align-top text-center text-black/55">{row.mu}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );

      case "additional":
        return (
          <section>
            <h4 className="mb-1.5 border-b border-black/20 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-black/50">
              Any Additional Information
            </h4>
            <p className="text-[11px] leading-snug text-black/80">N / A</p>
          </section>
        );

      case "conclusion":
        return (
          <div className="flex items-start gap-2 border-t border-black/15 pt-2">
            <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-black/60" />
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-black/55">Conclusion</p>
              <p className="text-[11px] leading-snug text-black/80 mt-1">The tested parameters comply with the specified limits. The sample is considered satisfactory based on the above analytical results.</p>
            </div>
          </div>
        );

      case "remarks":
        return (
          <div className="border-t border-black/15 pt-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-black/55">Remark :</p>
            <ol className="mt-1 list-none space-y-0.5 text-[10px] leading-snug text-black/75">
              {REMARKS.map((remark, i) => (
                <li key={i} className="break-words">
                  {i + 1}- {remark}
                </li>
              ))}
            </ol>
          </div>
        );

      case "approval":
        return (
          <div
            dir="ltr"
            className="grid grid-cols-3 items-end gap-8 pt-4 border-t border-black/15"
          >
            {/* Left: the Green Lab stamp */}
            <div className="flex items-end">
              <img
                src="/branding/stamp-greenlab.svg"
                alt="Green Lab Stamp"
                className="h-28 w-28 object-contain"
              />
            </div>

            {/* Middle: approval signature, name, position, date */}
            <div className="flex flex-col items-center">
              <div className="h-16 flex items-end mb-2">
                {report.signed && (
                  report.reviewerSignatureUrl ? (
                    <img src={report.reviewerSignatureUrl} alt="Signature" className="h-16 object-contain" />
                  ) : (
                    <span className="font-serif italic text-2xl text-black">{report.reviewerName}</span>
                  )
                )}
              </div>
              <div className="w-full border-t border-black/50 pt-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-black/55">Approved By</p>
                <p className="text-xs font-bold text-black">{report.reviewerName || 'Pending'}</p>
                <p className="text-xs text-black/55">Laboratory Director</p>
                <p className="text-xs text-black/55">Date: {issueDate}</p>
              </div>
            </div>

            <div className="flex flex-col items-end justify-end">
              <QrCode value={`https://verify.greenlablims.sa/${report.id}`} size={100} level="H" />
              <p className="text-[10px] text-black/55 mt-2 text-center w-[100px]">Scan to verify authenticity</p>
            </div>
          </div>
        );

      case "disclaimer":
        return (
          <div className="text-center text-[10px] text-black/45 pt-3 border-t border-black/10">
            <p>This report shall not be reproduced except in full without written approval of the laboratory.</p>
            <p>The results apply only to the sample tested as received.</p>
          </div>
        );
    }
  };

  const handleDownloadPDF = async () => {
    const nodes = Array.from(
      wrapperRef.current?.querySelectorAll<HTMLDivElement>("[data-pdf-page]") ?? [],
    );
    if (nodes.length === 0) return;

    setIsDownloading(true);
    const downloadToast = toast.loading("Generating PDF report...");

    try {
      const sections: PdfSection[] = nodes.map((node, i) => ({
        label: `Report page ${i + 1}`,
        ref: { current: node },
      }));

      const pages = await buildAndDownloadPdf({
        sections,
        meta: {
          reportId: report.id,
          title: `Certificate of Analysis — ${report.id}`,
          author: "Green Lab KSA",
          subject: `COA for sample ${sample.id} (${sample.sampleName ?? sample.description})`,
        },
        // The report is text-heavy with hairline rules and 10px mono numerals —
        // scale 3 (same as the quotation PDF) keeps every character crisp.
        scale: 3,
      });

      toast.dismiss(downloadToast);
      toast.success(
        `PDF report downloaded (${pages} page${pages === 1 ? "" : "s"})`,
      );
    } catch (error) {
      console.error("PDF generation error:", error);
      toast.dismiss(downloadToast);
      toast.error(
        error instanceof Error ? error.message : "Failed to generate PDF",
      );
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex justify-between items-center mb-6 no-print">
        <h1 className="text-2xl font-bold">Report Viewer</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="mr-2 h-4 w-4" /> Print
          </Button>
          <Button onClick={handleDownloadPDF} disabled={isDownloading}>
            {isDownloading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <Download className="mr-2 h-4 w-4" /> Download PDF
              </>
            )}
          </Button>
        </div>
      </div>

      <div
        ref={wrapperRef}
        style={{ backgroundColor: "#ffffff", color: "#000000" }}
        className="relative w-full overflow-hidden"
      >
        {/*
          The measuring pass: the body sections rendered once, off the page
          flow, so the browser lays them out and the paginator can read their
          heights. `inert` + off-canvas keeps it out of the tab order, the
          accessibility tree, the print and the PDF (which captures only
          `[data-pdf-page]` nodes).
        */}
        <div
          ref={measureRef}
          aria-hidden="true"
          className="print-measure pointer-events-none absolute -left-[9999px] top-0 opacity-0"
          style={{ width: measureWidth }}
        >
          <div data-measure-header>
            <PrintMasthead
              version={APP_VERSION}
              codeNo={DOC_CODE_NO}
              lastModified={DOC_LAST_MODIFIED}
              referenceLabel="Report No"
              reference={formattedReportNo}
              issueDate={issueDate}
              status={reportStatus}
            />
          </div>

          <div
            data-measure-body
            className="px-5 pt-5 pb-20 flex flex-col gap-4"
          >
            {SECTION_KEYS.map((key) => (
              <div key={key} data-section-key={key}>
                {renderSection(key)}
              </div>
            ))}
          </div>

          <div data-measure-footer>
            <ReportFooter pageNumber={1} total={1} />
          </div>
        </div>

        {/* The real pages, rendered from the computed assignment. */}
        {pages.map((page, i) => (
          <div
            key={i}
            data-pdf-page={i + 1}
            style={{ backgroundColor: "#ffffff", color: "#000000" }}
            className={`print-a4-page ${i > 0 ? "print-break-before-page" : ""}`}
          >
            <PrintMasthead
              version={APP_VERSION}
              codeNo={DOC_CODE_NO}
              lastModified={DOC_LAST_MODIFIED}
              referenceLabel="Report No"
              reference={formattedReportNo}
              issueDate={issueDate}
              status={reportStatus}
            />

            <div className="px-5 pt-5 pb-20 flex flex-col gap-4">
              {page.sections.map((key) => (
                <div key={key} data-section-key={key}>
                  {renderSection(key)}
                </div>
              ))}
            </div>

            <ReportFooter pageNumber={i + 1} total={pages.length} />
          </div>
        ))}
      </div>
    </div>
  );
}
