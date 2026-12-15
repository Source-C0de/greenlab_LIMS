/**
 * The masthead of a printed lab document — the business-card lockup plus the
 * document-control strip beneath it.
 *
 * One masthead for every printed lab document, so the house style cannot
 * drift between the quotation, the Certificate of Analysis, and the analysis
 * report.
 *
 * Two rules are load-bearing and easy to break:
 *
 * 1. THE IMAGES ARE SIZED BY HEIGHT (`h-16 w-auto`), never by width. html2canvas
 *    does not honour `object-fit`, so an image sized by width (`w-full` +
 *    `max-h-16` + `object-contain`) rasterises at its full width — taller than
 *    its box — and the page wrapper's `overflow: hidden` crops the top of the
 *    company text off the sheet.
 *
 * 2. `dir="ltr"` is PINNED on the doc-control strip. The lockup row above it
 *    mirrors with the app language, but the strip is a machine-readable
 *    identifier: its field order (version, code, date, then the record's own
 *    number and date) must not flip between English and Arabic.
 *
 * The strip's fields read as ONE continuous run from the left edge —
 * `Version No · Code No · Last Modified · {reference} · Issue Date · Status` —
 * rather than as two groups pushed to opposite ends of the sheet. A controlled
 * document is identified by the whole run; splitting it across the width
 * breaks the line the eye reads.
 */

export interface PrintMastheadProps {
  /** The template version that produced this document. */
  version: string;
  /** The controlled-document code, e.g. `GL/F-780-001`. */
  codeNo: string;
  /** The day the TEMPLATE was last revised (not the day the record was). */
  lastModified: string;

  /**
   * The label for the record's own number — "Report No" on an analysis
   * report, "Quotation No" on a quotation.
   */
  referenceLabel: string;
  /** The record's own number, as it appears on the sheet. */
  reference: string;
  /**
   * The record's issue date, as an ISO `YYYY-MM-DD` string.
   *
   * It prints RAW, not locale-formatted: the strip is a machine-readable
   * identifier, and the other four fields (`02`, `GL/F-780-001`, `02/01/2026`)
   * are all in raw numeric form.
   */
  issueDate: string;
  /** The record's current status, printed as a read-only value. */
  status: string;
}

export function PrintMasthead({
  version,
  codeNo,
  lastModified,
  referenceLabel,
  reference,
  issueDate,
  status,
}: PrintMastheadProps) {
  // The strip's fields, in the order they read on the sheet. Rendered as one
  // run: a controlled document is identified by the whole line, so the
  // separator goes BETWEEN two fields, never after the last one.
  //
  // `tabular` marks the fields whose value is a number — those get
  // `tabular-nums` so their digits line up column-wise in the PDF raster.
  const fields = [
    { label: "Version No", value: version, tabular: false },
    { label: "Code No", value: codeNo, tabular: false },
    { label: "Last Modified", value: lastModified, tabular: false },
    { label: referenceLabel, value: reference, tabular: true },
    { label: "Issue Date", value: issueDate, tabular: true },
    { label: "Status", value: status, tabular: false },
  ];

  return (
    <div>
      <div className="flex items-center gap-6 px-5 pt-4 pb-3">
        <img
          src="/images/GL LOGO_Business Card 1.svg"
          alt="GreenLab"
          crossOrigin="anonymous"
          className="h-16 w-auto shrink-0"
        />

        <div className="flex min-w-0 flex-1 justify-end">
          <img
            src="/images/TEXT_Business Card 1.svg"
            alt="GreenLab — Food, Drug, Beauty laboratory services"
            crossOrigin="anonymous"
            className="h-16 w-auto max-w-full shrink"
          />
        </div>
      </div>

      <div
        dir="ltr"
        data-doc-control
        className="flex items-center gap-2 overflow-hidden border-y border-black/20 px-5 py-1.5 text-[9px] font-medium leading-tight text-black/55"
      >
        {fields.map((field, i) => (
          <span key={field.label} className="flex items-center gap-2">
            {i > 0 && (
              <span aria-hidden="true" className="text-black/30">
                ·
              </span>
            )}

            <span className="whitespace-nowrap">
              {field.label}:{" "}
              <span
                className={
                  field.tabular
                    ? "font-semibold tabular-nums text-black"
                    : "font-semibold text-black"
                }
              >
                {field.value}
              </span>
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}
