import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import { stripOklchFromSubtree } from "./oklch-polyfill";

/**
 * Build a multi-page A4 PDF from a list of HTML section refs.
 *
 * Each section becomes exactly one A4 portrait page. Sections are captured
 * separately with html2canvas (so we never hit canvas-size limits) and
 * stitched together with jsPDF, which also gets the report metadata so the
 * file shows up properly in any PDF viewer.
 *
 * Page size is locked to A4 portrait (210×297 mm) per the Saudi / Greenlab
 * standard lab report format. If a section is taller than one page, we
 * downscale it to fit; we do NOT split a single section across multiple pages
 * (callers should pre-chunk long content into separate sections instead).
 */

export interface PdfSection {
  /** Display label for debugging — e.g. "Header + Customer Details". */
  label: string;
  /** React ref pointing at the DOM node to capture. */
  ref: React.RefObject<HTMLDivElement>;
}

interface PdfMeta {
  /** Used as the jsPDF document title and embedded in filename. */
  reportId: string;
  /** Optional override; defaults to "Certificate of Analysis — {reportId}". */
  title?: string;
  /** jsPDF document author field. */
  author?: string;
  /** jsPDF document subject field. */
  subject?: string;
}

interface BuildPdfOptions {
  sections: PdfSection[];
  meta: PdfMeta;
  /**
   * html2canvas scale. Default 2 (≈150 DPI). Lower this if you hit OOM on
   * very dense reports; raise it for crisper output on small reports.
   */
  scale?: number;
  /**
   * jsPDF filename. Defaults to `Certificate_of_Analysis_{reportId}.pdf`.
   * The `.pdf` extension is added automatically if missing.
   */
  filename?: string;
}

const RGB_WHITE = "#ffffff";

/**
 * Capture a single DOM section to a high-resolution canvas, then return the
 * canvas + its PNG data URL. Errors are surfaced so the caller can show a
 * useful toast instead of a silent failure.
 */
