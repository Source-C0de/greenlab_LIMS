/**
 * Quotation creation wizard.
 *
 * 4 steps: Client → Tests → Preview → Save/Print
 *
 * ## THE DRAFT IS A SERVER RECORD
 *
 * The draft used to live in browser localStorage and was only pushed to the
 * store on "Issue". Now a draft is a row on the server with
 * `status === "draft"`, created through the `QuotationRepository` port and
 * updated in place. That means:
 *
 *   - the SERVER allocates the draft number (`QUO-YYYY-DNNNN`) — the wizard
 *     never mints one, and never consumes one from a local counter;
 *   - the "Issue" action is a server call that allocates the ISSUED number
 *     (`QUO-YYYY-NNNN`) and retires the draft number;
 *   - a draft survives a page reload because it is a row, not a browser
 *     artifact.
 *
 * The wizard holds the working copy in React state and mirrors it to the
 * server on a 400ms debounce, once a client has been picked (before that
 * there is nothing worth persisting, and the backend rejects a quotation
 * with no client).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  FileText,
  Save,
} from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Card, CardContent } from "@/shared/ui/card";
import { toast } from "sonner";
import { ClientPicker, snapshotOf, type ClientLike } from "@/presentation/components/features/quotations/ClientPicker";
import { LineItemTable } from "@/presentation/components/features/quotations/LineItemTable";
import {
  QuotationPreview,
} from "@/presentation/components/features/quotations/QuotationPreview";
import { QuotationActions } from "@/presentation/components/features/quotations/QuotationActions";
import { useAppContext } from "@/presentation/providers/AppContext";
import { useAuth } from "@/presentation/providers/AuthContext";
import {
  addDays,
  DEFAULT_TERMS_AR,
  DEFAULT_TERMS_EN,
  DEFAULT_PAYMENT_TERMS_EN,
  DEFAULT_VALIDITY_DAYS,
  localUid,
  computeTotals,
  todayIso,
  VAT_RATE,
} from "@/infrastructure/domain-support/quotation-utils";
import { quotationNumber } from "@/domain/quotation/model";
import type {
  Quotation,
  QuotationLineItem,
} from "@/domain/quotation/model";
import { container } from "@/infrastructure/di/container";
import { lookupSpecPrice } from "@/infrastructure/domain-support/quotation-utils";
import { useSpecifications } from "@/presentation/hooks/specifications/useSpecifications";
import { isApiEnabled } from "@/infrastructure/api/api";
import { useTestListCatalogue } from "@/infrastructure/api/tanstack-queries";
import { testMasterData } from "@/infrastructure/mock/data/specifications";
import {
  apiToPickerRow,
  mockToPickerRow,
  pickerRowMatches,
  type TestPickerRow,
} from "@/presentation/components/features/quotations/test-picker-rows";

const STEPS = [
  { key: "client",  en: "Client",  ar: "العميل" },
  { key: "tests",   en: "Tests",   ar: "الاختبارات" },
  { key: "preview", en: "Preview", ar: "المعاينة" },
  { key: "save",    en: "Save",    ar: "الحفظ" },
] as const;
type StepKey = (typeof STEPS)[number]["key"];

const LABELS = {
  title:        { en: "New Quotation",          ar: "عرض سعر جديد" } as const,
  back:         { en: "Back to Quotations",    ar: "العودة لعروض الأسعار" } as const,
  next:         { en: "Next",                   ar: "التالي" } as const,
  back2:        { en: "Back",                   ar: "السابق" } as const,
  issue:        { en: "Issue Quotation",        ar: "إصدار عرض السعر" } as const,
  saveDraft:    { en: "Save Draft",             ar: "حفظ كمسودة" } as const,
  notes:        { en: "Notes (optional)",       ar: "ملاحظات (اختياري)" } as const,
  subject:      { en: "Subject of quotation",   ar: "موضوع عرض السعر" } as const,
  paymentTerms: { en: "Payment terms",          ar: "شروط الدفع" } as const,
  terms:        { en: "Terms & conditions",     ar: "الشروط والأحكام" } as const,
  validity:     { en: "Validity (days)",        ar: "مدة الصلاحية (أيام)" } as const,
  issued:       { en: "Quotation issued.",      ar: "تم إصدار عرض السعر." } as const,
  draftSaved:   { en: "Draft saved.",           ar: "تم حفظ المسودة." } as const,
  errNoClient:  { en: "Pick a client first.",   ar: "اختر عميلاً أولاً." } as const,
  errNoLines:   { en: "Add at least one line item.",
                  ar: "أضف بندًا واحدًا على الأقل." } as const,
  errIssued:    { en: "This quotation has been issued and cannot be edited.",
                  ar: "تم إصدار هذا العرض ولا يمكن تعديله." } as const,
  errSave:      { en: "Could not save the draft.",
                  ar: "تعذّر حفظ المسودة." } as const,
  errIssue:     { en: "Could not issue the quotation.",
                  ar: "تعذّر إصدار عرض السعر." } as const,
  errLoad:      { en: "Could not load the draft.",
                  ar: "تعذّر تحميل المسودة." } as const,
  // The durable banner shown when issuing fails because the BACKEND has no
  // quotations domain. A toast disappears in seconds; this stays on screen
  // and names the missing endpoint, so the failure is diagnosable instead of
  // looking like "the app is broken".
  errIssueNoBackend: {
    en: "The quotation could not be issued: the server has no /api/v1/quotations endpoint yet. Run the app with VITE_USE_API=false to work with local data, or ask the backend team to add the quotations domain.",
    ar: "تعذّر إصدار عرض السعر: لا يملك الخادم بعد مسار /api/v1/quotations. شغّل التطبيق مع VITE_USE_API=false للعمل بالبيانات المحلية، أو اطلب من فريق الخادم إضافة نطاق عروض الأسعار.",
  } as const,
};

/**
 * A fresh, empty working copy.
 *
 * The draft NUMBER is not allocated here — the server allocates it when the
 * draft row is created, and the server's number comes back on the created
 * record. What lives here is the editable content.
 */
