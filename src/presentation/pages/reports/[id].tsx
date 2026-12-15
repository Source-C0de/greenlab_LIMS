import { useParams } from "wouter";
import { useRef, useState } from "react";
import { mockReports, mockSamples } from "@/infrastructure/mock/data";
import { useClients } from "@/presentation/hooks/useClients";
import { Button } from "@/shared/ui/button";
import { QrCode } from "@/presentation/components/shared/QrCode";
import { Printer, Download, CheckCircle2, Loader2 } from "lucide-react";
import { APP_VERSION, DOC_CODE_NO, DOC_LAST_MODIFIED } from "@/shared/lib/app-meta";
import { PrintMasthead } from "@/presentation/components/features/shared/PrintMasthead";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/table";
import { toast } from "sonner";
import { buildAndDownloadPdf, type PdfSection } from "@/shared/lib/pdf-report";

/**
 * A single key:value row where the label sits in a fixed-width column so the
 * trailing colon aligns vertically across rows even when labels have very
 * different lengths ("Customer" vs "Customer Address").
 */
function FieldRow({
  label,
  value,
  valueClassName = "",
}: {
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span className="w-[170px] shrink-0 text-gray-500 font-medium">{label}</span>
      <span className="text-gray-500 shrink-0">:</span>
      <span className={`flex-1 text-gray-900 ${valueClassName}`}>{value}</span>
    </div>
  );
}

