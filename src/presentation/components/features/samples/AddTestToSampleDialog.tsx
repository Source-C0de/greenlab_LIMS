import { useEffect, useMemo, useState } from "react";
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
import { Label } from "@/shared/ui/label";
import { Badge } from "@/shared/ui/badge";
import { Checkbox } from "@/shared/ui/checkbox";
import { ScrollArea } from "@/shared/ui/scroll-area";
import { testMasterData } from "@/infrastructure/mock/data/specifications";
import { isApiEnabled } from "@/infrastructure/api/api";
import { useTestListCatalogue } from "@/infrastructure/api/tanstack-queries";
import { useAppContext } from "@/presentation/providers/AppContext";
import { useAnalysts, type Analyst } from "@/presentation/hooks/useAnalysts";
import {
  Beaker,
  Check,
  ChevronDown,
  ChevronRight,
  Search,
  UserCircle,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/shared/lib/utils";
import type { Test } from "@/infrastructure/mock/data/samples";
// The catalogue normalisation and the parameter builder are shared with the
// quotation-derived rows, so both dialogs build identical test rows from
// identical catalogue data.
import {
  apiToCatalogueEntry,
  mockToCatalogueEntry,
  parametersFor,
  type CatalogueEntry,
} from "@/presentation/components/features/samples/quotation-test-rows";
import { pickerRowMatches } from "@/presentation/components/features/quotations/test-picker-rows";

// Shape of a test once added to a sample. Mirrors the canonical `Test`
// type from `mock-data/samples` so the row fits straight into TestTable
// and the approval pipeline (TestReviewDrawer / currentStage / roleForStage)
// keeps working without any patching on the consumer side.
export type NewSampleTest = Test;

interface AddTestToSampleDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Receives an array of tests to be appended to the sample's tests. */
  onAdd: (tests: NewSampleTest[]) => void;
  /** Sample ID, used to compose unique test IDs. */
  sampleId: string;
}

const newTestId = (sampleId: string, entryId: string) =>
  `${sampleId}-T-${entryId}-${Math.floor(Math.random() * 1000)
    .toString(36)
    .padStart(2, "0")}`;

/**
 * The `Test.category` the drawer renders.
 *
 * The mock classifies on its own `methodType`, which is preserved here. An
 * API row has no method-type column at all, so the classification falls back
 * to the catalogue's spec tag (`WATER`, `FOOD`, `MICRO`, …) — the only
 * grouping the real catalogue carries. Without a fallback the field would
 * render empty for every real row.
 */
function categoryFor(entry: CatalogueEntry): string {
  const m = entry.methodType;
  if (m.includes("Micro")) return "Microbiology";
  if (m.includes("Electro") || m.includes("Titration") || m.includes("Gravimetric"))
    return "Chemical";
  if (m) return "Physical";
  return entry.row.specTag || "General";
}

