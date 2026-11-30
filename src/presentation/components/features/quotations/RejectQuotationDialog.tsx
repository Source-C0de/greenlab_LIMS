/**
 * RejectQuotationDialog — required-reason modal for rejecting a quotation.
 *
 * THE REASON IS REQUIRED. A rejection with no reason tells the reader
 * nothing, so the dialog refuses to submit a blank one and the backend
 * rejects it with a 400 for the same reason.
 *
 * The shape mirrors `RejectTestDialog` (the test-approval equivalent) —
 * a required textarea, an inline validation message, and a destructive
 * submit button.
 */

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Button } from "@/shared/ui/button";
import { Textarea } from "@/shared/ui/textarea";
import { Label } from "@/shared/ui/label";
import { useAppContext } from "@/presentation/providers/AppContext";

const LABELS = {
  title: { en: "Reject Quotation", ar: "رفض عرض السعر" } as const,
  description: {
    en: "The reason is required — it is shown on the quotation.",
    ar: "السبب مطلوب — سيظهر على عرض السعر.",
  } as const,
  reason: { en: "Rejection reason", ar: "سبب الرفض" } as const,
  placeholder: {
    en: "Why is this quotation being rejected?",
    ar: "لماذا يتم رفض عرض السعر؟",
  } as const,
  required: {
    en: "A rejection reason is required.",
    ar: "سبب الرفض مطلوب.",
  } as const,
  cancel: { en: "Cancel", ar: "إلغاء" } as const,
  submit: { en: "Reject", ar: "رفض" } as const,
  submitting: { en: "Rejecting…", ar: "جارٍ الرفض…" } as const,
};

interface RejectQuotationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the trimmed reason. The caller owns the request. */
  onReject: (reason: string) => Promise<void>;
}

export function RejectQuotationDialog({
  open,
  onOpenChange,
  onReject,
}: RejectQuotationDialogProps) {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const pick = <T extends { en: string; ar: string }>(l: T) => (isRtl ? l.ar : l.en);

  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setReason("");
    setError(null);
    setSubmitting(false);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const trimmed = reason.trim();
    if (!trimmed) {
      setError(pick(LABELS.required));
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onReject(trimmed);
      reset();
      onOpenChange(false);
    } catch {
      // The caller shows the failure; keep the dialog open so the reason
      // the user typed is not lost.
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>{pick(LABELS.title)}</DialogTitle>
          <DialogDescription>{pick(LABELS.description)}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-2 py-2">
          <Label htmlFor="reject-quotation-reason">{pick(LABELS.reason)}</Label>
          <Textarea
            id="reject-quotation-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={pick(LABELS.placeholder)}
            rows={4}
            aria-invalid={!!error}
          />
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => handleOpenChange(false)}
          >
            {pick(LABELS.cancel)}
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleSubmit}
            disabled={submitting}
          >
            {submitting ? pick(LABELS.submitting) : pick(LABELS.submit)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
