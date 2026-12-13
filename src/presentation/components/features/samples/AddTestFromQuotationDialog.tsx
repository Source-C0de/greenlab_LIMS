// =========================================================================
// AddTestFromQuotationDialog — copy a QUOTATION's tests onto a sample.
//
// Two-step UX:
//   1. Searchable list of ISSUED quotations. Click a row to pick one.
//   2. Preview of that quotation's test list, with the parameters resolved
//      from the TEST LIST catalogue.
//   3. Confirm appends them to the sample (existing tests untouched).
//
// WHY QUOTATIONS AND NOT TECHNICAL EVALUATIONS: a TE carries only the test
// NAMES (`WorkOrderTestRow.testRequired`), so copying one produced rows with
// no limits, no units and no references — the sample's test-list table
// rendered them as an empty "—" placeholder. The quotation is the same work
// seen from the commercial side, and the catalogue is the one place the
// PARAMETERS live, so the rows now carry real limits.
//
// WHY THE USER PICKS THE QUOTATION: there is no sample↔quotation link
// anywhere in the app — `Quotation` has no `sampleId` and `Sample` has no
// `quotationId` — so the app cannot find "the sample's own quotation". The
// quotations matching the sample's CLIENT are listed first as a convenience,
// but the choice stays with the user.
//
// Pure: emits the new Test[] to the parent via onAdd. The parent (sample
// detail page) is responsible for mutating samplesStore + notifying.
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
import { container } from "@/infrastructure/di/container";
import { isApiEnabled } from "@/infrastructure/api/api";
import { useTestListCatalogue } from "@/infrastructure/api/tanstack-queries";
import { testMasterData } from "@/infrastructure/mock/data/specifications";
import { quotationNumber } from "@/domain/quotation/model";
import type { Quotation } from "@/domain/quotation/model";
import type { Test } from "@/infrastructure/mock/data/samples";
import { useAppContext } from "@/presentation/providers/AppContext";
import { usePermissions } from "@/presentation/hooks/usePermissions";
import { toast } from "sonner";
import { Search, ClipboardList, ArrowLeft, Check, AlertTriangle } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { collapseDoubledName } from "@/shared/lib/doubled-name";
import {
  apiToCatalogueEntry,
  mockToCatalogueEntry,
  resolveQuotationTests,
  type CatalogueEntry,
} from "@/presentation/components/features/samples/quotation-test-rows";

interface AddTestFromQuotationDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /**
   * Receives the newly-built tests to be appended to the sample.
   *
   * It may be ASYNCHRONOUS: the parent writes them to the server and owns
   * the success or failure message. The dialog therefore does NOT announce
   * the outcome itself — it used to, and it fired the message BEFORE the
   * write was even attempted, so the screen claimed success while the list
   * stayed empty.
   *
   * The second argument is the SOURCE QUOTATION'S NUMBER (`QUO-2026-0001`),
   * so the parent's message can name where the rows came from.
   */
  onAdd: (tests: Test[], sourceQuotationNumber?: string) => void | Promise<void>;
  /** Used to mint unique test/parameter ids for the new rows. */
  sampleId: string;
  /**
   * The sample's client id — used only to SORT the list, putting the
   * quotations for this client first.
   */
  clientId?: string;
}

/**
 * The quotation statuses that can supply a test list.
 *
 * A DRAFT has no committed test list yet, and a REJECTED quotation was sent
 * back to the lab — neither is a source of committed work. `LIFECYCLE_STATUSES`
 * in the domain is the set of statuses a lifecycle ACTION applies to, which is
 * a different question, so the set is written here.
 */
const SOURCE_STATUSES = new Set<Quotation["status"]>(["issued", "reissued"]);