export function AddTestToSampleDialog({
  isOpen,
  onClose,
  onAdd,
  sampleId,
}: AddTestToSampleDialogProps) {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const api = isApiEnabled();

  // The REAL test catalogue in API mode — `GET /api/v1/test-list`. Mock mode
  // keeps the seeded `testMasterData`, which is the only catalogue the
  // mock corpus has.
  //
  // This used to read `testMasterData` unconditionally, so in API mode the
  // picker offered 13 hardcoded tests that do not exist on the tenant and
  // never the real catalogue — the reported "shows mock data" defect.
  const catalogueQuery = useTestListCatalogue();

  const catalogue = useMemo<readonly CatalogueEntry[]>(() => {
    if (!api) return testMasterData.map(mockToCatalogueEntry);
    return (catalogueQuery.data ?? []).map(apiToCatalogueEntry);
  }, [api, catalogueQuery.data]);

  // Step 1: analysts — a test may need more than one (a microbiologist
  // plus a chemist). The list order is the PICK order, so the first entry
  // is the PRIMARY analyst.
  const [selectedAnalysts, setSelectedAnalysts] = useState<Analyst[]>([]);
  // Step 2: tests
  const [search, setSearch] = useState("");
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [isAnalystPickerOpen, setIsAnalystPickerOpen] = useState(false);
  const [analystSearch, setAnalystSearch] = useState("");

  // The real lab-side staff — analysts, lab managers and reviewers.
  const { analysts } = useAnalysts();

  // Reset state every time the dialog re-opens.
  useEffect(() => {
    if (isOpen) {
      setSelectedAnalysts([]);
      setSearch("");
      setSelectedTestIds([]);
      setExpanded({});
      setIsAnalystPickerOpen(false);
      setAnalystSearch("");
    }
  }, [isOpen]);

  // The analyst picker filters CLIENT-SIDE, on purpose: the backend's `q`
  // searches `full_name`, `email` and `username` but NOT `full_name_ar`
  // (`backend/app/domains/users/service_admin.py:151-155`), so an Arabic
  // search sent to the server would silently match nothing.
  const filteredAnalysts = useMemo(() => {
    const q = analystSearch.trim().toLowerCase();
    if (!q) return analysts;
    return analysts.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.nameAr.includes(analystSearch.trim()) ||
        a.email.toLowerCase().includes(q)
    );
  }, [analysts, analystSearch]);

  const toggleAnalyst = (analyst: Analyst) => {
    setSelectedAnalysts((prev) =>
      prev.some((a) => a.id === analyst.id)
        ? prev.filter((a) => a.id !== analyst.id)
        : [...prev, analyst]
    );
  };

  const filteredTests = useMemo(
    () => catalogue.filter((entry) => pickerRowMatches(entry.row, search)),
    [catalogue, search]
  );

  const toggleTest = (id: string) => {
    setSelectedTestIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleConfirm = () => {
    if (selectedTestIds.length === 0) {
      toast.error(isRtl ? "يرجى اختيار اختبار واحد على الأقل" : "Please select at least one test");
      return;
    }
    if (selectedAnalysts.length === 0) {
      toast.error(
        isRtl
          ? "يرجى تعيين محلل واحد على الأقل"
          : "Please select at least one analyst"
      );
      return;
    }

    // The FIRST pick is the primary analyst. `assignedTo` is a user-ID
    // (it is compared against a user id by `useMySubmittedTests` and
    // `useApprovalQueue`), so the id goes there — never the display name.
    const primary = selectedAnalysts[0];
    const assignedAnalysts = selectedAnalysts.map((a) => ({
      id: a.id,
      name: a.name,
      nameAr: a.nameAr,
      email: a.email,
    }));

    const now = new Date().toISOString();
    const newTests: NewSampleTest[] = selectedTestIds
      .map((id) => catalogue.find((entry) => entry.row.id === id))
      .filter((entry): entry is CatalogueEntry => entry !== undefined)
      .map((entry) => ({
        // Sample-test IDs are unique per sample, prefix with the sample id.
        id: newTestId(sampleId, entry.row.id),
        sampleId,
        name: entry.row.name,
        // The category the drawer shows. The mock classifies on its own
        // `methodType`; an API row has no such column, so its spec tag
        // (`WATER`, `FOOD`, `MICRO`, …) is the only classification it
        // carries. Falling back to the tag keeps the field populated in
        // both modes instead of rendering blank.
        category: categoryFor(entry),
        // The API catalogue carries no method column — its `reference` is the
        // standard the test follows, which is the closest thing it has. The
        // mock keeps its own method type.
        method: entry.methodType || entry.row.reference,
        assignedTo: primary.id,
        assignedAnalysts,
        // A freshly-added test sits at the "changes_requested" terminal so
        // `currentStage(test)` returns null — analyst is still collecting
        // results. The approval chain becomes active once the analyst
        // submits the test for review from TestDrawer.
        reviewStatus: "pending",
        parameters: parametersFor(entry),
        reviewHistory: [],
        approvals: {
          lab_supervisor: null,
          tech_manager: null,
          qa: null,
        },
        createdAt: now,
        updatedAt: now,
      }));

    // A row that vanished from the catalogue between render and confirm would
    // silently shrink the batch, so an empty result is reported rather than
    // reported as a success.
    if (newTests.length === 0) {
      toast.error(
        isRtl
          ? "لم يعد الاختبار المحدد متاحًا"
          : "The selected test is no longer available"
      );
      return;
    }

    onAdd(newTests);
    toast.success(
      isRtl
        ? `تم إضافة ${newTests.length} اختبار`
        : `${newTests.length} test${newTests.length > 1 ? "s" : ""} added`
    );
    onClose();
  };

  return (
    <>
      <Dialog open={isOpen} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-[760px] max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Beaker className="h-5 w-5 text-primary" />
              {isRtl ? "إضافة اختبار" : "Add Test"}
            </DialogTitle>
            <DialogDescription>
              {isRtl
                ? "اختر المحللين، ثم اختر الاختبارات التي تريد إضافتها إلى هذه العينة."
                : "Choose the analysts, then pick the tests to add to this sample."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-2 flex-shrink-0">
            {/* Step 1: Analysts */}
            <div className="grid gap-2">
              <Label className="flex items-center gap-2">
                <UserCircle className="h-4 w-4 text-muted-foreground" />
                {isRtl ? "المحللون" : "Analysts"}
                <span className="text-destructive">*</span>
                {selectedAnalysts.length > 0 && (
                  <span className="text-[10px] text-muted-foreground">
                    ({selectedAnalysts.length} {isRtl ? "محدد" : "selected"})
                  </span>
                )}
              </Label>
              <Button
                type="button"
                variant="outline"
                className="justify-start font-normal h-auto min-h-9 py-1.5"
                onClick={() => setIsAnalystPickerOpen(true)}
              >
                {selectedAnalysts.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedAnalysts.map((a, index) => (
                      <div key={a.id} className="flex items-center gap-1.5">
                        <div className="h-6 w-6 rounded-full bg-primary/10 flex items-center justify-center text-primary text-[10px] font-bold">
                          {a.name.charAt(0).toUpperCase()}
                        </div>
                        <span className="font-medium text-sm">
                          {isRtl ? a.nameAr || a.name : a.name}
                        </span>
                        {index === 0 && (
                          <Badge variant="secondary" className="text-[9px] h-4">
                            {isRtl ? "رئيسي" : "Primary"}
                          </Badge>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <span className="text-muted-foreground">
                    {isRtl ? "اختر المحللين..." : "Pick analysts..."}
                  </span>
                )}
              </Button>
            </div>
          </div>

          {/* Step 2: Test list */}
          <div className="grid gap-2 flex-1 min-h-0">
            <div className="flex items-center justify-between">
              <Label>
                {isRtl ? "قائمة الاختبارات" : "Test List"}
                {selectedTestIds.length > 0 && (
                  <span className="ms-2 text-[10px] text-muted-foreground">
                    ({selectedTestIds.length} {isRtl ? "محدد" : "selected"})
                  </span>
                )}
              </Label>
              <div className="relative w-56">
                <Search
                  className={`absolute h-3.5 w-3.5 text-muted-foreground top-1/2 -translate-y-1/2 ${
                    isRtl ? "right-2.5" : "left-2.5"
                  }`}
                />
                <Input
                  placeholder={
                    isRtl ? "البحث في الاختبارات..." : "Search tests..."
                  }
                  className={`h-8 ${isRtl ? "pr-8" : "pl-8"}`}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>

            <ScrollArea className="h-[260px] border rounded-md">
              <div className="divide-y">
                {api && catalogueQuery.isLoading ? (
                  <div className="px-3 py-8 text-center text-sm text-muted-foreground">
                    {isRtl ? "جارٍ تحميل الاختبارات..." : "Loading tests..."}
                  </div>
                ) : filteredTests.length === 0 ? (
                  <div className="px-3 py-8 text-center text-sm text-muted-foreground">
                    {isRtl ? "لا توجد اختبارات" : "No tests found"}
                  </div>
                ) : (
                  filteredTests.map((entry) => {
                    const { row } = entry;
                    const checked = selectedTestIds.includes(row.id);
                    const isOpen = expanded[row.id];
                    const params = isOpen ? parametersFor(entry) : [];
                    return (
                      <div
                        key={row.id}
                        className={cn("px-3 py-2", checked && "bg-primary/5")}
                      >
                        <div className="flex items-center gap-3">
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleTest(row.id)}
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium truncate">
                                {row.name}
                              </span>
                              <span className="text-[10px] font-mono text-muted-foreground">
                                {row.code}
                              </span>
                              {row.specTag ? (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] font-mono"
                                >
                                  {row.specTag}
                                </Badge>
                              ) : (
                                <Badge
                                  variant="secondary"
                                  className="text-[9px]"
                                >
                                  {isRtl ? "بدون مواصفة" : "No spec"}
                                </Badge>
                              )}
                            </div>
                            <div className="text-[10px] text-muted-foreground mt-0.5">
                              {row.parameter}
                              {row.reference && ` · ${row.reference}`}
                              {row.limitRange && ` · ${row.limitRange}`}
                            </div>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2"
                            onClick={() =>
                              setExpanded((prev) => ({
                                ...prev,
                                [row.id]: !prev[row.id],
                              }))
                            }
                          >
                            {isOpen ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                            <span className="ms-1 text-[10px]">
                              {isRtl ? "المعلمات" : "Parameters"}
                              {params.length > 0 && ` (${params.length})`}
                            </span>
                          </Button>
                        </div>
                        {isOpen && (
                          <div className="mt-2 ms-7 p-2 border rounded-md bg-muted/30">
                            {params.length === 0 ? (
                              <p className="text-[10px] text-muted-foreground italic text-center py-2">
                                {isRtl
                                  ? "لا توجد معلمات لهذا الاختبار"
                                  : "No parameters defined for this test"}
                              </p>
                            ) : (
                              <div className="space-y-1">
                                {params.map((p) => (
                                  <div
                                    key={p.id}
                                    className="flex items-center justify-between text-[11px] py-1 px-2 rounded hover:bg-background"
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="font-medium">{p.name}</span>
                                      {p.unit && (
                                        <span className="text-muted-foreground font-mono">
                                          ({p.unit})
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2 text-muted-foreground font-mono shrink-0">
                                      {p.limitType === "Pass / Fail" ||
                                      p.limitType === "Not Detected" ||
                                      p.limitType === "Text" ? (
                                        <span>{String(p.target ?? p.limitType)}</span>
                                      ) : p.min !== null || p.max !== null ? (
                                        <span>
                                          {p.min !== null && p.max !== null
                                            ? `${p.min} - ${p.max}`
                                            : p.min !== null
                                            ? `≥ ${p.min}`
                                            : `≤ ${p.max}`}
                                        </span>
                                      ) : (
                                        <span>—</span>
                                      )}
                                      <Badge
                                        variant="secondary"
                                        className="text-[9px] h-4"
                                      >
                                        {p.limitType}
                                      </Badge>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </ScrollArea>
          </div>

          <DialogFooter className="gap-2 pt-2 border-t">
            <Button variant="outline" onClick={onClose}>
              {isRtl ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={handleConfirm}
              disabled={
                selectedAnalysts.length === 0 || selectedTestIds.length === 0
              }
            >
              <Check className="mr-2 h-4 w-4" />
              {isRtl
                ? `إضافة ${selectedTestIds.length || ""} اختبار`.trim()
                : `Add ${selectedTestIds.length || ""} Test${selectedTestIds.length === 1 ? "" : "s"}`.trim()}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* The multi-select analyst picker */}
      <Dialog
        open={isAnalystPickerOpen}
        onOpenChange={(o) => !o && setIsAnalystPickerOpen(false)}
      >
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>
              {isRtl ? "اختر المحللين" : "Select Analysts"}
            </DialogTitle>
            <DialogDescription>
              {isRtl
                ? "يمكن تعيين أكثر من محلل. أول محلل تم اختياره هو المحلل الرئيسي."
                : "A test may need more than one analyst. The first one you pick is the primary."}
            </DialogDescription>
          </DialogHeader>

          <div className="relative">
            <Search
              className={`absolute h-3.5 w-3.5 text-muted-foreground top-1/2 -translate-y-1/2 ${
                isRtl ? "right-3" : "left-3"
              }`}
            />
            <Input
              placeholder={
                isRtl ? "البحث عن محلل..." : "Search analysts..."
              }
              className={`h-9 ${isRtl ? "pr-9" : "pl-9"}`}
              value={analystSearch}
              onChange={(e) => setAnalystSearch(e.target.value)}
            />
          </div>

          <ScrollArea className="h-[300px] border rounded-md p-2">
            <div className="space-y-1">
              {filteredAnalysts.length === 0 ? (
                <div className="py-8 text-center text-muted-foreground text-sm">
                  {isRtl ? "لا يوجد نتائج" : "No results found"}
                </div>
              ) : (
                filteredAnalysts.map((a) => {
                  const selectedIndex = selectedAnalysts.findIndex(
                    (s) => s.id === a.id
                  );
                  const selected = selectedIndex !== -1;
                  return (
                    <div
                      key={a.id}
                      data-testid={`analyst-option-${a.id}`}
                      aria-selected={selected}
                      className={cn(
                        "flex items-center justify-between gap-3 p-3 rounded-md cursor-pointer hover:bg-muted transition-colors",
                        selected && "bg-primary/5 border border-primary/20"
                      )}
                      onClick={() => toggleAnalyst(a)}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Checkbox
                          checked={selected}
                          onCheckedChange={() => toggleAnalyst(a)}
                          onClick={(e) => e.stopPropagation()}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">
                            {isRtl ? a.nameAr || a.name : a.name}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">
                            {a.positionTitle ?? a.role}
                          </p>
                        </div>
                      </div>
                      {selected && (
                        <Badge variant="secondary" className="text-[9px] h-4 shrink-0">
                          {selectedIndex === 0
                            ? isRtl
                              ? "رئيسي"
                              : "Primary"
                            : isRtl
                            ? "مساعد"
                            : "Support"}
                        </Badge>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </ScrollArea>
          <DialogFooter className="gap-2">
            {selectedAnalysts.length > 0 && (
              <Button
                variant="ghost"
                onClick={() => setSelectedAnalysts([])}
              >
                {isRtl ? "مسح الكل" : "Clear all"}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => setIsAnalystPickerOpen(false)}
            >
              {isRtl ? "إغلاق" : "Close"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
