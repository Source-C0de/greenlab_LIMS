/**
 * Client-request (work order) domain model.
 *
 * A **work order** is the pre-sample pipeline: a client asks the lab to run
 * some tests, and the request travels through customer service → technical
 * evaluation → quotation → sales → sample registration before a sample
 * exists. The backend models the same aggregate as `work_orders` +
 * `work_order_test_rows` + `work_order_stage_history` +
 * `work_order_attachments`.
 *
 * WHY THESE TYPES LIVE IN THE DOMAIN AND NOT IN `infrastructure/mock/data/`:
 * the mock store used to own the shape, which meant a real backend would have
 * had to rewrite every consumer. The mock data file now *imports* from here —
 * infrastructure depends on domain, never the reverse.
 *
 * THE CANONICAL VALUES ARE THE BACKEND'S. `receivedVia` is `"email"`, not
 * `"Email"`; `columnName` is the field name (because `column` is a SQL
 * reserved word); `status` is a snake_case slug, not a display string. The
 * display strings live in the i18n namespace (`stageLabels`, `receivedViaLabels`,
 * `testStatusLabels`), so the UI keeps its bilingual labels without the
 * *data* being pre-formatted — pre-formatted data cannot be translated and
 * cannot round-trip through the backend unchanged.
 *
 * This file must stay pure: no React, no fetch, no imports outside `shared/`.
 */

// ---------------------------------------------------------------------------
// Stage
// ---------------------------------------------------------------------------

/**
 * The nine pipeline stages, in canonical order.
 *
 * These nine values are pinned character-for-character against the backend's
 * `WorkOrderStage` enum (`backend/app/domains/shared/enums.py`). A test in
 * `src/infrastructure/api/__tests__/contract.test.ts` asserts the parity, so
 * a rename on either side fails the build rather than silently 500-ing.
 */
export const WORK_ORDER_STAGES = [
  "client_requested",
  "csr_drafting",
  "te_pending",
  "te_approved",
  "te_rejected",
  "quotation_drafting",
  "sales_order_pending",
  "sales_order_confirmed",
  "ready_for_receiving",
] as const;

export type WorkOrderStage = (typeof WORK_ORDER_STAGES)[number];

/**
 * The stages the Client Requests list page shows by default.
 *
 * These are the four stages *before* the technical-evaluation decision: a
 * request in `quotation_drafting` or later belongs to the quotation/sales
 * flow, not to the CSR's queue.
 */
export const EARLY_WORK_ORDER_STAGES: readonly WorkOrderStage[] = [
  "client_requested",
  "csr_drafting",
  "te_pending",
  "te_rejected",
];

/**
 * The stages the Client Requests list page keeps VISIBLE.
 *
 * `EARLY_WORK_ORDER_STAGES` plus `te_approved`. A request must not vanish
 * from the CSR's list the moment technical evaluation approves it — the CSR
 * still owns it until it moves on to the quotation flow, and a row that
 * silently disappears reads as lost work.
 *
 * `quotation_drafting` and the sales stages stay OUT: past `te_approved` the
 * request belongs to the quotation/sales flow, and those pages own it there.
 * So the boundary is exactly "the CSR still holds this request".
 */
export const CSR_VISIBLE_WORK_ORDER_STAGES: readonly WorkOrderStage[] = [
  ...EARLY_WORK_ORDER_STAGES,
  "te_approved",
];

/**
 * The stages that only `admin` / `lab_manager` may move a request INTO.
 *
 * A receptionist can prepare and submit a request for review, but cannot
 * approve or reject it on the lab's behalf. The backend enforces this
 * server-side (403); the frontend mirrors it for UX only.
 */
export const TE_DECISION_STAGES = [
  "te_approved",
  "te_rejected",
] as const satisfies readonly WorkOrderStage[];

/** Stages with no onward transition. */
export const TERMINAL_WORK_ORDER_STAGES = [
  "ready_for_receiving",
] as const satisfies readonly WorkOrderStage[];

/**
 * The legal transitions, mirroring the backend's authoritative state machine
 * (`backend/app/domains/client_requests/service_workflow.py`).
 *
 * The backend is the enforcement point — an illegal transition returns 400
 * there regardless of what this table says. This copy exists so the UI can
 * hide a button the server would reject.
 */
export const WORK_ORDER_TRANSITIONS: Readonly<
  Record<WorkOrderStage, readonly WorkOrderStage[]>
