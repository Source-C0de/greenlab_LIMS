// =========================================================================
// CreateQuotationFromTeDialog — pick an approved Technical Evaluation
// (stage === "te_approved") to seed a new Quotation from. Two-step UX:
//   1. Searchable TE list, filtered to te_approved.
//   2. Preview of the TE's testRequired values with their matched prices.
//   3. Confirm emits the picked WorkOrder via onPick(wo) so the parent
//      can navigate to /quotations/new?fromTe=<id> for wizard seeding.
//
// Pure: emits the picked WorkOrder to the parent; no store mutation here.
// Mirrors AddTestFromTeDialog's structure (searchable list -> preview
// -> confirm) and reuses lookupSpecPrice for price display.
//
// THE TEST ROWS ARE FETCHED, NOT READ OFF THE LIST ROW: the backend's
// list route returns `WorkOrderOut`, which has no `test_rows`, so a listed
// TE carries no tests at all. The rows come from the test-rows route once
// a TE is picked.
// =========================================================================

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { ScrollArea } from "@/shared/ui/scroll-area";
import { StatusBadge } from "@/presentation/components/shared/StatusBadge";
import { Badge } from "@/shared/ui/badge";
import { TeTestRowsList } from "@/presentation/components/features/work-orders/TeTestRowsList";
import { useTeTestRows } from "@/presentation/hooks/work-orders/useTeTestRows";
import { container } from "@/infrastructure/di/container";
import type { WorkOrder } from "@/domain/workOrder/model";
import type { Quotation } from "@/domain/quotation/model";
import {
  ALREADY_QUOTED_LABELS,
  quotationsForWorkOrder,
} from "@/domain/quotation/model";
import { useAppContext } from "@/presentation/providers/AppContext";
import { usePermissions } from "@/presentation/hooks/usePermissions";
import { SAR, lookupSpecPrice } from "@/infrastructure/domain-support/quotation-utils";
import { useSpecifications } from "@/presentation/hooks/specifications/useSpecifications";
import { toast } from "sonner";
import {
  Search,
  ClipboardList,
  ArrowLeft,
  Check,
  Coins,
} from "lucide-react";
import { cn } from "@/shared/lib/utils";

interface CreateQuotationFromTeDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Emits the picked TE. The parent navigates to the wizard. */
  onPick: (wo: WorkOrder) => void;
}

