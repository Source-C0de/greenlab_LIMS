import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { Link, useParams } from "wouter";
import { Info } from "lucide-react";
import { SampleHeader } from "@/presentation/components/features/samples/SampleHeader";
import { SampleTabs } from "@/presentation/components/features/samples/SampleTabs";
import { TestDrawer } from "@/presentation/components/features/tests/TestDrawer";
import { TestReviewDrawer } from "@/presentation/components/features/approvals/TestReviewDrawer";
import { AssignAnalystDialog } from "@/presentation/components/features/samples/AssignAnalystDialog";
import { EditTestParameterDialog } from "@/presentation/components/features/samples/EditTestParameterDialog";
import { useAppContext } from "@/presentation/providers/AppContext";
import type { Analyst } from "@/presentation/hooks/useAnalysts";
import {
  getStoreSnapshot,
  subscribe,
} from "@/infrastructure/mock/repositories/sampleStore";
import { container } from "@/infrastructure/di/container";
import { currentStage, roleForStage } from "@/infrastructure/mock/data/samples";
import { toast } from "sonner";
import type { Test } from "@/infrastructure/mock/data/samples";
import type { Sample } from "@/domain/sample/model";
import type { ReceivingSample } from "@/domain/sample/ports";

export default function SampleDetail() {
  // Sample IDs contain slashes (e.g. "FD/2024/0001"), so wouter's `:id`
  // would not match. The route is registered as `/samples/*`, and the
  // splat is exposed under the literal key `"*"` by wouter/regexparam.
  const params = useParams<{ "*": string }>();
  const id = (params["*"] ?? "").replace(/\/$/, "");
  const { language, currentRole } = useAppContext();
  const isRtl = language === "ar";

  // Reissue lineage: if the current id ends in -R\d+, this sample is a
  // reissued copy of `<base>`. Expose the base so the banner can link
  // back to the source. Handles ids containing `/` (e.g. FD/2024/0001-R1).
  const reissueMatch = /^(.+)-R(\d+)$/.exec(id ?? "");
  const sourceId = reissueMatch?.[1];

  // Supplementary lineage: parallel to reissue but with -S\d+ suffix.
  // The new sample's status is "Supplementary" and the user is expected
  // to add additional tests/parameters via the existing "Add Test" flow.
  const supplementaryMatch = /^(.+)-S(\d+)$/.exec(id ?? "");
  const supplementarySourceId = supplementaryMatch?.[1];

  // Keep this page in sync with the approval store so any decision made from
  // the TestReviewDrawer (or any other source) is reflected immediately.
  const storeTick = useSyncExternalStore(subscribe, getStoreSnapshot, getStoreSnapshot);

  // Load through BOTH sample ports, and merge them.
  //
  //   - `container.samples` (WIDE, mock-only) carries `tests[]`,
  //     `assignedAnalyst`, `completedDate` and the reissue/supplementary
  //     lineage. The backend cannot serve it: `SampleOut` has no test list.
  //   - `container.sampleReceiving` (NARROW, HTTP-backed) carries the real
  //     reception fields — status, priority, type, product, batch, dates.
  //
  // Neither alone renders this page for a real sample: the mock port has no
  // such row ("not found"), and the reception port has no tests to show. So
  // both are loaded and the reception fields win where they overlap.
  //
  // `settled` gates the "not found" state — it is only true once BOTH ports
  // have answered AND neither produced a sample. Deciding "not found" on the
  // first response would flash the error for a sample the other port knows.
  //
  // Each port settles independently: the page renders as soon as ONE of them
  // produces the sample, so a slow port cannot hold the real data hostage.
  //
  // NOTE ON THE OLD FALLBACK: this used to end in `?? mockSamples[0]`, so a
  // typo'd or stale sample id rendered the *first* sample in the corpus with
  // no indication anything was wrong. It now renders an explicit
  // "not found" state instead — silently showing unrelated laboratory data is
  // worse than showing an error.
  const [sample, setSample] = useState<Sample | null>(null);
  const [reception, setReception] = useState<ReceivingSample | null>(null);
  const [wideSettled, setWideSettled] = useState(false);
  const [narrowSettled, setNarrowSettled] = useState(false);

  // The sample's TEST LIST, read from its own port.
  //
  // WHY A SEPARATE LOAD: the test list has its own endpoints and its own
  // permission, so it is NOT a field of either sample port. The wide mock
  // port carries `tests[]` only for the mock corpus — a REAL sample (the
  // ones the list page shows) has no wide row at all, so its test list has
  // to come from `container.sampleTests`.
  const [tests, setTests] = useState<Test[]>([]);

  useEffect(() => {
    let cancelled = false;
    // Clear the previous id's rows, so a re-fetch never shows the old
    // sample's data under the new sample's heading.
    setSample(null);
    setReception(null);
    setWideSettled(false);
    setNarrowSettled(false);
    setTests([]);

    void container.samples.get(id ?? "").then((result) => {
      if (cancelled) return;
      setSample(result.ok ? result.value : null);
      setWideSettled(true);
    });

    void container.sampleReceiving.get(id ?? "").then((result) => {
      if (cancelled) return;
      setReception(result.ok ? result.value : null);
      setNarrowSettled(true);
    });

    void container.sampleTests.list(id ?? "").then((result) => {
      if (cancelled) return;
      setTests(result.ok ? result.value : []);
    });

    return () => {
      cancelled = true;
    };
  }, [id, storeTick]);

  /** True once both ports have answered and neither found the sample. */
  const settled = wideSettled && narrowSettled;

  /**
   * The test list the page renders.
   *
   * THE PRECEDENCE RULE: the port's rows win whenever there are any; the
   * mock's own `tests[]` is the fallback for a sample the port does not
   * know.
   *
   * WHY: the port is the real source — it is what the backend serves and
   * what a reload brings back. The mock's `tests[]` is the mock corpus'
   * richer WORKFLOW record (the approval chain), which the backend has no
   * column for. So a real sample reads its list from the port, and a mock
   * sample — which the port also serves, from the same store — keeps its
   * seeded rows and its approval state.
   */
  const effectiveTests: Test[] =
    tests.length > 0 || !sample ? tests : sample.tests;

  /**
   * The merged sample — the real reception fields over the mock workflow data.
   *
   * Reception wins on every field it carries, because it is the real one.
   * The mock port contributes only what the backend has no equivalent for:
   * the assigned analyst and the completion date.
   */
  const merged: Sample | null = useMemo(() => {
    if (!sample && !reception) return null;

    if (!sample) {
      // A real backend sample: no analyst yet.
      return {
        id: reception!.id,
        clientId: reception!.clientId,
        clientName: reception!.clientName,
        sampleType: reception!.sampleTypeName,
        description: reception!.description,
        status: reception!.status,
        assignedAnalyst: null,
        receivedDate: reception!.receivedDate,
        completedDate: null,
        priority: reception!.priority,
        tests: effectiveTests,
        sampleName: reception!.productName,
        batchNumber: reception!.batchNo,
        mfgDate: reception!.mfgDate,
        expiryDate: reception!.expiryDate,
        referenceNo: reception!.referenceNo,
        storageCondition: reception!.storageCondition,
        productQty: reception!.productQty,
      };
    }

    if (!reception) return { ...sample, tests: effectiveTests };

    return {
      ...sample,
      status: reception.status || sample.status,
      priority: reception.priority ?? sample.priority,
      receivedDate: reception.receivedDate || sample.receivedDate,
      sampleType: reception.sampleTypeName || sample.sampleType,
      description: reception.description || sample.description,
      clientName: reception.clientName || sample.clientName,
      sampleName: reception.productName || sample.sampleName,
      batchNumber: reception.batchNo || sample.batchNumber,
      mfgDate: reception.mfgDate || sample.mfgDate,
      expiryDate: reception.expiryDate || sample.expiryDate,
      referenceNo: reception.referenceNo,
      storageCondition: reception.storageCondition,
      productQty: reception.productQty,
      tests: effectiveTests,
    };
  }, [sample, reception, effectiveTests]);

  // Dialog States
  const [selectedTestId, setSelectedTestId] = useState<string | null>(null);
  const [isAssignOpen, setIsAssignOpen] = useState(false);

  /**
   * The parameter row being edited.
   *
   * Both ids are needed: the test's id addresses the write (the port's
   * `update()` takes a test id), and the parameter's id says WHICH row of
   * that test's parameter list is being changed.
   */
  const [editTarget, setEditTarget] = useState<{
    testId: string;
    parameterId: string;
  } | null>(null);

  // Review drawer state — opened from the SampleHeader "Review" button.
  // After a decision the drawer advances to the next test awaiting the
  // user's stage on this sample (same UX as the /approvals page).
  const [reviewTestId, setReviewTestId] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);

  const isDrawerOpen = selectedTestId !== null;

  const handleViewTest = (testId: string) => {
    setSelectedTestId(testId);
  };

  const handleCloseDrawer = () => {
    setSelectedTestId(null);
  };

  // The sample may be null while the port call is in flight (and permanently,
  // for an unknown id) — the not-found / loading returns below handle both.
  // These derivations run before that guard, so they tolerate null here.
  const sampleTests: Test[] = merged?.tests ?? [];

  const selectedTest: Test | undefined = sampleTests.find(
    (t) => t.id === selectedTestId,
  );

  /**
   * The test and parameter the editor is pointed at.
   *
   * They are looked up in the CURRENT test list rather than captured in
   * state, so the editor always shows the row as it stands now — including
   * a value another user changed while the dialog was open.
   */
  const editTest: Test | undefined = editTarget
    ? sampleTests.find((t) => t.id === editTarget.testId)
    : undefined;
  const editParameter = editTest?.parameters.find(
    (p) => p.id === editTarget?.parameterId,
  );

  // Tests on THIS sample that are awaiting the current user's stage.
  const myPending = useMemo(() => {
    return sampleTests.filter((t) => {
      const stage = currentStage(t);
      if (!stage) return false;
      return (
        currentRole === roleForStage(stage) || currentRole === "superadmin"
      );
    });
  }, [sampleTests, currentRole]);

  const openReview = () => {
    if (myPending.length === 0) {
      toast.info(
        isRtl
          ? "لا توجد اختبارات بانتظار اعتمادك على هذه العينة"
          : "No tests on this sample are awaiting your approval",
      );
      return;
    }
    setReviewTestId(myPending[0].id);
    setReviewOpen(true);
  };

  // Action Handlers
  //
  // The TEST LIST is written through `container.sampleTests` — the port that
  // owns it. It is NOT a field of either sample port, and the wide mock port
  // is mock-only, so a write through it would silently do nothing for a real
  // sample.
  //
  // EVERY write reports its outcome. A silent no-op reads as "saved" when
  // nothing was — and the success toast fires only AFTER the server has
  // confirmed the write, never before the attempt.

  const reportWriteFailure = () => {
    toast.error(
      isRtl
        ? "لا يمكن حفظ التغييرات على هذه العينة"
        : "These changes could not be saved on this sample",
    );
  };

  /**
   * Re-read the test list from the port.
   *
   * The page never trusts its local copy after a write: the rows that come
   * back are the ones the server actually holds, which is what makes them
   * survive a reload.
   */
  const reloadTests = useCallback(async () => {
    const result = await container.sampleTests.list(id ?? "");
    if (result.ok) setTests(result.value);
  }, [id]);

  // `Sample.assignedAnalyst` holds a DISPLAY NAME (unlike
  // `Test.assignedTo`, which is a user-ID), so the name goes here.
  const handleAssignAnalyst = (analyst: Analyst) => {
    void container.samples
      .update(id ?? "", { assignedAnalyst: analyst.name })
      .then((result) => {
        if (!result.ok) {
          reportWriteFailure();
          return;
        }
        setIsAssignOpen(false);
        toast.success(isRtl ? "تم تعيين المحلل" : "Analyst assigned", {
          description: `${isRtl ? "المحلل:" : "Assigned to:"} ${isRtl ? analyst.nameAr || analyst.name : analyst.name}`,
        });
      });
  };

  // After a review decision, advance to the next pending test on this sample
  // still awaiting the user's stage. If none, close the drawer.
  const handleReviewDecision = () => {
    setTimeout(() => {
      const refreshed = merged;
      if (!refreshed) {
        setReviewOpen(false);
        setReviewTestId(null);
        return;
      }
      const next = refreshed.tests.find((t: Test) => {
        const stage = currentStage(t);
        if (!stage) return false;
        return (
          currentRole === roleForStage(stage) || currentRole === "superadmin"
        );
      });
      if (next) {
        setReviewTestId(next.id);
      } else {
        setReviewOpen(false);
        setReviewTestId(null);
      }
    }, 50);
  };

  /**
   * Add tests to the sample, one write per test.
   *
   * The write goes to the TEST-LIST port, addressed by the sample's
   * ORGANISED NUMBER — the identity the SPA displays and the one the
   * backend's `_resolve_sample` accepts.
   *
   * The toast fires AFTER the writes settle: "Added 3 of 3" when all
   * landed, "Added 2 of 3" when one failed, and an error when none did.
   * A partial write is reported as partial — the user is told the truth.
   *
   * `sourceQuotationNumber` names the quotation the rows came from, so the
   * message can point at it.
   */
  const handleAddTest = async (
    newTests: Test[],
    sourceQuotationNumber?: string,
  ) => {
    if (newTests.length === 0) return;

    const results = await Promise.all(
      newTests.map((test) => container.sampleTests.create(id ?? "", test)),
    );

    await reloadTests();

    const added = results.filter((r) => r.ok).length;
    const failed = results.length - added;

    if (added === 0) {
      reportWriteFailure();
      return;
    }

    const source = sourceQuotationNumber
      ? isRtl
        ? ` من ${sourceQuotationNumber}`
        : ` from ${sourceQuotationNumber}`
      : "";

    if (failed > 0) {
      toast.error(
        isRtl
          ? `تمت إضافة ${added} من ${results.length} اختبار${source}. تعذّر حفظ ${failed}.`
          : `Added ${added} of ${results.length} tests${source}. ${failed} could not be saved.`,
      );
      return;
    }

    toast.success(
      isRtl
        ? `تمت إضافة ${added} اختبار${source}`
        : `Added ${added} test${added === 1 ? "" : "s"}${source}`,
    );
  };

  /**
   * Patch a test's content.
   *
   * The port's `update()` writes the fields the backend stores (the name,
   * the method, the parameters). The APPROVAL WORKFLOW fields — the review
   * status, the history, the sign-off slots — have no backend column, so
   * they stay in the SPA and are not part of this write.
   */
  const handleUpdateTest = async (testId: string, patch: Partial<Test>) => {
    const result = await container.sampleTests.update(testId, patch);
    if (!result.ok) {
      reportWriteFailure();
      return;
    }
    await reloadTests();
  };

  /**
   * Open the parameter editor for ONE row of a test's parameter list.
   *
   * The target is the pair (test id, parameter id) — the row the operator
   * clicked. It used to open the read-only TestDrawer and fire an info
   * toast, so the Edit action did nothing editable at all.
   */
  const handleEditTest = (testId: string, parameterId: string) => {
    setEditTarget({ testId, parameterId });
  };

  /**
   * Delete a test.
   *
   * The backend has NO delete route for the test list, so a delete can only
   * be honoured by the mock store. The page says so plainly rather than
   * pretending the row is gone.
   */
  const handleDeleteTest = (testId: string) => {
    if (!sample) {
      toast.error(
        isRtl
          ? "لا يمكن حذف الاختبار من هذه العينة"
          : "This test cannot be deleted from this sample",
      );
      return;
    }
    const before = sample.tests.length;
    const remaining = sample.tests.filter((t) => t.id !== testId);
    if (remaining.length === before) return;
    void container.samples
      .update(id ?? "", { tests: remaining })
      .then((result) => {
        if (!result.ok) {
          reportWriteFailure();
          return;
        }
        toast.success(isRtl ? "تم حذف الاختبار" : "Test deleted", {
          description: testId,
        });
      });
  };

  if (settled && !merged) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="text-base font-medium">
          {isRtl ? "لم يتم العثور على العينة" : "Sample not found"}
        </p>
        <p className="text-sm text-muted-foreground">{id}</p>
        <Link
          to="/samples"
          className="mt-2 text-sm underline underline-offset-2 hover:no-underline"
        >
          {isRtl ? "→ العودة إلى قائمة العينات" : "Back to samples →"}
        </Link>
      </div>
    );
  }


  if (!merged) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <p className="text-sm text-muted-foreground">
          {isRtl ? "جارٍ التحميل…" : "Loading…"}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-visible">
      <div className="md:px-2">
        {sourceId && (
          <div
            role="note"
            data-testid="reissued-from-banner"
            className="mb-3 rounded-md border border-blue-200 bg-blue-50 text-blue-900 dark:bg-blue-950/30 dark:text-blue-200 dark:border-blue-800 px-4 py-2 flex items-center gap-2 text-sm"
          >
            <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="flex-1">
              {isRtl
                ? `أُعيد إصداره من ${sourceId}`
                : `Reissued from ${sourceId}`}
            </span>
            <Link
              to={`/samples/${sourceId}`}
              className="underline underline-offset-2 hover:no-underline font-medium"
            >
              {isRtl ? "عرض المصدر ←" : "View source →"}
            </Link>
          </div>
        )}
        {supplementarySourceId && (
          <div
            role="note"
            data-testid="supplementary-to-banner"
            className="mb-3 rounded-md border border-sky-200 bg-sky-50 text-sky-900 dark:bg-sky-950/30 dark:text-sky-200 dark:border-sky-800 px-4 py-2 flex items-center gap-2 text-sm"
          >
            <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="flex-1">
              {isRtl
                ? `عينة تكميلية لـ ${supplementarySourceId}`
                : `Supplementary to ${supplementarySourceId}`}
            </span>
            <Link
              to={`/samples/${supplementarySourceId}`}
              className="underline underline-offset-2 hover:no-underline font-medium"
            >
              {isRtl ? "عرض المصدر ←" : "View source →"}
            </Link>
          </div>
        )}
        <SampleHeader
          sample={{
            id: merged.id,
            clientName: merged.clientName,
            sampleType: merged.sampleType,
            status: merged.status,
            priority: merged.priority,
            receivedDate: merged.receivedDate,
            receivedBy: merged.assignedAnalyst ?? undefined,
          }}
          pendingForMe={myPending.length}
          onAssignAnalyst={() => setIsAssignOpen(true)}
          onReview={openReview}
        />

        <div className="flex-1">
          <SampleTabs
            sample={merged}
            onViewTest={handleViewTest}
            onAddTest={handleAddTest}
            onUpdateTest={handleUpdateTest}
            onEditTest={handleEditTest}
            onDeleteTest={handleDeleteTest}
          />
        </div>
      </div>

      <TestDrawer
        test={selectedTest}
        isOpen={isDrawerOpen}
        onClose={handleCloseDrawer}
      />

      {/* Same TestReviewDrawer used by /approvals — just scoped to this sample. */}
      <TestReviewDrawer
        testId={reviewOpen ? reviewTestId : null}
        open={reviewOpen}
        onOpenChange={(o) => {
          setReviewOpen(o);
          if (!o) setReviewTestId(null);
        }}
        onDecision={handleReviewDecision}
      />

      <AssignAnalystDialog
        isOpen={isAssignOpen}
        onClose={() => setIsAssignOpen(false)}
        onAssign={handleAssignAnalyst}
        currentAnalyst={merged.assignedAnalyst}
      />

      {/* The parameter editor. It re-reads the list on save, so the row the
          operator sees is the row the server holds. */}
      <EditTestParameterDialog
        isOpen={editTarget !== null}
        onClose={() => setEditTarget(null)}
        test={editTest ?? null}
        parameter={editParameter ?? null}
        onSaved={() => void reloadTests()}
        isRtl={isRtl}
      />
    </div>
  );
}