export function AddTestFromQuotationDialog({
  isOpen,
  onClose,
  onAdd,
  sampleId,
  clientId,
}: AddTestFromQuotationDialogProps) {
  const { language } = useAppContext();
  const isRtl = language === "ar";

  // The gate is now SERVER-RESOLVED: `tests.write` is read from the
  // signed-in user's permission set, so a tenant-defined role (a slug the
  // SPA has never heard of) that was granted the permission may copy tests
  // onto a sample, while a built-in role that was NOT granted it may not.
  const permissions = usePermissions();

  /**
   * Whether the server has ACTUALLY denied the permission.
   *
   * `isResolved` is false while the permission read is still pending (and in
   * mock mode, where the local seed decides instead). A pending read is not a
   * denial — treating it as one left the Confirm button disabled with no
   * stated reason. The notice is shown only once the server has answered.
   */
  const permissionDenied = permissions.isResolved && !permissions.has("tests.write");

  const apiMode = isApiEnabled();
  const testListQuery = useTestListCatalogue();

  // Step 1: search & pick a quotation.
  const [search, setSearch] = useState("");
  const [selectedQuotation, setSelectedQuotation] = useState<Quotation | null>(
    null,
  );

  /**
   * Whether the write is in flight.
   *
   * The Confirm button is disabled while it is, so a second click cannot
   * post the same tests twice.
   */
  const [isSaving, setIsSaving] = useState(false);

  // Keep the list live (e.g. after a quotation is issued elsewhere).
  // The list comes through the `QuotationRepository` port, so this dialog
  // works the same in mock mode and API mode.
  const [rows, setRows] = useState<readonly Quotation[]>([]);

  const reload = useCallback(async (): Promise<void> => {
    const result = await container.quotations.list({ limit: 200, offset: 0 });
    if (result.ok) {
      setRows(result.value.items);
    }
  }, []);

  // Reset every time the dialog re-opens.
  useEffect(() => {
    if (isOpen) {
      setSearch("");
      setSelectedQuotation(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      void reload();
    }
  }, [isOpen, reload]);

  /**
   * The quotations that can supply a test list: an ISSUED one, with lines.
   *
   * A quotation with no line items would produce no rows, so it is not
   * offered.
   */
  const sourceQuotations = useMemo(
    () =>
      rows.filter(
        (q) => SOURCE_STATUSES.has(q.status) && q.lineItems.length > 0,
      ),
    [rows],
  );

  /**
   * The list, CLIENT-MATCHED FIRST.
   *
   * A sort, NOT a filter — there is no reliable link between a sample and a
   * quotation, so the user must still be able to pick any quotation.
   */
  const sortedQuotations = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? sourceQuotations.filter((item) => {
          const number = quotationNumber(item).toLowerCase();
          const client = (
            item.clientSnapshot.nameEn ??
            item.clientSnapshot.nameAr ??
            ""
          ).toLowerCase();
          return number.includes(q) || client.includes(q);
        })
      : sourceQuotations;

    return [...filtered].sort((a, b) => {
      const aMatch = clientId && a.clientId === clientId ? 0 : 1;
      const bMatch = clientId && b.clientId === clientId ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      // Newest first within each group.
      return a.issueDate < b.issueDate ? 1 : -1;
    });
  }, [sourceQuotations, search, clientId]);

  /**
   * The TEST LIST catalogue, normalised to the shape the resolver reads.
   *
   * Mock mode: the local seed collection, whose tests nest their parameters
   * in `parameterDetails`. API mode: the flat catalogue, one parameter per
   * row.
   */
  const catalogue = useMemo<CatalogueEntry[]>(() => {
    if (apiMode) {
      return (testListQuery.data ?? []).map(apiToCatalogueEntry);
    }
    return testMasterData.map(mockToCatalogueEntry);
  }, [apiMode, testListQuery.data]);

  const catalogueLoading = apiMode && testListQuery.isLoading;

  /**
   * Whether the catalogue failed to load.
   *
   * A failed catalogue does NOT block the copy — the rows are still worth
   * adding with their names, and the `unresolved` flag marks them as having
   * no limits. It only has to be VISIBLE, because a row with a silently
   * missing limit reads as a complete row.
   */
  const catalogueError = apiMode ? testListQuery.error : null;

  /**
   * The rows that will be added, resolved against the catalogue.
   *
   * Computed once per selected quotation, and used by BOTH the preview and
   * the confirm — so what the user sees is exactly what lands.
   */
  const resolved = useMemo(() => {
    if (!selectedQuotation) return [];
    return resolveQuotationTests(
      selectedQuotation,
      catalogue,
      sampleId,
      new Date().toISOString(),
    );
  }, [selectedQuotation, catalogue, sampleId]);

  const handleConfirm = async () => {
    if (!selectedQuotation) return;
    if (resolved.length === 0) {
      toast.error(
        isRtl
          ? "لا توجد اختبارات في عرض السعر هذا"
          : "This quotation has no tests to add.",
      );
      return;
    }
    // Defence in depth: the button is already disabled for a denied role,
    // but the action is refused here too if it is somehow invoked.
    if (!permissions.has("tests.write")) {
      toast.error(isRtl ? "غير مصرح" : "Not authorized");
      return;
    }
    // The WRITE is the parent's job, and the parent owns the outcome
    // message — so the dialog waits for the write and stays disabled while
    // it is in flight. It used to announce "Added N tests from QUO-…"
    // BEFORE the write was attempted, which is how a silent failure read as
    // a success.
    setIsSaving(true);
    try {
      await onAdd(
        resolved.map((r) => r.test),
        quotationNumber(selectedQuotation),
      );
    } finally {
      setIsSaving(false);
    }
  };

  const selectedNumber = selectedQuotation
    ? quotationNumber(selectedQuotation)
    : "";

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-primary" />
            {isRtl
              ? "إضافة اختبار من عرض السعر"
              : "Add Test from Quotation"}
          </DialogTitle>
          <DialogDescription>
            {isRtl
              ? "اختر عرض سعر لنسخ اختباراته وحدودها إلى هذه العينة."
              : "Pick a quotation to copy its tests and limits onto this sample."}
          </DialogDescription>
        </DialogHeader>

        {!selectedQuotation ? (
          // ===== Step 1: searchable quotation list =====
          <div className="space-y-3">
            <div className="relative">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  isRtl
                    ? "ابحث برقم عرض السعر أو اسم العميل"
                    : "Search by quotation number or client"
                }
                className="ps-9"
                autoFocus
              />
            </div>

            <ScrollArea className="h-[320px] border rounded-md">
              <div className="p-2 space-y-1">
                {sortedQuotations.length === 0 ? (
                  <div className="text-center text-sm text-muted-foreground py-6 px-2">
                    {isRtl
                      ? "لا توجد عروض أسعار صادرة بعد. أصدر عرض سعر أولاً."
                      : "No issued quotations yet. Issue a quotation first."}
                  </div>
                ) : (
                  sortedQuotations.map((item) => {
                    const isClientMatch = !!clientId && item.clientId === clientId;
                    return (
                      <button
                        key={quotationNumber(item)}
                        type="button"
                        onClick={() => setSelectedQuotation(item)}
                        className={cn(
                          "w-full text-start rounded-md p-3 border border-transparent hover:border-primary/30 hover:bg-muted/40 transition-colors",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-medium text-primary">
                            {quotationNumber(item)}
                          </span>
                          <StatusBadge status={item.status} />
                        </div>
                        <div className="mt-1 text-sm">
                          <span className="font-medium">
                            {isRtl
                              ? item.clientSnapshot.nameAr ||
                                item.clientSnapshot.nameEn
                              : item.clientSnapshot.nameEn ||
                                item.clientSnapshot.nameAr}
                          </span>
                          <span className="text-muted-foreground">
                            {" "}
                            ·{" "}
                            {isRtl
                              ? `${item.lineItems.length} اختبار`
                              : `${item.lineItems.length} test${item.lineItems.length === 1 ? "" : "s"}`}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {isRtl ? "تاريخ الإصدار:" : "Issued:"}{" "}
                          {item.issueDate}
                          {isClientMatch && (
                            <span className="ms-2 text-primary">
                              {isRtl ? "• لنفس العميل" : "• Same client"}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </ScrollArea>
          </div>
        ) : (
          // ===== Step 2: preview of the resolved test list =====
          <div className="space-y-3">
            <div className="rounded-md border bg-muted/30 p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs uppercase tracking-wide text-muted-foreground">
                  {isRtl ? "عرض السعر المحدد" : "Selected quotation"}
                </span>
                <StatusBadge status={selectedQuotation.status} />
              </div>
              <div className="mt-1 font-mono font-medium text-primary">
                {selectedNumber}
              </div>
              <div className="mt-0.5">
                <span className="font-medium">
                  {isRtl
                    ? selectedQuotation.clientSnapshot.nameAr ||
                      selectedQuotation.clientSnapshot.nameEn
                    : selectedQuotation.clientSnapshot.nameEn ||
                      selectedQuotation.clientSnapshot.nameAr}
                </span>
              </div>
            </div>

            <div>
              <div className="text-xs uppercase tracking-wide text-muted-foreground mb-1">
                {isRtl
                  ? `الاختبارات للإضافة (${resolved.length})`
                  : `Tests to add (${resolved.length})`}
              </div>

              {/* A denied permission, stated plainly. The Confirm button is
                  disabled below for exactly this reason, so the reason has to
                  be on screen — a disabled button with no explanation is a
                  dead end. */}
              {permissionDenied && (
                <div
                  className="mb-2 flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-400"
                  role="status"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    {isRtl
                      ? "ليس لديك إذن لإضافة الاختبارات. يرجى الاتصال بالمسؤول."
                      : "You do not have permission to add tests. Please contact an administrator."}
                  </span>
                </div>
              )}

              {/* A failed catalogue does not block the copy — the rows are
                  still added with their names — but the missing limits must
                  be explained, or a limit-less row reads as a complete one. */}
              {catalogueError && (
                <div
                  className="mb-2 flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-400"
                  role="status"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    {isRtl
                      ? "تعذر تحميل قائمة الاختبارات، لذا لا تحتوي هذه الاختبارات على حدود."
                      : "The test list could not be loaded, so these rows have no limits."}
                  </span>
                </div>
              )}

              <ScrollArea className="h-[260px] border rounded-md">
                <div className="p-2 space-y-1">
                  {catalogueLoading ? (
                    <div className="text-center text-sm text-muted-foreground py-6">
                      {isRtl ? "جارٍ التحميل…" : "Loading…"}
                    </div>
                  ) : (
                    resolved.map(({ test, unresolved }) => (
                      <div
                        key={test.id}
                        className="rounded-md p-2 border bg-background"
                      >
                        <div className="flex items-center gap-2">
                          <BeakerSmall />
                          {/* Normalised: a few catalogue rows were seeded with
                              the name stored twice in one cell. */}
                          <span className="text-sm font-medium break-words">
                            {collapseDoubledName(test.name)}
                          </span>
                          {unresolved && (
                            <span
                              className="ms-auto inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-500"
                              title={
                                isRtl
                                  ? "لم يُعثر على هذا الاختبار في قائمة الاختبارات، لذا لا توجد حدود"
                                  : "Not found in the test list, so it has no limits"
                              }
                            >
                              <AlertTriangle className="h-3 w-3" />
                              {isRtl ? "بدون حدود" : "No limits"}
                            </span>
                          )}
                        </div>
                        {test.parameters.length > 0 && (
                          <ul className="mt-1 space-y-0.5 ps-8">
                            {test.parameters.map((p) => (
                              <li
                                key={p.id}
                                className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground"
                              >
                                <span className="text-foreground/80">{p.name}</span>
                                {p.min !== null && (
                                  <span>
                                    {isRtl ? "من" : "≥"} {p.min}
                                  </span>
                                )}
                                {p.max !== null && (
                                  <span>
                                    {isRtl ? "إلى" : "≤"} {p.max}
                                  </span>
                                )}
                                {p.target !== null && p.target !== undefined && (
                                  <span>= {String(p.target)}</span>
                                )}
                                {p.reference && <span>{p.reference}</span>}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </ScrollArea>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 pt-2 border-t">
          {selectedQuotation ? (
            <>
              <Button
                variant="outline"
                onClick={() => setSelectedQuotation(null)}
              >
                <ArrowLeft className="me-2 h-4 w-4" />
                {isRtl ? "رجوع" : "Back"}
              </Button>
              <Button
                variant="outline"
                onClick={onClose}
              >
                {isRtl ? "إلغاء" : "Cancel"}
              </Button>
              <Button
                onClick={() => void handleConfirm()}
                disabled={
                  permissionDenied ||
                  catalogueLoading ||
                  isSaving ||
                  resolved.length === 0
                }
              >
                <Check className="me-2 h-4 w-4" />
                {isRtl ? "تأكيد الإضافة" : "Confirm Add"}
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

// Tiny presentational icon to keep the preview row visually consistent
// with the existing TestTable rows.
function BeakerSmall() {
  return (
    <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-primary/10 text-primary">
      <ClipboardList className="h-3.5 w-3.5" />
    </span>
  );
}