> = {
  client_requested: ["csr_drafting"],
  csr_drafting: ["te_pending"],
  te_pending: ["te_approved", "te_rejected"],
  te_rejected: ["csr_drafting"],
  te_approved: ["quotation_drafting"],
  quotation_drafting: ["sales_order_pending"],
  sales_order_pending: ["sales_order_confirmed"],
  sales_order_confirmed: ["ready_for_receiving"],
  ready_for_receiving: [],
};

/** The stage a request moves to from `from`, or `null` when there is none. */
export function nextWorkOrderStage(
  from: WorkOrderStage,
): WorkOrderStage | null {
  const next = WORK_ORDER_TRANSITIONS[from];
  return next.length > 0 ? next[0] : null;
}

// ---------------------------------------------------------------------------
// Enumerations
// ---------------------------------------------------------------------------

/** How the client request reached the lab. */
export const WORK_ORDER_RECEIVED_VIA = [
  "email",
  "phone",
  "in_person",
  "portal",
] as const;

export type WorkOrderReceivedVia = (typeof WORK_ORDER_RECEIVED_VIA)[number];

/**
 * Whether a requested test applies, and under what condition.
 *
 * The slugs mirror the backend's `WorkOrderTestStatus` enum exactly.
 */
export const WORK_ORDER_TEST_STATUSES = [
  "applicable",
  "not_applicable",
  "applicable_need_samples",
  "applicable_two_samples_per_day",
  "applicable_need_requirements",
  "outsource",
] as const;

export type WorkOrderTestStatus = (typeof WORK_ORDER_TEST_STATUSES)[number];

/**
 * Who may act on a work order.
 *
 * NOTE: the frontend's role union includes `"qa"`, which the backend does
 * not have as a `UserRole` (the backend's set is `superadmin`, `admin`,
 * `lab_manager`, `analyst`, `client`, `accountant`, `receptionist`,
 * `reviewer`). The two are related but not identical: the backend stores its
 * own role string on the history row, and the frontend renders whatever the
 * server sends. This union stays as-is because the *mock* mode still uses
 * `"qa"` — see `useDuplicateWorkOrder` and the technical-evaluation pages.
 */
export type WorkOrderRole =
  | "admin"
  | "lab_manager"
  | "receptionist"
  | "analyst"
  | "qa";

// ---------------------------------------------------------------------------
// Entities
// ---------------------------------------------------------------------------

/** One requested test on a work order. */
export interface WorkOrderTestRow {
  id: string;
  /** The test being requested, e.g. "Total Fat". */
  testRequired: string;
  /** Method / instrument, e.g. "Soxhlet Extraction". */
  techniqueInstrument: string;
  status: WorkOrderTestStatus;
  /** Standard / method reference, e.g. "GSO 1322:2002". */
  reference: string;
  numberOfSamples: string;
  /**
   * The chromatograph column, e.g. "Not needed".
   *
   * Named `columnName` in the domain because `column` is a SQL reserved word
   * (the backend column is literally `column_name`). The wire field is
   * `column_name` too — see `infrastructure/api/clients/clientRequestsApi.ts`.
   */
  columnName: string;
  /** Internal standard. */
  std: string;
  chemicalReagent: string;
  timeFrame: string;
  /** Display order — preserves the order the rows were authored in. */
  position?: number;
}

/** One entry in the append-only stage log. */
export interface WorkOrderStageEntry {
  id?: string;
  stage: WorkOrderStage;
  /** The stage the request was in before this transition. */
  fromStage?: WorkOrderStage | null;
  byUserId: string;
  byUserName: string;
  byUserRole: string;
  at: string;
  note?: string;
}

/**
 * A file attached to a work order.
 *
 * The file's **bytes** live in the backend's storage (MinIO/S3 when
 * configured, local disk otherwise); this record is the metadata the SPA
 * renders. `storageBackend` mirrors the backend's own discriminator so a
 * record written before the backend was switched still resolves.
 */
export interface WorkOrderAttachment {
  id: string;
  /** Original file name, e.g. "request-letter.pdf". */
  name: string;
  /** Size in bytes. */
  size: number;
  /** ISO timestamp of when the attachment was added. */
  addedAt: string;
  contentType?: string | null;
  /** Which storage backend holds the file: "disk" or "s3". */
  storageBackend?: string;
}

/**
 * A file the user has picked but not yet uploaded.
 *
 * The `File` object is retained — the bytes have to survive until the user
 * presses Save, because the upload is a single multipart request carrying
 * every picked file.
 */
export interface AttachmentDraft {
  name: string;
  size: number;
  contentType?: string | null;
  /** The actual file, held until the request is saved. */
  file: File;
}