export function CreateQuotationFromTeDialog({
  isOpen,
  onClose,
  onPick,
}: CreateQuotationFromTeDialogProps) {
  const { language } = useAppContext();
  const isRtl = language === "ar";

  // The gate is now SERVER-RESOLVED: `quotations.write` is read from the
  // signed-in user's permission set, so a tenant-defined role (a slug the
  // SPA has never heard of) that was granted the permission can raise a
  // quotation, while a built-in role that was NOT granted it cannot.
  const permissions = usePermissions();

  // Step 1: search & pick a TE.
  const [search, setSearch] = useState("");
  const [selectedTe, setSelectedTe] = useState<WorkOrder | null>(null);

  // Live load so newly-approved TEs appear without a refresh. The list comes
  // through the `WorkOrderRepository` port, so this dialog works the same in
  // mock mode and API mode.
  const [approved, setApproved] = useState<readonly WorkOrder[]>([]);

  // The quotations already raised from these TEs. Loaded in PARALLEL with
  // the TE list so a TE that was already quoted can be MARKED rather than
  // hidden — a row that silently disappears reads as lost work.
  const [quotations, setQuotations] = useState<readonly Quotation[]>([]);

  // The selected TE's test rows, fetched on demand — the list row carries
  // no `test_rows` at all.
  const teRows = useTeTestRows();

  // The specification catalogue the prices come from, read through the
  // `SpecificationRepository` port. NOT the mock store: the old
  // `lookupSpecPrice` helper read it directly, so in API mode every price
  // shown here would have been 0.
  const { specs: specifications } = useSpecifications();

  const reload = useCallback(async (): Promise<void> => {
    const [teResult, quoResult] = await Promise.all([
      container.workOrders.list({
        stage: "te_approved",
        limit: 200,
        offset: 0,
      }),
      container.quotations.list({ limit: 200, offset: 0 }),
    ]);
    if (teResult.ok) {
      setApproved(teResult.value.items);
    }
    if (quoResult.ok) {
      setQuotations(quoResult.value.items);
    }
  }, []);

  // Reset on every open.
  useEffect(() => {
    if (isOpen) {
      setSearch("");
      setSelectedTe(null);
      teRows.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      void reload();
    }
  }, [isOpen, reload]);

  // Only approved TEs are pickable.
  const approvedTes = approved;

  // The quotations already raised from each TE, indexed by the TE id. The
  // dialog MARKS a TE that already has quotations — it never hides it.
  const quotationsByTe = useMemo(() => {
    const index = new Map<string, Quotation[]>();
    for (const wo of approvedTes) {
      const found = quotationsForWorkOrder(quotations, wo.id);
      if (found.length > 0) index.set(wo.id, found);
    }
    return index;
  }, [approvedTes, quotations]);

  const filteredTes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...approvedTes].sort((a, b) =>
      a.requestedAt < b.requestedAt ? 1 : -1,
    );
    if (!q) return list;
    return list.filter((w) => w.id.toLowerCase().includes(q));
  }, [approvedTes, search]);

  // Non-empty testRequired values from the selected TE.
  const testNames = teRows.names;

  /** Pick a TE and load its test rows. */
  const handleSelect = useCallback(
    async (wo: WorkOrder): Promise<void> => {
      setSelectedTe(wo);
      await teRows.load(wo);
    },
    [teRows],
  );

  const roleAllowed = permissions.has("quotations.write");

  const handleConfirm = () => {
    if (!selectedTe) return;
    if (!roleAllowed) {
      toast.error(isRtl ? "غير مصرح" : "Not authorized");
      return;
    }
    if (testNames.length === 0) {
      toast.error(
        isRtl
          ? "لا توجد أسماء اختبارات في هذا التقييم"
          : "No test names in this TE.",
      );
      return;
    }
    onPick(selectedTe);
    onClose();
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      {/* `flex flex-col` + `max-h-[90vh]` lets the dialog shrink to fit a
          short viewport — the shared DialogContent is a `grid`, whose
          content-sized rows would overflow the box rather than shrink into it.
          The step body carries `flex-1 min-h-0` so the ScrollArea scrolls
          instead of clipping. */}
      <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-2xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-primary" />
            {isRtl
              ? "إنشاء عرض سعر من تقييم فني"
              : "Create Quotation from Technical Evaluation"}
          </DialogTitle>
          <DialogDescription>
            {isRtl
              ? "اختر تقييمًا فنيًا معتمدًا لإنشاء عرض سعر منه."
              : "Pick an approved Technical Evaluation to seed a new quotation."}
          </DialogDescription>
        </DialogHeader>

        {!selectedTe ? (
          // ===== Step 1: searchable TE list =====
          <div className="flex-1 min-h-0 flex flex-col gap-3">
            <div className="relative">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  isRtl ? "ابحث بمعرّف التقييم الفني" : "Search by TE ID"
                }
                className="ps-9"
                autoFocus
              />
            </div>

            <p className="text-xs text-muted-foreground">
              {isRtl
                ? "تظهر شارة «تم إنشاء عرض سعر» للتقييمات التي لها عرض سعر سابق."
                : 'A "Quoted" badge marks TEs that already have a quotation.'}
            </p>

            <ScrollArea className="flex-1 min-h-[240px] border rounded-md">
              <div className="p-2 space-y-1">
                {filteredTes.length === 0 ? (
                  <div className="text-center text-sm text-muted-foreground py-6">
                    {isRtl
                      ? "لا توجد تقييمات معتمدة."
                      : "No approved TEs found."}
                  </div>
                ) : (
                  filteredTes.map((wo) => (
                    <button
                      key={wo.id}
                      type="button"
                      onClick={() => void handleSelect(wo)}
                      className={cn(
                        "w-full text-start rounded-md p-3 border border-transparent hover:border-primary/30 hover:bg-muted/40 transition-colors",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-medium text-primary">
                          {wo.id}
                        </span>
                        <div className="flex items-center gap-1">
                          {/* A TE that already produced a quotation is MARKED,
                              not hidden — it stays pickable, because a lab may
                              legitimately re-quote the same TE. */}
                          {quotationsByTe.get(wo.id)?.length ? (
                            <Badge
                              variant="secondary"
                              title={quotationsByTe
                                .get(wo.id)
                                ?.map((q) => q.id ?? q.draftNumber ?? "—")
                                .join(", ")}
                            >
                              {isRtl
                                ? ALREADY_QUOTED_LABELS.ar
                                : ALREADY_QUOTED_LABELS.en}
                            </Badge>
                          ) : null}
                          <StatusBadge status={wo.stage} />
                        </div>
                      </div>
                      <div className="mt-1 text-sm">
                        <span className="font-medium">{wo.clientName}</span>
                        <span className="text-muted-foreground">
                          {" "}
                          · {wo.sampleName}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {isRtl ? "تاريخ الطلب:" : "Requested:"}{" "}
                        {wo.requestedAt.split("T")[0]}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </ScrollArea>
          </div>
        ) : (
          // ===== Step 2: preview with prices =====
          <div className="flex-1 min-h-0 flex flex-col gap-3">
            <div className="rounded-md border bg-muted/30 p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs uppercase tracking-wide text-muted-foreground">
                  {isRtl ? "التقييم المحدد" : "Selected TE"}
                </span>
                <StatusBadge status={selectedTe.stage} />
              </div>
              <div className="mt-1 font-mono font-medium text-primary">
                {selectedTe.id}
              </div>
              <div className="mt-0.5">
                <span className="font-medium">{selectedTe.clientName}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {selectedTe.sampleName}
                </span>
              </div>
            </div>

            {/* The wrapper gives the ScrollArea below a definite height for
                `flex-1` to resolve against. Without it the ScrollArea
                collapses and the tests are clipped. */}
            <div className="flex-1 min-h-0 flex flex-col">
              <div className="text-xs uppercase tracking-wide text-muted-foreground mb-1">
                {isRtl
                  ? `الاختبارات للإضافة (${testNames.length})`
                  : `Tests to add (${testNames.length})`}
              </div>
              <ScrollArea className="flex-1 min-h-[200px] border rounded-md">
                <div className="p-2 space-y-1">
                  <TeTestRowsList
                    names={testNames}
                    loading={teRows.loading}
                    error={teRows.error}
                    isRtl={isRtl}
                    renderRow={(name, idx) => {
                      const price = lookupSpecPrice(name, specifications);
                      return (
                        <div
                          key={`${selectedTe.id}-${idx}-${name}`}
                          className="flex items-center justify-between gap-2 rounded-md p-2 border bg-background"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-primary/10 text-primary shrink-0">
                              <ClipboardList className="h-3.5 w-3.5" />
                            </span>
                            <span className="text-sm font-medium truncate">
                              {name}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 text-xs font-mono text-muted-foreground shrink-0">
                            <Coins className="h-3 w-3" />
                            {price > 0 ? SAR(price) : "—"}
                          </div>
                        </div>
                      );
                    }}
                  />
                </div>
              </ScrollArea>
            </div>
          </div>
        )}

        {/* `shrink-0` pins the footer so it can never be compressed by the
            flex column — the buttons are the thing the user most needs visible. */}
        <DialogFooter className="gap-2 pt-2 border-t shrink-0">
          {selectedTe ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setSelectedTe(null);
                  teRows.reset();
                }}
              >
                <ArrowLeft className="me-2 h-4 w-4" />
                {isRtl ? "رجوع" : "Back"}
              </Button>
              <Button variant="outline" onClick={onClose}>
                {isRtl ? "إلغاء" : "Cancel"}
              </Button>
              <Button
                onClick={handleConfirm}
                disabled={
                  !roleAllowed ||
                  teRows.loading ||
                  teRows.error !== null ||
                  testNames.length === 0
                }
              >
                <Check className="me-2 h-4 w-4" />
                {isRtl ? "تأكيد وإنشاء" : "Confirm & Create"}
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={onClose}>
              {isRtl ? "إلغاء" : "Cancel"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
