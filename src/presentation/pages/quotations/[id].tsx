/**
 * Quotation detail page.
 *
 * Read-only render with action bar (Print / Edit / Delete) plus the
 * lifecycle actions an ISSUED quotation offers: Reissue, Approve, Reject.
 *
 * ## WHICH ACTIONS APPEAR, AND WHEN
 *
 *   draft      → Print / Edit / Delete. Nothing else — a draft has nothing
 *                 to sign off and nothing to reissue.
 *   issued     → Print / Reissue / Approve / Reject.
 *   reissued   → the same three — a reissued quotation is a current
 *                 version and may itself be reissued again.
 *   rejected   → the same three — a rejection is a modifier on the current
 *                 version, not a dead end.
 *   superseded → Print only. It is HISTORY: the version that replaced it
 *                 is the current one, and its content is frozen.
 *
 * The actionable set is `LIFECYCLE_STATUSES` in the domain model.
 *
 * ## REISSUE OPENS THE WIZARD ON A DRAFT COPY
 *
 * An issued quotation is a contractual document — the client may be
 * holding its PDF. So "edit" on an issued quotation cannot edit it: it
 * creates a NEW version with a fresh number, and the original is
 * preserved and stays `issued` until that new version is itself issued
 * (only then does the original become `superseded`).
 *
 * The reissue therefore lands the user in the WIZARD on the new draft,
 * pre-loaded with the original's content — they change what needs
 * changing and issue it again.
 *
 * ## APPROVE / REJECT ARE SIGN-OFF RECORDS
 *
 * Neither modifies the document. Approve stamps the approver and the
 * time; Reject stamps the rejecter, the time and a REQUIRED reason. The
 * record is shown as a banner above the document.
 */

import { useEffect, useRef, useState } from "react";
import { useParams, useLocation, Link } from "wouter";
import {
  ArrowLeft,
  CheckCircle2,
  CopyPlus,
  Pencil,
  Trash2,
  XCircle,
} from "lucide-react";
import { Button } from "@/shared/ui/button";
import { useAppContext } from "@/presentation/providers/AppContext";
import { QuotationPreview } from "@/presentation/components/features/quotations/QuotationPreview";
import { QuotationActions } from "@/presentation/components/features/quotations/QuotationActions";
import { RejectQuotationDialog } from "@/presentation/components/features/quotations/RejectQuotationDialog";
import { quotationNumber, LIFECYCLE_STATUSES } from "@/domain/quotation/model";
import type { Quotation } from "@/domain/quotation/model";
import { container } from "@/infrastructure/di/container";
import { formatDateTime } from "@/shared/lib/date-format";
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
  reissue:  { en: "Reissue",              ar: "إعادة إصدار" } as const,
  approve:  { en: "Approve",              ar: "اعتماد" } as const,
  reject:   { en: "Reject",               ar: "رفض" } as const,
  approved: { en: "Approved",             ar: "تم الاعتماد" } as const,
  rejected: { en: "Rejected",             ar: "تم الرفض" } as const,
  approvedBy: { en: "Approved by",        ar: "اعتمدها" } as const,
  rejectedBy: { en: "Rejected by",        ar: "رفضها" } as const,
  rejectionReason: { en: "Rejection reason", ar: "سبب الرفض" } as const,
  reissuedFrom: { en: "Reissued from",     ar: "أُعيد إصداره من" } as const,
  reissueFailed: { en: "Could not reissue the quotation.",
                   ar: "تعذّر إعادة إصدار عرض السعر." } as const,
  approveFailed: { en: "Could not approve the quotation.",
                   ar: "تعذّر اعتماد عرض السعر." } as const,
  rejectFailed: { en: "Could not record the rejection.",
                  ar: "تعذّر تسجيل الرفض." } as const,
  reissueDraftDone: { en: "Reissue draft {number} created. Edit it, then issue it.",
                      ar: "تم إنشاء مسودة إعادة الإصدار {number}. عدّلها ثم أصدرها." } as const,
  approveDone: { en: "Quotation approved.", ar: "تم اعتماد عرض السعر." } as const,
  rejectDone:  { en: "Rejection recorded.", ar: "تم تسجيل الرفض." } as const,
};