export default function ReportDetail() {
  const params = useParams();
  const [isDownloading, setIsDownloading] = useState(false);

  // Section refs — each becomes exactly one A4 page in the downloaded PDF.
  // Splitting the COA across multiple section refs (instead of capturing the
  // whole report as one giant canvas) avoids html2canvas OOM and produces
  // natural page breaks at logical report boundaries.
  const pageOneRef = useRef<HTMLDivElement>(null); // Header + Report Info + Customer + Sample Details
  const pageTwoRef = useRef<HTMLDivElement>(null); // Results Table + Conclusion
  const pageThreeRef = useRef<HTMLDivElement>(null); // Signatures + QR footer + Disclaimer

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

  const handleDownloadPDF = async () => {
    setIsDownloading(true);
    const downloadToast = toast.loading("Generating PDF report...");

    try {
      const sections: PdfSection[] = [
        { label: "Header + Details", ref: pageOneRef },
        { label: "Analytical Results", ref: pageTwoRef },
        { label: "Signatures + QR", ref: pageThreeRef },
      ];

      const pages = await buildAndDownloadPdf({
        sections,
        meta: {
          reportId: report.id,
          title: `Certificate of Analysis — ${report.id}`,
          author: "Green Lab KSA",
          subject: `COA for sample ${sample.id} (${sample.sampleName ?? sample.description})`,
        },
        scale: 2,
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

      {/* The actual COA document layout — split into 3 sections, each one becomes
          a separate A4 page in the downloaded PDF.
          NOTE: each page section uses plain <div> wrappers (NOT <Card>) because
          shadcn <Card> uses CSS variables + box-shadow that html2canvas can't
          reliably capture. The outer .bg-white wrappers guarantee a known
          background for the canvas. */}
      <div className="bg-white">
        {/* Page 1 — Header + Report Info + Customer + Sample Details */}
        <div ref={pageOneRef} style={{ backgroundColor: "#ffffff", color: "#000000" }} className="p-8 sm:p-12 mb-6 print:mb-0 print-break-after-page">
          {/* Header — the shared lab masthead: the business-card lockup
              (logo left, company text right) above the document-control
              strip, whose six fields read as one continuous run.

              It is the SAME component the quotation uses, so the two
              printed lab documents cannot drift apart. */}
            <PrintMasthead
              version={APP_VERSION}
              codeNo={DOC_CODE_NO}
              lastModified={DOC_LAST_MODIFIED}
              referenceLabel="Report No"
              reference={formattedReportNo}
              issueDate={issueDate}
              status={reportStatus}
            />

            {/* The document's own title, under the masthead. */}
            <div className="mb-8 mt-6 text-center">
              <h3 className="text-2xl font-bold text-blue-700 tracking-tight">
                Analysis Report
              </h3>
            </div>

          <div className="space-y-3 mb-6">
            {/* Customer Details */}
            <div style={{ backgroundColor: "#f9fafb", borderColor: "#e5e7eb" }} className="p-4 rounded-lg border">
              <h4 style={{ color: "#065f46" }} className="font-bold mb-2 text-sm uppercase tracking-wider">
                Customer Details
              </h4>
              <div className="grid grid-cols-2 gap-x-8 text-sm">
                <div className="space-y-1">
                  <FieldRow label="Customer" value={report.clientName} valueClassName="font-medium" />
                  <FieldRow label="Customer Address" value={client?.address ?? "—"} />
                </div>
                <div className="space-y-1">
                  <FieldRow label="Contact Person" value={client?.contactPerson ?? "—"} />
                  <FieldRow label="Phone" value={client?.contactPhone ?? "—"} valueClassName="font-mono" />
                </div>
              </div>
            </div>

            {/* Sample Details */}
            <div style={{ backgroundColor: "#f9fafb", borderColor: "#e5e7eb" }} className="p-4 rounded-lg border">
              <h4 style={{ color: "#065f46" }} className="font-bold mb-2 text-sm uppercase tracking-wider">
                Sample Details
              </h4>
              <div className="grid grid-cols-[1fr_1fr_80px] gap-x-6 items-start text-sm">
                <div className="space-y-1">
                  <FieldRow label="Sample Name" value={sample.sampleName ?? "—"} valueClassName="font-medium" />
                  <FieldRow label="Sample ID" value={sample.id} valueClassName="font-mono font-medium" />
                  <FieldRow label="Batch Number" value={sample.batchNumber ?? "—"} />
                  <FieldRow label="Exp. Date" value={sample.expiryDate ?? "NA"} />
                  <FieldRow label="Mfg. Date" value={sample.mfgDate ?? "NA"} />
                </div>
                <div className="space-y-1">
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
                    className="h-20 w-20 object-contain border border-gray-200 rounded-md bg-white"
                  />
                  <p className="text-[10px] text-gray-500">Photo</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Page 2 — Results Table + Conclusion */}
        <div ref={pageTwoRef} style={{ backgroundColor: "#ffffff", color: "#000000" }} className="p-8 sm:p-12 mb-6 print:mb-0 print-break-before-page print-break-after-page">
            <div className="mb-12">
              <h4 className="font-bold text-emerald-800 mb-4 text-sm uppercase tracking-wider">Analytical Results</h4>
              <Table className="border">
                <TableHeader style={{ backgroundColor: "#f3f4f6" }}>
                  <TableRow>
                    <TableHead className="text-black font-bold">Parameter</TableHead>
                    <TableHead className="text-black font-bold">Method</TableHead>
                    <TableHead className="text-black font-bold text-right">Result</TableHead>
                    <TableHead className="text-black font-bold">Unit</TableHead>
                    <TableHead className="text-black font-bold">Specification</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell className="font-medium">pH Level</TableCell>
                    <TableCell className="text-gray-500 text-sm">ISO 10523</TableCell>
                    <TableCell className="text-right font-medium">7.2</TableCell>
                    <TableCell>-</TableCell>
                    <TableCell>6.5 - 8.5</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="font-medium">Total Dissolved Solids</TableCell>
                    <TableCell className="text-gray-500 text-sm">APHA 2540 C</TableCell>
                    <TableCell className="text-right font-medium">145</TableCell>
                    <TableCell>mg/L</TableCell>
                    <TableCell>&lt; 500</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="font-medium">Total Coliforms</TableCell>
                    <TableCell className="text-gray-500 text-sm">ISO 9308-1</TableCell>
                    <TableCell className="text-right font-medium">Not Detected</TableCell>
                    <TableCell>CFU/100ml</TableCell>
                    <TableCell>Absent</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="font-medium">Heavy Metals (Pb)</TableCell>
                    <TableCell className="text-gray-500 text-sm">EPA 200.8</TableCell>
                    <TableCell className="text-right font-medium">0.005</TableCell>
                    <TableCell>mg/L</TableCell>
                    <TableCell>&lt; 0.01</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
              
              <div style={{ backgroundColor: "#ecfdf5", borderColor: "#d1fae5" }} className="mt-4 p-4 border rounded-lg flex items-start gap-3">
                <CheckCircle2 className="h-5 w-5 mt-0.5 shrink-0" style={{ color: "#059669" }} />
                <div>
                  <p style={{ color: "#064e3b" }} className="font-bold text-sm">Conclusion</p>
                  <p style={{ color: "#065f46" }} className="text-sm mt-1">The tested parameters comply with the specified limits. The sample is considered satisfactory based on the above analytical results.</p>
                </div>
              </div>
            </div>
        </div>

        {/* Page 3 — Signatures + QR verification + Disclaimer */}
        <div ref={pageThreeRef} style={{ backgroundColor: "#ffffff", color: "#000000" }} className="p-8 sm:p-12 print-break-before-page">
            <div className="grid grid-cols-3 gap-8 mt-16 pt-8 border-t border-gray-200">
              <div>
                <div className="h-16 flex items-end mb-2">
                  {report.signed && (
                    report.analystSignatureUrl ? (
                      <img src={report.analystSignatureUrl} alt="Signature" className="h-16 object-contain" />
                    ) : (
                      <span className="font-serif italic text-2xl text-blue-800">{report.analystName}</span>
                    )
                  )}
                </div>
                <div className="border-t border-black pt-2">
                  <p className="font-bold text-sm">Analyzed By</p>
                  <p className="text-xs text-gray-500">{report.analystName || 'Pending'}</p>
                  <p className="text-xs text-gray-500">Laboratory Analyst</p>
                </div>
              </div>

              <div>
                <div className="h-16 flex items-end mb-2">
                  {report.signed && (
                    report.reviewerSignatureUrl ? (
                      <img src={report.reviewerSignatureUrl} alt="Signature" className="h-16 object-contain" />
                    ) : (
                      <span className="font-serif italic text-2xl text-blue-800">{report.reviewerName}</span>
                    )
                  )}
                </div>
                <div className="border-t border-black pt-2">
                  <p className="font-bold text-sm">Reviewed & Approved By</p>
                  <p className="text-xs text-gray-500">{report.reviewerName || 'Pending'}</p>
                  <p className="text-xs text-gray-500">Laboratory Director</p>
                </div>
              </div>

              <div className="flex flex-col items-end justify-end">
                <QrCode value={`https://verify.greenlablims.sa/${report.id}`} size={100} level="H" />
                <p className="text-[10px] text-gray-500 mt-2 text-center w-[100px]">Scan to verify authenticity</p>
              </div>
            </div>

            <div className="text-center text-[10px] text-gray-400 mt-12 pt-4 border-t border-gray-100">
              <p>This report shall not be reproduced except in full without written approval of the laboratory.</p>
              <p>The results apply only to the sample tested as received.</p>
            </div>
        </div>
      </div>
    </div>
  );
}