function blankQuotation(createdBy: string): Quotation {
  const today = todayIso();
  return {
    clientId: "",
    clientSnapshot: { nameEn: "", nameAr: "" },
    lineItems: [],
    subtotal: 0,
    discountType: "percent",
    discountValue: 0,
    discountAmount: 0,
    vatRate: VAT_RATE,
    vatAmount: 0,
    total: 0,
    notes: "",
    terms: DEFAULT_TERMS_EN,
    paymentTerms: DEFAULT_PAYMENT_TERMS_EN,
    clientRequirements: [],
    subject: "",
    status: "draft",
    issueDate: today,
    validUntil: addDays(today, DEFAULT_VALIDITY_DAYS),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    createdBy,
  };
}

function recalc(q: Quotation): Quotation {
  const totals = computeTotals(q.lineItems, q.discountType, q.discountValue, q.vatRate);
  return {
    ...q,
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    vatAmount: totals.vatAmount,
    total: totals.total,
    updatedAt: new Date().toISOString(),
  };
}

export default function NewQuotation() {
  const [, navigate] = useLocation();
  const { language, currentRole } = useAppContext();
  const { user } = useAuth();
  const isRtl = language === "ar";
  const pick = <T extends { en: string; ar: string }>(l: T) => (isRtl ? l.ar : l.en);

  const createdBy = user?.username ?? currentRole;

  const [step, setStep] = useState<StepKey>("client");
  const [q, setQ] = useState<Quotation>(() => blankQuotation(createdBy));
  const [issued, setIssued] = useState(false);
  /**
   * A durable, on-screen explanation of why issuing failed.
   *
   * A toast disappears in seconds and leaves the user with no idea whether the
   * draft was wrong or the server was. When the backend has no quotations
   * domain, EVERY request 404s, so the failure is a server-side gap — this
   * banner says so, and names the missing endpoint.
   *
   * `null` = no error.
   */
  const [issueError, setIssueError] = useState<string | null>(null);
  /**
   * The server-side draft's reference — its organised draft number
   * (`QUO-YYYY-DNNNN`).
   *
   * `null` until the draft row has been created. The wizard creates it as
   * soon as there is a client to attach, because a quotation with no
   * client is meaningless.
   *
   * It is held in a REF as well as in state, because `ensureDraft` is
   * called from event handlers and from a debounced timer — both of which
   * may run against a render whose `draftRef` closure is stale. Without
   * the ref, two rapid calls would each see `null` and create TWO draft
   * rows, burning two draft numbers.
   */
  const [draftRef, setDraftRef] = useState<string | null>(null);
  const draftRefRef = useRef<string | null>(null);
  /**
   * `true` when the draft this page was asked to resume no longer EXISTS on
   * the server — it was deleted, or it was issued and re-numbered.
   *
   * The `?draft=` URL carries a STRING, and nothing refreshes it. Once the
   * row behind it is gone the URL is stale, and every visit would 404.
   *
   * Without this flag the autosave would treat the missing draft as "not
   * created yet" and CREATE a replacement — burning a fresh draft number on
   * every visit and leaving an orphan row behind. This flag makes a failed
   * resume TERMINAL: the autosave stops, and no replacement is created.
   */
  const draftMissingRef = useRef(false);

  // The specification catalogue the line-item table offers, read through the
  // `SpecificationRepository` port.
  //
  // NOTE: this is NOT the picker catalogue — the picker lists TESTS (see
  // below). These specifications are still needed here to PRICE the lines
  // seeded from a Technical Evaluation, via `lookupSpecPrice`.
  const { specs: specifications } = useSpecifications();

  // ---------------------------------------------------------------------------
  // The Test List — the catalogue the "Add from catalog" picker offers.
  //
  // This is the test-method catalogue behind `/specifications/test-master`, not
  // the specification catalogue. Two sources, one branch:
  //
  //   - mock mode : the local `testMasterData` seed collection, filtered
  //                 client-side over the whole set
  //   - API mode  : GET /api/v1/test-list, the WHOLE catalogue, filtered
  //                 client-side
  //
  // The branch on `isApiEnabled()` mirrors the one already used by
  // `technical-evaluation/[id].tsx` and `specifications/test-master.tsx` —
  // the query hook is gated on `isApiEnabled()`, so in mock mode its `data` is
  // permanently undefined and the query never runs.
  // ---------------------------------------------------------------------------
  const apiMode = isApiEnabled();

  const [testSearch, setTestSearch] = useState("");

  const testListQuery = useTestListCatalogue();

  /**
   * The rows the picker lists.
   *
   * The whole catalogue is held and the filter is the client's: the endpoint
   * caps `limit` at 200 and the catalogue is ~660 rows, so a server-side
   * search could not show the whole catalogue with an EMPTY search box. The
   * client filters every field itself — `code`, `name`, `parameter`,
   * `reference` and `specTag` — so every keystroke is local.
   *
   * Mock mode: the local seed collection, filtered over the same five fields.
   */
  const testRows = useMemo<TestPickerRow[]>(() => {
    const query = testSearch;
    if (apiMode) {
      const rows = (testListQuery.data ?? []).map(apiToPickerRow);
      return rows.filter((r) => pickerRowMatches(r, query));
    }
    return testMasterData
      .map(mockToPickerRow)
      .filter((r) => pickerRowMatches(r, query));
  }, [apiMode, testSearch, testListQuery.data]);

  const testRowsLoading = apiMode && testListQuery.isLoading;
  const testRowsError = apiMode && testListQuery.isError ? testListQuery.error : null;
  const testRowsTotal = apiMode
    ? (testListQuery.data?.length ?? testRows.length)
    : testMasterData.length;

  // The client list comes through the `ClientRepository` port, so the wizard
  // works the same in mock mode and API mode. Inline-added clients are held
  // in session state on top of the loaded list.
  const [clients, setClients] = useState<ClientLike[]>([]);
  const [sessionClients, setSessionClients] = useState<ClientLike[]>([]);

  useEffect(() => {
    void (async () => {
      const result = await container.clients.list({ limit: 200, offset: 0 });
      if (result.ok) {
        setClients(result.value.items as unknown as ClientLike[]);
      }
    })();
  }, []);

  // Resume from ?draft=<number>, or seed from ?fromTe=<woId>, if present.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);

    // Resume from a saved draft.
    const draft = params.get("draft");
    if (draft) {
      // The URL IS the reference. Set it SYNCHRONOUSLY, before the GET
      // settles, so the autosave can never race ahead of this request and
      // create a duplicate draft for a draft that already exists.
      draftRefRef.current = draft;
      void (async () => {
        const result = await container.quotations.get(draft);
        if (!result.ok) {
          // The draft is GONE (deleted, or issued and re-numbered). This
          // URL is stale. Mark the draft as missing so the autosave stops
          // trying to PATCH it — and, critically, does not CREATE a
          // replacement. Creating one here is what burned a draft number
          // on every visit to a stale URL.
          draftMissingRef.current = true;
          draftRefRef.current = null;
          toast.error(pick(LABELS.errLoad));
          return;
        }
        const loaded = result.value;
        setQ(recalc(loaded));
        // The server's draft number IS the reference — the wizard does not
        // mint one. Both the state and the ref are set: the ref is what
        // `ensureDraft` reads, and a resumed draft must NOT be created a
        // second time.
        const reference = quotationNumber(loaded) || draft;
        draftRefRef.current = reference;
        setDraftRef(reference);
        if (loaded.clientId) setStep("tests");
      })();
      return;
    }

    // Seed from an approved Technical Evaluation.
    const fromTe = params.get("fromTe");
    if (!fromTe) return;

    // The work order is fetched through the `WorkOrderRepository` port — in
    // API mode it is a real record, not a mock-store entry.
    void (async () => {
      const woResult = await container.workOrders.get(fromTe);
      if (!woResult.ok) {
        toast.error(
          isRtl ? "التقييم الفني غير موجود" : "Source TE not found.",
        );
        return;
      }
      const wo = woResult.value;
      const clientResult = wo.clientId
        ? await container.clients.get(wo.clientId)
        : null;
      const client = clientResult?.ok
        ? (clientResult.value as unknown as ClientLike)
        : undefined;
      const lineItems: QuotationLineItem[] = wo.testRows
        .map((r) => (r.testRequired ?? "").trim())
        .filter(Boolean)
        .map((name) => {
          // The price comes from the LOADED specification list, not from the
          // mock store: `lookupSpecPrice` reads the mock array directly, so in
          // API mode it would price every TE-seeded line at 0.
          const price = lookupSpecPrice(name, specifications);
          return {
            id: localUid(),
            source: "catalog" as const,
            specificationId: null,
            name,
            quantity: 1,
            unitPrice: price,
            lineTotal: price,
          };
        });
      const seeded: Quotation = {
        ...blankQuotation(createdBy),
        clientId: client?.id ?? "",
        clientSnapshot: client
          ? snapshotOf(client)
          : { nameEn: wo.clientName, nameAr: "" },
        workOrderId: wo.id,
        lineItems,
      };
      setQ(recalc(seeded));
      // Skip the client step when the client is known.
      if (client) setStep("tests");
      // The draft row is created here too — a TE-seeded quotation never
      // goes through the client picker, so this is the only place it can
      // be created. The server allocates its draft number.
      if (client) {
        await ensureDraft(seeded);
      }
      toast.success(
        isRtl
          ? `تم تحميل ${lineItems.length} اختبار من ${wo.id}`
          : `Loaded ${lineItems.length} test${lineItems.length === 1 ? "" : "s"} from ${wo.id}`,
      );
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Create the server-side draft — once.
   *
   * Called when the quotation first has a client: a quotation with no
   * client is meaningless, and there is nothing worth persisting before
   * that. The server allocates the draft number and returns the created
   * record.
   *
   * THE IN-FLIGHT PROMISE IS SHARED, not just the reference: two callers
   * that arrive while the create is still in flight must await the SAME
   * request, or the second one would create a second draft row and burn a
   * second draft number. `draftPromiseRef` holds the pending promise so
   * the second caller joins it.
   */
  const draftPromiseRef = useRef<Promise<string | null> | null>(null);

  const ensureDraft = async (
    current: Quotation,
  ): Promise<string | null> => {
    // Already created — the common case.
    if (draftRefRef.current) return draftRefRef.current;
    if (!current.clientId) return null;
    // The draft this page was asked to resume no longer exists. Creating a
    // replacement would silently paper over the fact that the record the
    // user was editing is gone — and burn a draft number doing it.
    if (draftMissingRef.current) return null;
    // A create is already in flight — join it rather than starting another.
    if (draftPromiseRef.current) return draftPromiseRef.current;

    const promise = (async (): Promise<string | null> => {
      const result = await container.quotations.create({
        clientId: current.clientId,
        clientSnapshot: current.clientSnapshot,
        lineItems: current.lineItems,
        discountType: current.discountType,
        discountValue: current.discountValue,
        vatRate: current.vatRate,
        issueDate: current.issueDate,
        validUntil: current.validUntil,
        subject: current.subject,
        notes: current.notes,
        terms: current.terms,
        paymentTerms: current.paymentTerms,
        clientRequirements: current.clientRequirements,
        approvedBy: current.approvedBy,
        ...(current.workOrderId
          ? { workOrderId: current.workOrderId }
          : {}),
      });
      if (!result.ok) return null;
      const reference = quotationNumber(result.value);
      draftRefRef.current = reference;
      setDraftRef(reference);
      // Adopt the server's record — it carries the allocated draft number.
      setQ((prev) => ({ ...prev, ...result.value, status: "draft" }));
      return reference;
    })();

    draftPromiseRef.current = promise;
    try {
      return await promise;
    } finally {
      // Clear the shared promise so a FAILED create can be retried; a
      // successful one is guarded by `draftRefRef` above.
      if (draftPromiseRef.current === promise) draftPromiseRef.current = null;
    }
  };

  /** The fields the server stores for a quotation. */
  const quotationPatch = (current: Quotation) => ({
    clientId: current.clientId,
    clientSnapshot: current.clientSnapshot,
    lineItems: current.lineItems,
    discountType: current.discountType,
    discountValue: current.discountValue,
    vatRate: current.vatRate,
    issueDate: current.issueDate,
    validUntil: current.validUntil,
    subject: current.subject,
    notes: current.notes,
    terms: current.terms,
    paymentTerms: current.paymentTerms,
    clientRequirements: current.clientRequirements,
    approvedBy: current.approvedBy,
    workOrderId: current.workOrderId,
  });

  // Auto-save debounced.
  //
  // It PATCHES an existing draft — it NEVER creates one. Creation is the
  // job of the two paths that genuinely mean "the user started a
  // quotation": `pickClient` and the `?fromTe=` seed. When the autosave
  // created, every visit to a page with a stale `?draft=` URL minted a
  // fresh draft number and left an orphan row behind.
  //
  // A quotation whose draft is missing is left alone — the resume path
  // already reported it, and silently creating a replacement would hide
  // that the record the user was editing no longer exists.
  const saveTimer = useRef<number | null>(null);
  useEffect(() => {
    if (!q.clientId || issued) return;
    // No draft row yet (nothing was created), or the draft is gone.
    if (!draftRefRef.current || draftMissingRef.current) return;
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void (async () => {
        const reference = draftRefRef.current;
        if (!reference || draftMissingRef.current) return;
        const result = await container.quotations.update(
          reference,
          quotationPatch(q),
        );
        if (!result.ok) toast.error(pick(LABELS.errSave));
      })();
    }, 400);
    return () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    };
  }, [q, issued]);

  // Update terms language defaults when the user switches language mid-edit
  // and hasn't typed anything custom yet.
  useEffect(() => {
    if (q.terms === DEFAULT_TERMS_EN || q.terms === DEFAULT_TERMS_AR || !q.terms) {
      setQ((prev) => ({ ...prev, terms: isRtl ? DEFAULT_TERMS_AR : DEFAULT_TERMS_EN }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRtl]);

  const canAdvance = useMemo(() => {
    if (step === "client") return q.clientId.length > 0;
    if (step === "tests") return q.lineItems.length > 0;
    return true;
  }, [step, q]);

  const goNext = () => {
    const order: StepKey[] = ["client", "tests", "preview", "save"];
    const idx = order.indexOf(step);
    if (idx >= 0 && idx < order.length - 1) setStep(order[idx + 1]);
  };
  const goBack = () => {
    const order: StepKey[] = ["client", "tests", "preview", "save"];
    const idx = order.indexOf(step);
    if (idx > 0) setStep(order[idx - 1]);
  };

  const pickClient = async (client: ClientLike) => {
    const next: Quotation = {
      ...q,
      clientId: client.id,
      clientSnapshot: snapshotOf(client),
    };
    setQ(next);
    // The draft row is created here — this is the first moment there is a
    // client to attach to it.
    await ensureDraft(next);
  };

  const createClient = (client: ClientLike) => {
    setSessionClients((prev) =>
      prev.some((c) => c.id === client.id) ? prev : [...prev, client],
    );
  };

  const handleIssue = async () => {
    if (!q.clientId) {
      toast.error(pick(LABELS.errNoClient));
      setStep("client");
      return;
    }
    if (q.lineItems.length === 0) {
      toast.error(pick(LABELS.errNoLines));
      setStep("tests");
      return;
    }
    // Make sure the server has the latest content before issuing.
    const reference = await ensureDraft(recalc(q));
    if (!reference) {
      toast.error(pick(LABELS.errIssue));
      return;
    }
    const updated = await container.quotations.update(
      reference,
      quotationPatch(recalc(q)),
    );
    if (!updated.ok) {
      toast.error(pick(LABELS.errSave));
      return;
    }
    // The server allocates the ISSUED number and retires the draft number.
    const result = await container.quotations.issue(reference);
    if (!result.ok) {
      // A `not_found` here means the endpoint itself is missing — the backend
      // has no `/api/v1/quotations` surface, so EVERY call 404s. That is a
      // server-side gap, not a bad draft, so it gets a durable banner that
      // names the missing endpoint instead of a toast that vanishes.
      if (result.error.code === "not_found" && apiMode) {
        setIssueError(pick(LABELS.errIssueNoBackend));
      } else {
        toast.error(pick(LABELS.errIssue));
      }
      return;
    }
    setIssueError(null);
    setIssued(true);
    toast.success(pick(LABELS.issued));
    navigate(`/quotations/${encodeURIComponent(quotationNumber(result.value))}`);
  };

  const handleSaveDraft = async () => {
    const reference = await ensureDraft(recalc(q));
    if (!reference) {
      toast.error(pick(LABELS.errSave));
      return;
    }
    const result = await container.quotations.update(
      reference,
      quotationPatch(recalc(q)),
    );
    if (!result.ok) {
      toast.error(pick(LABELS.errSave));
      return;
    }
    toast.success(pick(LABELS.draftSaved));
  };

  // --- Print ---
  //
  // No PDF download here: this step renders a quotation that has NOT been
  // issued yet, so its number can still change. The issued-quotation detail
  // page offers the PDF, where the document is final.
  const previewRef = useRef<HTMLDivElement>(null);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      {/* Header */}
      <div className="flex justify-between items-center no-print">
        <Button variant="ghost" onClick={() => navigate("/quotations")}>
          <ArrowLeft className={`h-4 w-4 ${isRtl ? "ml-2 rotate-180" : "mr-2"}`} />
          {pick(LABELS.back)}
        </Button>
        <div className="flex gap-2">
          {step === "save" && (
            <QuotationActions onPrint={handlePrint} showDownload={false} />
          )}
        </div>
      </div>

      {/* The durable "why issuing failed" banner. It stays on screen until a
          later attempt succeeds, so the failure is never a transient toast
          the user has to catch before it disappears. */}
      {issueError && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 text-red-900 dark:bg-red-950/30 dark:text-red-200 dark:border-red-800 px-4 py-3 text-sm no-print"
        >
          {issueError}
        </div>
      )}

      {/* Stepper */}
      <div className="no-print">
        <Card>
          <CardContent className="p-4">
            <ol className="flex items-center justify-between gap-2 text-sm">
              {STEPS.map((s, i) => {
                const order: StepKey[] = ["client", "tests", "preview", "save"];
                const idx = order.indexOf(step);
                const here = order.indexOf(s.key);
                const done = here < idx;
                const active = here === idx;
                return (
                  <li key={s.key} className="flex-1 flex items-center">
                    <button
                      type="button"
                      onClick={() => setStep(s.key)}
                      className={`flex items-center gap-2 px-3 py-2 rounded-md transition-colors w-full ${
                        active
                          ? "bg-primary text-primary-foreground"
                          : done
                          ? "bg-primary/10 text-primary"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      <span className="font-mono text-xs">{i + 1}</span>
                      <span className="font-medium">{isRtl ? s.ar : s.en}</span>
                      {done && <Check className="h-3.5 w-3.5 ms-auto" />}
                    </button>
                    {i < STEPS.length - 1 && (
                      <ChevronRight className="h-4 w-4 text-muted-foreground mx-1 shrink-0" />
                    )}
                  </li>
                );
              })}
            </ol>
          </CardContent>
        </Card>
      </div>

      {/* Step content */}
      <div className={step === "preview" || step === "save" ? "" : "no-print"}>
        {step === "client" && (
          <Card>
            <CardContent className="p-6">
              <ClientPicker
                clients={[...clients, ...sessionClients]}
                selectedId={q.clientId || null}
                onSelect={(client) => void pickClient(client)}
                onCreateClient={createClient}
              />
            </CardContent>
          </Card>
        )}

        {step === "tests" && (
          <Card>
            <CardContent className="p-6">
              <LineItemTable
                quotation={q}
                testRows={testRows}
                testSearch={testSearch}
                onTestSearchChange={setTestSearch}
                testRowsLoading={testRowsLoading}
                testRowsError={testRowsError}
                testRowsTotal={testRowsTotal}
                onTestRowsRetry={() => void testListQuery.refetch()}
                onChange={(next) => setQ(recalc(next))}
              />
            </CardContent>
          </Card>
        )}

        {/*
          The preview step lets the BDM set the last fields directly on the
          document, so each value sits exactly where it prints. The save step
          renders the same component read-only — it is the finished document
          that is about to be issued.
        */}
        {(step === "preview" || step === "save") && (
          <QuotationPreview
            ref={previewRef}
            quotation={q}
            editable={step === "preview"}
            onChange={step === "preview" ? (next) => setQ(recalc(next)) : undefined}
          />
        )}
      </div>

      {/* Footer nav */}
      <div className="flex justify-between no-print">
        <Button variant="ghost" onClick={goBack} disabled={step === "client"}>
          <ArrowLeft className={`h-4 w-4 ${isRtl ? "ml-2 rotate-180" : "mr-2"}`} />
          {pick(LABELS.back2)}
        </Button>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => void handleSaveDraft()}
            disabled={issued || !q.clientId}
          >
            <Save className="h-4 w-4 me-2" />
            {pick(LABELS.saveDraft)}
          </Button>
          {step !== "save" ? (
            <Button onClick={goNext} disabled={!canAdvance}>
              {pick(LABELS.next)}
              <ArrowRight className={`h-4 w-4 ${isRtl ? "me-2 rotate-180" : "ms-2"}`} />
            </Button>
          ) : (
            <Button onClick={() => void handleIssue()} disabled={issued}>
              <FileText className="h-4 w-4 me-2" />
              {pick(LABELS.issue)}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