export default function QuotationDetail() {
  const params = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const pick = <T extends { en: string; ar: string }>(l: T) => (isRtl ? l.ar : l.en);

  const id = params.id;

  const [quotation, setQuotation] = useState<Quotation | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);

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
  // The lifecycle actions apply to the statuses in `LIFECYCLE_STATUSES` —
  // the rule lives in the domain so the mock repository and this page
  // cannot disagree about which quotations are actionable.
  const canAct = LIFECYCLE_STATUSES.has(quotation.status);
  const reference = quotationNumber(quotation);

  const handlePrint = () => window.print();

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

  const handleApprove = async () => {
    if (!canAct || busy) return;
    setBusy(true);
    try {
      const result = await container.quotations.approve(reference);
      if (!result.ok) {
        toast.error(pick(LABELS.approveFailed));
        return;
      }
      setQuotation(result.value);
      toast.success(pick(LABELS.approveDone));
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async (reason: string) => {
    const result = await container.quotations.reject(reference, reason);
    if (!result.ok) {
      toast.error(pick(LABELS.rejectFailed));
      throw new Error("reject failed");
    }
    setQuotation(result.value);
    toast.success(pick(LABELS.rejectDone));
  };

  const handleReissue = async () => {
    if (!canAct || busy) return;
    setBusy(true);
    try {
      const result = await container.quotations.reissue(reference);
      if (!result.ok) {
        toast.error(pick(LABELS.reissueFailed));
        return;
      }
      // The reissue is now an editable DRAFT — a copy of the issued
      // quotation, with its own draft number. Open the wizard on it so the
      // user can change what needs changing and issue it again.
      const draft = quotationNumber(result.value);
      toast.success(
        pick(LABELS.reissueDraftDone).replace("{number}", draft),
      );
      navigate(`/quotations/new?draft=${encodeURIComponent(draft)}`);
    } finally {
      setBusy(false);
    }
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
          {/* No `onDownload` — the PDF export is withdrawn from this surface.
              `QuotationActions` renders the Download button only when a
              download handler is supplied, so Print is offered alone. */}
          <QuotationActions onPrint={handlePrint} />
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
          {canAct && (
            <>
              <Button
                variant="outline"
                onClick={() => void handleReissue()}
                disabled={busy}
              >
                <CopyPlus className="h-4 w-4 me-2" />
                {pick(LABELS.reissue)}
              </Button>
              <Button
                variant="outline"
                onClick={() => void handleApprove()}
                disabled={busy || !!quotation.approvedBy}
                title={
                  quotation.approvedBy
                    ? pick(LABELS.approved)
                    : undefined
                }
              >
                <CheckCircle2 className="h-4 w-4 me-2" />
                {pick(LABELS.approve)}
              </Button>
              <Button
                variant="destructive"
                onClick={() => setRejectOpen(true)}
                disabled={busy}
              >
                <XCircle className="h-4 w-4 me-2" />
                {pick(LABELS.reject)}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* The sign-off record. The document itself is unchanged by it, so
          it is a banner above the page rather than a field inside it. */}
      {quotation.approvedBy && (
        <div className="rounded-md border border-green-200 bg-green-50 text-green-900 dark:bg-green-950/30 dark:text-green-200 dark:border-green-800 px-4 py-2 text-sm print:hidden">
          <strong>{pick(LABELS.approvedBy)}:</strong> {quotation.approvedBy}
          {quotation.approvedAt && (
            <> — {formatDateTime(quotation.approvedAt, language)}</>
          )}
        </div>
      )}
      {quotation.rejectedBy && (
        <div className="rounded-md border border-red-200 bg-red-50 text-red-900 dark:bg-red-950/30 dark:text-red-200 dark:border-red-800 px-4 py-2 text-sm print:hidden">
          <strong>{pick(LABELS.rejectedBy)}:</strong> {quotation.rejectedBy}
          {quotation.rejectedAt && (
            <> — {formatDateTime(quotation.rejectedAt, language)}</>
          )}
          {quotation.rejectionReason && (
            <>
              <br />
              <strong>{pick(LABELS.rejectionReason)}:</strong>{" "}
              {quotation.rejectionReason}
            </>
          )}
        </div>
      )}
      {quotation.reissuedFrom && (
        <div className="rounded-md border border-slate-200 bg-slate-50 text-slate-900 dark:bg-slate-950/30 dark:text-slate-200 dark:border-slate-800 px-4 py-2 text-sm print:hidden">
          <strong>{pick(LABELS.reissuedFrom)}:</strong>{" "}
          {quotation.reissuedFrom}
        </div>
      )}

      <QuotationPreview ref={previewRef} quotation={quotation} />

      <RejectQuotationDialog
        open={rejectOpen}
        onOpenChange={setRejectOpen}
        onReject={handleReject}
      />
    </div>
  );
}