/**
 * The bytes of an attachment, plus what is needed to choose a renderer.
 *
 * `contentType` is the stored MIME type. It is what decides whether the
 * file can be previewed as an image, a PDF, or text — the name alone is
 * not enough, because a `.txt` upload carries `text/plain`.
 */
export interface AttachmentContent {
  /** The raw bytes. */
  blob: Blob;
  /** The stored MIME type, or null when the upload did not declare one. */
  contentType: string | null;
  /** The original file name. */
  name: string;
  /** Size in bytes. */
  size: number;
}

/** The work-order header. */
export interface WorkOrder {
  /**
   * The client request's human code, e.g. `WO-2026-0001`.
   *
   * NOT the backend's UUID. The code is what the list shows, what the detail
   * route links to, and what the mock store used — so it is the domain's
   * identifier. The backend accepts a code *or* a UUID on every
   * `{work_order_id}` path parameter (`service.resolve_work_order`), so the
   * adapter can keep the human-facing code without the two sides drifting.
   */
  id: string;
  /**
   * The linked client, when the request names one from the directory.
   *
   * Nullable: `ClientCombobox` supports a manually typed client that has no
   * id, in which case only the `clientName` snapshot travels with the
   * request.
   */
  clientId: string | null;
  /**
   * The client's display name, snapshotted at creation time.
   *
   * Denormalised on purpose — the backend keeps this snapshot so a request
   * stays readable even if the client record is later renamed or removed.
   */
  clientName: string;
  sampleType: string;
  sampleName: string;
  description: string;
  requestedBy: string;
  aofNumber: string;
  receivedVia: WorkOrderReceivedVia;
  requestedAt: string;
  stage: WorkOrderStage;
  stageHistory: WorkOrderStageEntry[];
  testRows: WorkOrderTestRow[];
  attachments: WorkOrderAttachment[];
  preparedByName: string;
  preparedByPosition: string;
  checkedByName: string;
  checkedByPosition: string;
  /** Set when TE rejects the request; cleared when TE approves it. */
  rejectionReason?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

/**
 * The payload for creating a work order.
 *
 * `testRows` and `attachments` are NOT part of the create body: the backend
 * creates the header, and the child rows are added through their own
 * endpoints. The adapter therefore creates the header first and then posts
 * the children — the attachments as one multipart upload.
 */
export interface CreateWorkOrderInput {
  /**
   * The linked client, when the request names one from the directory.
   *
   * Optional: the UI allows a manually typed client that was never
   * registered. The backend's `client_id` is nullable for the same reason.
   */
  clientId?: string | null;
  /**
   * The client's display name. The only required field — the backend rejects
   * a client request with no name, because the record would be anonymous.
   */
  clientName: string;
  sampleType?: string;
  sampleName?: string;
  description?: string;
  requestedBy?: string;
  aofNumber?: string;
  receivedVia?: WorkOrderReceivedVia;
  requestedAt?: string;
  preparedByName?: string;
  preparedByPosition?: string;
  checkedByName?: string;
  checkedByPosition?: string;
  testRows?: Omit<WorkOrderTestRow, "id">[];
  /**
   * The files to attach. The adapter creates the header first and then
   * uploads the bytes against its id — the attachment rows are written by
   * the upload route, not by the create route.
   */
  attachments?: AttachmentDraft[];
}

/** A partial update of the work-order header. `stage` is NOT updatable. */
export interface UpdateWorkOrderInput {
  clientId?: string | null;
  clientName?: string;
  sampleType?: string;
  sampleName?: string;
  description?: string;
  requestedBy?: string;
  aofNumber?: string;
  receivedVia?: WorkOrderReceivedVia;
  requestedAt?: string;
  preparedByName?: string | null;
  preparedByPosition?: string | null;
  checkedByName?: string | null;
  checkedByPosition?: string | null;
  rejectionReason?: string | null;
}

/** A stage transition request. */
export interface TransitionWorkOrderInput {
  toStage: WorkOrderStage;
  note?: string;
  /** Required when `toStage` is `te_rejected`. */
  rejectionReason?: string;
}

/** The draft of a test row, before the server assigns its id. */
export interface WorkOrderRowDraft {
  testRequired: string;
  techniqueInstrument: string;
  status: WorkOrderTestStatus;
  reference: string;
  numberOfSamples: string;
  columnName: string;
  std: string;
  chemicalReagent: string;
  timeFrame: string;
}

/** One entry in the fixed stage catalogue the backend serves. */
export interface WorkOrderStageCatalogueEntry {
  value: WorkOrderStage;
  order: number;
  nextStages: readonly WorkOrderStage[];
  isTeDecision: boolean;
}
