/**
 * The print + download actions for a quotation document.
 *
 * Shared by the wizard's Save step and by the issued-quotation detail page,
 * so both offer the same actions with the same behaviour.
 */

import { Download, Loader2, Printer } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { useAppContext } from "@/presentation/providers/AppContext";

const LABELS = {
  print: { en: "Print", ar: "طباعة" } as const,
  pdf: { en: "Download PDF", ar: "تحميل PDF" } as const,
};

export function QuotationActions({
  onPrint,
  onDownload,
  downloading = false,
  showDownload = true,
}: {
  onPrint: () => void;
  /**
   * The PDF download handler. Optional because the button that calls it is
   * conditional — a surface that hides the download never needs a handler.
   */
  onDownload?: () => void;
  downloading?: boolean;
  /**
   * Whether the PDF download button is offered.
   *
   * OFF on the wizard's Save step: that document has NOT been issued yet, so
   * its number can still change. A PDF of an un-issued draft must not reach
   * the client. ON on the issued-quotation detail page, where the document
   * is final.
   */
  showDownload?: boolean;
}) {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const pick = <T extends { en: string; ar: string }>(l: T) => (isRtl ? l.ar : l.en);

  return (
    <div className="flex gap-2">
      <Button variant="outline" onClick={onPrint} disabled={downloading}>
        <Printer className="h-4 w-4 me-2" />
        {pick(LABELS.print)}
      </Button>
      {showDownload && onDownload && (
        <Button variant="outline" onClick={onDownload} disabled={downloading}>
          {downloading ? (
            <Loader2 className="h-4 w-4 me-2 animate-spin" />
          ) : (
            <Download className="h-4 w-4 me-2" />
          )}
          {pick(LABELS.pdf)}
        </Button>
      )}
    </div>
  );
}
