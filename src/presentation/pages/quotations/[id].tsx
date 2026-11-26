/**
 * Quotation detail page.
 *
 * Read-only render with action bar (Print / Download PDF / Edit / Delete).
 * Edit and Delete only appear for drafts (status === "draft").
 *
 * ## THE LOOKUP IS ASYNCHRONOUS
 *
 * The record used to be resolved synchronously during render, by looking
 * into the mock array and then localStorage. Now it is fetched through the
 * `QuotationRepository` port — in API mode it is a real request — so the
 * resolution is async and the page shows a loading state while it happens.
 */

import { useEffect, useRef, useState } from "react";
import { useParams, useLocation, Link } from "wouter";
import { ArrowLeft, Pencil, Trash2, FileText } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Card, CardContent } from "@/shared/ui/card";
import { useAppContext } from "@/presentation/providers/AppContext";
import { useAuth } from "@/presentation/providers/AuthContext";
import { QuotationPreview } from "@/presentation/components/features/quotations/QuotationPreview";
import { QuotationActions } from "@/presentation/components/features/quotations/QuotationActions";
import { useQuotationPdf } from "@/presentation/components/features/quotations/useQuotationPdf";
import { quotationNumber } from "@/domain/quotation/model";
import type { Quotation } from "@/domain/quotation/model";
import { container } from "@/infrastructure/di/container";
import { toast } from "sonner";

const LABELS = {
  title:    { en: "Quotation",            ar: "عرض السعر" } as const,
  back:     { en: "Back to Quotations",   ar: "العودة لعروض الأسعار" } as const,
  edit:     { en: "Edit Draft",           ar: "تعديل المسودة" } as const,
  delete:   { en: "Delete Draft",         ar: "حذف المسودة" } as const,
  notFound: { en: "Quotation not found.", ar: "عرض السعر غير موجود." } as const,
  loading:  { en: "Loading…",             ar: "جارٍ التحميل…" } as const,
  deleted:  { en: "Draft deleted.",       ar: "تم حذف المسودة." } as const,
  deleteFailed: { en: "Could not delete the draft.",
                  ar: "تعذّر حذف المسودة." } as const,
};

export default function QuotationDetail() {
  const params = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const { language } = useAppContext();
  const { user } = useAuth();
  const isRtl = language === "ar";
  const pick = <T extends { en: string; ar: string }>(l: T) => (isRtl ? l.ar : l.en);

  const id = params.id;

  const [quotation, setQuotation] = useState<Quotation | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void (async () => {
      const result = await container.quotations.get(id);
      if (cancelled) return;
      if (result.ok) {
        setQuotation(result.value);
        setNotFound(false);
      } else {
        setQuotation(null);
        setNotFound(true);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const previewRef = useRef<HTMLDivElement>(null);
  // Hooks must run before the early return below, so the identity is taken
  // from whichever source resolved.
  const { downloadPdf, downloading } = useQuotationPdf({
    id: quotation?.id,
    draftNumber: quotation?.draftNumber,
  });

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto py-12 text-center">
        <p className="text-muted-foreground">{pick(LABELS.loading)}</p>
      </div>
    );
  }

  if (!quotation) {
    return (
      <div className="max-w-4xl mx-auto py-12 text-center">
        <p className="text-muted-foreground">
          {notFound ? pick(LABELS.notFound) : pick(LABELS.loading)}
        </p>
        <Button asChild variant="link" className="mt-4">
          <Link href="/quotations">{pick(LABELS.back)}</Link>
        </Button>
      </div>
    );
  }

  const isDraft = quotation.status === "draft";
  const reference = quotationNumber(quotation);

  const handlePrint = () => window.print();

  const handlePdf = () => downloadPdf(previewRef.current);

  const handleDelete = async () => {
    if (!isDraft) return;
    const result = await container.quotations.remove(reference);
    if (!result.ok) {
      toast.error(pick(LABELS.deleteFailed));
      return;
    }
    toast.success(pick(LABELS.deleted));
    navigate("/quotations");
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-12">
      <div className="flex justify-between items-center no-print">
        <Link href="/quotations">
          <Button variant="ghost">
            <ArrowLeft className={`h-4 w-4 ${isRtl ? "ml-2 rotate-180" : "mr-2"}`} />
            {pick(LABELS.back)}
          </Button>
        </Link>
        <div className="flex gap-2">
          <QuotationActions
            onPrint={handlePrint}
            onDownload={handlePdf}
            downloading={downloading}
          />
          {isDraft && (
            <>
              <Button variant="outline" onClick={() => navigate(`/quotations/new?draft=${encodeURIComponent(reference)}`)}>
                <Pencil className="h-4 w-4 me-2" />
                {pick(LABELS.edit)}
              </Button>
              <Button variant="destructive" onClick={() => void handleDelete()}>
                <Trash2 className="h-4 w-4 me-2" />
                {pick(LABELS.delete)}
              </Button>
            </>
          )}
        </div>
      </div>

      <QuotationPreview ref={previewRef} quotation={quotation} />
    </div>
  );
}