async function captureSection(
  node: HTMLDivElement,
  scale: number,
  label: string,
): Promise<{ canvas: HTMLCanvasElement; pxWidth: number; pxHeight: number }> {
  // Pre-flight: log what we're about to capture so silent failures show up in
  // the browser console. This is the single most useful debugging hook when
  // html2canvas silently produces a blank canvas.
  // eslint-disable-next-line no-console
  console.info(
    `[pdf-report] capturing section "${label}" — ${node.offsetWidth}×${node.offsetHeight}px @ scale=${scale}`,
  );

  let canvas: HTMLCanvasElement;
  try {
    // CRITICAL: Tailwind v4 compiles its color utilities to `oklch(...)` and
    // html2canvas@1.4.1 throws on those values. Walk the subtree first and
    // rewrite every color-bearing computed style into rgb() so html2canvas
    // can parse the result.
    stripOklchFromSubtree(node);

    /*
      THE CAPTURE — and why the clone has to be reduced to the page alone.

      html2canvas does not capture "the element"; it clones the WHOLE
      document into a hidden iframe, lays that clone out, and rasterises a
      region of it. Two consequences matter here.

      1. THE CAPTURE IS SIZED FROM THE CLONE'S DOCUMENT, NOT THE ELEMENT.

         In html2canvas's `renderElement`:

             isBodyElement(clonedElement) || isHTMLElement(clonedElement)
               ? parseDocumentSize(clonedElement.ownerDocument)
               : parseBounds(context, clonedElement)

         Our target is a `<div>`, so `isHTMLElement` is true and the capture
         is sized from `parseDocumentSize` — the CLONE DOCUMENT's scroll
         size. The clone carries the entire application: the sidebar, the
         `MAIN` padding, the live preview, AND the hidden `.print-measure`
         copy of the document. On the quotation page that clone document is
         794×2587, while the page node occupies a 794×1123 box at offset
         (0, 256) inside it. `parseDocumentSize` reports the offset as
         (0, 0), so the rasterisation is translated by the wrong amount and
         the page is smeared diagonally across the sheet.

      2. THE APP SHELL STEALS THE WIDTH.

         The shell is a flex row: the sidebar takes 256px and `MAIN`'s
         `p-4 md:p-6 lg:p-8` takes another 48px, so the page's `w-full`
         resolves to 490px instead of 794px. The document — sized for
         794px — then overflows a 490px box and is squeezed and sheared
         across the canvas.

      Both are fixed by ONE move: in `onclone`, lift the captured node out
      of the application tree and make it the sole child of the clone's
      `<body>`. The clone document then IS the page — its size is the page's
      size, the offset is (0, 0), and no shell can take any width.

      The node has to be found again inside the clone: the clone is a fresh
      document, so node identity does not survive. The node is therefore
      stamped with a unique attribute that the clone preserves, and `onclone`
      looks it up by that attribute.
    */
    const width = Math.max(node.scrollWidth, node.offsetWidth);
    const height = Math.max(node.scrollHeight, node.offsetHeight);

    const captureId = `pdf-capture-${Math.random().toString(36).slice(2)}`;
    node.setAttribute("data-pdf-capture-id", captureId);

    canvas = await html2canvas(node, {
      scale,
      logging: false,
      // useCORS causes silent failure for cross-origin images that don't ship
      // CORS headers (which includes many local /images/* in dev). Local
      // same-origin images work fine without it.
      useCORS: false,
      allowTaint: true,
      backgroundColor: RGB_WHITE,
      // The capture region — the node's own box.
      windowWidth: width,
      windowHeight: height,
      /*
        Reduce the clone to the page alone.

        The target becomes the only child of `<body>`, so the clone's
        document size equals the page's size and the page's offset inside
        it is (0, 0) — which is what html2canvas assumes when it sizes the
        capture from `parseDocumentSize`.

        `<html>` and `<body>` are pinned to the capture box, and the page is
        pinned to the capture width, so the layout cannot depend on the
        shell that was just removed.
      */
      onclone: (clonedDoc) => {
        const target = clonedDoc.querySelector<HTMLElement>(
          `[data-pdf-capture-id="${captureId}"]`,
        );
        if (!target) return;

        const body = clonedDoc.body;
        while (body.firstChild) body.removeChild(body.firstChild);
        body.appendChild(target);

        const root = clonedDoc.documentElement;
        root.style.width = `${width}px`;
        root.style.height = `${height}px`;
        root.style.margin = "0";
        root.style.padding = "0";
        root.style.overflow = "hidden";

        body.style.width = `${width}px`;
        body.style.height = `${height}px`;
        body.style.maxWidth = "none";
        body.style.margin = "0";
        body.style.padding = "0";
        body.style.overflow = "hidden";

        target.style.width = `${width}px`;
        target.style.maxWidth = "none";
        target.style.margin = "0";
        target.style.padding = "0";
        target.style.overflow = "visible";
      },
      // Foreign objects (e.g. SVGs from qrcode.react) need this off; they're
      // rendered as images by html2canvas either way.
      foreignObjectRendering: false,
    });
  } catch (err) {
    // Re-throw with the section label so the toast surfaces something useful.
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to capture section "${label}": ${msg}`);
  } finally {
    // The stamp is only needed for the duration of the capture — leaving it
    // on the live DOM would leak an attribute into the printed document.
    node.removeAttribute("data-pdf-capture-id");
  }

  if (canvas.width === 0 || canvas.height === 0) {
    throw new Error(
      `Section "${label}" produced an empty canvas (0×0). ` +
        `The DOM node may be hidden or detached.`,
    );
  }

  return {
    canvas,
    pxWidth: canvas.width,
    pxHeight: canvas.height,
  };
}

/**
 * Draw a captured section onto the CURRENT page of the PDF, fitting it inside
 * A4 while preserving aspect ratio. If the section is wider than A4 it is
 * downscaled proportionally; if it is taller than A4 it is also downscaled so
 * the whole section fits on one page (matches the user preference for "all of
 * section X on a single page").
 */
function drawSectionOnCurrentPage(
  pdf: jsPDF,
  canvas: HTMLCanvasElement,
  pxWidth: number,
  pxHeight: number,
): void {
  const pageWidth = pdf.internal.pageSize.getWidth(); // 210 mm
  const pageHeight = pdf.internal.pageSize.getHeight(); // 297 mm

  // Fit the captured image into the page while preserving aspect ratio.
  // (Unlike the previous single-pass implementation, this never overflows —
  // content is always bounded by the A4 page.)
  const widthRatio = pageWidth / pxWidth;
  const heightRatio = pageHeight / pxHeight;
  const ratio = Math.min(widthRatio, heightRatio);

  const renderWidth = pxWidth * ratio;
  const renderHeight = pxHeight * ratio;

  // Centre the image horizontally (otherwise it left-aligns by default), and
  // anchor it to the TOP of the page.
  //
  // The old behaviour centred it vertically too, which floats a short page in
  // the middle of the sheet with an equal band of white above AND below. On a
  // quotation the slack belongs at the bottom, above the footer rule — the
  // document should read as a page with its content starting at the top.
  const offsetX = (pageWidth - renderWidth) / 2;
  const offsetY = 0;

  // The CANVAS is handed to jsPDF, not a PNG data URL. jsPDF re-encodes the
  // canvas itself, which avoids a needless encode/decode round trip of every
  // page's pixels.
  pdf.addImage(
    canvas,
    "PNG",
    offsetX,
    offsetY,
    renderWidth,
    renderHeight,
    undefined,
    "FAST",
  );
}

/**
 * Produce and download a multi-page A4 PDF for the given sections.
 *
 * Returns the number of pages written. Throws if any section ref is missing or
 * html2canvas fails — callers should wrap in try/catch and surface a toast.
 */
export async function buildAndDownloadPdf(options: BuildPdfOptions): Promise<number> {
  const { sections, meta, scale = 2 } = options;
  const filename = (options.filename ?? `Certificate_of_Analysis_${meta.reportId}.pdf`)
    .replace(/\.pdf$/i, "")
    .concat(".pdf");

  // First page is created up-front so we can set metadata before any content.
  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  // jsPDF metadata — these surface in PDF viewer "Properties" dialogs and
  // make the file self-identifying.
  pdf.setProperties({
    title: meta.title ?? `Certificate of Analysis — ${meta.reportId}`,
    author: meta.author ?? "Green Lab KSA",
    subject: meta.subject ?? "Laboratory Certificate of Analysis (COA)",
    creator: "Green Lab LIMS",
    keywords: `COA, ${meta.reportId}, GreenlabLIMS`,
  });

  let pagesWritten = 0;
  for (const section of sections) {
    if (!section.ref.current) {
      throw new Error(`PDF section "${section.label}" has no DOM ref attached`);
    }
    const { canvas, pxWidth, pxHeight } = await captureSection(
      section.ref.current,
      scale,
      section.label,
    );

    if (pagesWritten === 0) {
      // jsPDF pre-creates one blank page; reuse it instead of adding a
      // duplicate. Subsequent sections each get their own fresh page.
      drawSectionOnCurrentPage(pdf, canvas, pxWidth, pxHeight);
    } else {
      pdf.addPage("a4", "portrait");
      drawSectionOnCurrentPage(pdf, canvas, pxWidth, pxHeight);
    }
    pagesWritten += 1;
  }

  if (pagesWritten === 0) {
    throw new Error("PDF has no sections to render");
  }

  pdf.save(filename);
  return pagesWritten;
}
