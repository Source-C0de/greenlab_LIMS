/**
 * Client Requests API — typed client for the `/api/v1/client-requests`
 * surface (the pre-sample pipeline).
 *
 * All calls flow through `apiFetch` (Bearer auth, JSON envelopes, structured
 * ApiError). The client is activated by the HTTP repository adapter, which
 * the DI container selects when `VITE_USE_API=true`.
 *
 * WIRE FORMAT: every field is snake_case, mirroring the backend's
 * `WorkOrderOut` / `WorkOrderDetailOut` / `WorkOrderTestRowOut` /
 * `WorkOrderAttachmentOut` / `WorkOrderStageHistoryOut` schemas. The mapping
 * from wire to domain (`WorkOrder`) happens in the repository adapter, not
 * here — this module is the wire contract, and only the wire contract.
 *
 * NOTE ON `column_name`: the backend column is `column_name` because
 * `column` is a SQL reserved word. The domain field is `columnName`. Both
 * spellings appear here because this file speaks only wire.
 *
 * NOTE ON THE LIST ROUTE: the backend declares
 * `response_model=Paginated[WorkOrderOut]`, so the envelope carries
 * `meta.pagination`. `unwrapPage` requires it — a list call that returned a
 * bare `list[...]` would have no pagination and would throw.
 */

import { apiFetch } from "@/infrastructure/api/api";
import {
  extractValidationIssues,
  unwrapData,
  unwrapPage,
  type Pagination,
  type SuccessEnvelope,
} from "@/infrastructure/api/response";

// ---------------------------------------------------------------------------
// Wire types
// ---------------------------------------------------------------------------

/** `GET /client-requests` → 200, one row. */
export interface WorkOrderWire {
  id: string;
  /** Human key, e.g. `WO-2026-0001`. */
  code: string;
  client_id: string | null;
  client_name: string;
  sample_type: string;
  sample_name: string;
  description: string;
  requested_by: string;
  aof_number: string;
  received_via: "email" | "phone" | "in_person" | "portal";
  requested_at: string | null;
  stage:
    | "client_requested"
    | "csr_drafting"
    | "te_pending"
    | "te_approved"
    | "te_rejected"
    | "quotation_drafting"
    | "sales_order_pending"
    | "sales_order_confirmed"
    | "ready_for_receiving";
  prepared_by_name: string | null;
  prepared_by_position: string | null;
  checked_by_name: string | null;
  checked_by_position: string | null;
  rejection_reason: string | null;
  created_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

/** `GET /client-requests/{id}` → 200 — the header plus its three children. */
export interface WorkOrderDetailWire extends WorkOrderWire {
  test_rows: WorkOrderTestRowWire[];
  stage_history: WorkOrderStageHistoryWire[];
  attachments: WorkOrderAttachmentWire[];
}

/** `GET/POST/PATCH /client-requests/{id}/test-rows` → one row. */
export interface WorkOrderTestRowWire {
  id: string;
  work_order_id: string;
  test_required: string;
  technique_instrument: string;
  status:
    | "applicable"
    | "not_applicable"
    | "applicable_need_samples"
    | "applicable_two_samples_per_day"
    | "applicable_need_requirements"
    | "outsource";
  reference: string;
  number_of_samples: string;
  column_name: string;
  std: string;
  chemical_reagent: string;
  time_frame: string;
  position: number;
  created_at: string;
  updated_at: string;
}

/** `GET/POST /client-requests/{id}/attachments` → one attachment. */
export interface WorkOrderAttachmentWire {
  id: string;
  work_order_id: string;
  name: string;
  size_bytes: number;
  content_type: string | null;
  /** Which storage backend holds the file: "disk" or "s3". */
  storage_backend: string;
  added_by_user_id: string | null;
  added_at: string;
}

/** `GET /client-requests/{id}/history` → one history entry. */
export interface WorkOrderStageHistoryWire {
  id: string;
  work_order_id: string;
  from_stage: WorkOrderWire["stage"] | null;
  to_stage: WorkOrderWire["stage"];
  changed_by_user_id: string | null;
  changed_by_name: string | null;
  changed_by_role: string | null;
  note: string | null;
  changed_at: string;
}

/** `GET /client-request-stages` → one catalogue entry. */
export interface WorkOrderStageCatalogueWire {
  value: WorkOrderWire["stage"];
  order: number;
  next_stages: WorkOrderWire["stage"][];
  is_te_decision: boolean;
}

/** `POST /client-requests` body. */
export interface WorkOrderCreateWire {
  client_id?: string | null;
  client_name: string;
  sample_type?: string;
  sample_name?: string;
  description?: string;
  requested_by?: string;
  aof_number?: string;
  received_via?: WorkOrderWire["received_via"];
  requested_at?: string | null;
  prepared_by_name?: string | null;
  prepared_by_position?: string | null;
  checked_by_name?: string | null;
  checked_by_position?: string | null;
}

/** `PATCH /client-requests/{id}` body. Every field optional. */
export interface WorkOrderUpdateWire {
  client_id?: string | null;
  client_name?: string;
  sample_type?: string;
  sample_name?: string;
  description?: string;
  requested_by?: string;
  aof_number?: string;
  received_via?: WorkOrderWire["received_via"];
  requested_at?: string | null;
  prepared_by_name?: string | null;
  prepared_by_position?: string | null;
  checked_by_name?: string | null;
  checked_by_position?: string | null;
}

/** `POST /client-requests/{id}/transitions` body. */
export interface WorkOrderTransitionWire {
  to_stage: WorkOrderWire["stage"];
  note?: string | null;
  rejection_reason?: string | null;
}

/** `POST/PATCH /client-requests/{id}/test-rows` body. */
export interface WorkOrderTestRowWriteWire {
  test_required?: string;
  technique_instrument?: string;
  status?: WorkOrderTestRowWire["status"];
  reference?: string;
  number_of_samples?: string;
  column_name?: string;
  std?: string;
  chemical_reagent?: string;
  time_frame?: string;
}

/**
 * `POST /client-requests/{id}/attachments` body.
 *
 * @deprecated The route is multipart-only — a metadata-only JSON body is
 *   rejected. Use {@link uploadClientRequestAttachments}, which sends the
 *   actual bytes.
 */
export interface WorkOrderAttachmentWriteWire {
  name: string;
  size_bytes?: number;
  content_type?: string | null;
}

/** `GET /client-requests` query params. */
export interface WorkOrderFilters {
  /** Case-insensitive substring over code, client, sample and AOF number. */
  q?: string;
  stage?: string;
  client_id?: string;
  date_from?: string;
  date_to?: string;
  /** 1–200. Backend default 50. */
  limit?: number;
  offset?: number;
}

/** A page of rows plus the window they came from. */
export interface WorkOrderPage<T> {
  items: T[];
  pagination: Pagination;
}

export type { Pagination };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Fetch and unwrap the canonical envelope. */
async function unwrap<T>(
  path: string,
  init?: Parameters<typeof apiFetch>[1],
): Promise<T> {
  const env = await apiFetch<SuccessEnvelope<T>>(path, init);
  return unwrapData(env);
}

function buildQuery(filters: WorkOrderFilters): string {
  const params = new URLSearchParams();
  if (filters.q && filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.stage) params.set("stage", filters.stage);
  if (filters.client_id) params.set("client_id", filters.client_id);
  if (filters.date_from) params.set("date_from", filters.date_from);
  if (filters.date_to) params.set("date_to", filters.date_to);
  if (typeof filters.limit === "number") params.set("limit", String(filters.limit));
  if (typeof filters.offset === "number") {
    params.set("offset", String(filters.offset));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

/**
 * Best-effort extract of an ApiError's message.
 *
 * Mirrors `getTestListErrorDetail` — reads the canonical `error.message` and
 * falls back to FastAPI's validation list, so the error toast names the
 * offending field instead of saying "HTTP 400".
 */
export function getClientRequestErrorDetail(err: unknown): {
  status: number;
  message: string;
} {
  if (err && typeof err === "object" && "status" in err && "body" in err) {
    const e = err as { status: number; body: unknown; message: string };
    const issues = extractValidationIssues(e.body);
    if (issues.length > 0) {
      const first = issues[0];
      const loc = Array.isArray(first.loc) ? first.loc.join(".") : "field";
      return { status: e.status, message: `${loc}: ${first.msg ?? "invalid"}` };
    }
    return { status: e.status, message: e.message };
  }
  return {
    status: 0,
    message: err instanceof Error ? err.message : String(err),
  };
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

/** GET /client-requests — list with filters + limit/offset pagination. */
export async function listClientRequests(
  filters: WorkOrderFilters = {},
): Promise<WorkOrderPage<WorkOrderWire>> {
  const env = await apiFetch<SuccessEnvelope<WorkOrderWire[]>>(
    `/client-requests${buildQuery(filters)}`,
  );
  const { items, pagination } = unwrapPage(env);
  return { items, pagination };
}

/** GET /client-requests/{id} — the full aggregate. */
export function getClientRequest(id: string): Promise<WorkOrderDetailWire> {
  return unwrap<WorkOrderDetailWire>(
    `/client-requests/${encodeURIComponent(id)}`,
  );
}

/** POST /client-requests — create. */
export function createClientRequest(
  body: WorkOrderCreateWire,
): Promise<WorkOrderWire> {
  return unwrap<WorkOrderWire>("/client-requests", { method: "POST", body });
}

/** PATCH /client-requests/{id} — partial update of the header. */
export function updateClientRequest(
  id: string,
  body: WorkOrderUpdateWire,
): Promise<WorkOrderWire> {
  return unwrap<WorkOrderWire>(
    `/client-requests/${encodeURIComponent(id)}`,
    { method: "PATCH", body },
  );
}

/**
 * POST /client-requests/{id}/transitions — move to the next stage.
 *
 * The server enforces the state machine: an illegal move is 400 and an
 * unauthorised technical-evaluation decision is 403.
 */
export function transitionClientRequest(
  id: string,
  body: WorkOrderTransitionWire,
): Promise<WorkOrderStageHistoryWire> {
  return unwrap<WorkOrderStageHistoryWire>(
    `/client-requests/${encodeURIComponent(id)}/transitions`,
    { method: "POST", body },
  );
}

/** GET /client-requests/{id}/history — the append-only stage log. */
export async function listClientRequestHistory(
  id: string,
): Promise<WorkOrderStageHistoryWire[]> {
  const env = await apiFetch<
    SuccessEnvelope<WorkOrderStageHistoryWire[]>
  >(`/client-requests/${encodeURIComponent(id)}/history`);
  return unwrapData(env);
}

/** GET /client-requests/{id}/test-rows — the requested tests. */
export async function listClientRequestTestRows(
  id: string,
): Promise<WorkOrderTestRowWire[]> {
  const env = await apiFetch<SuccessEnvelope<WorkOrderTestRowWire[]>>(
    `/client-requests/${encodeURIComponent(id)}/test-rows`,
  );
  return unwrapData(env);
}

/** POST /client-requests/{id}/test-rows — add a requested test. */
export function createClientRequestTestRow(
  id: string,
  body: WorkOrderTestRowWriteWire,
): Promise<WorkOrderTestRowWire> {
  return unwrap<WorkOrderTestRowWire>(
    `/client-requests/${encodeURIComponent(id)}/test-rows`,
    { method: "POST", body },
  );
}

/** PATCH /client-requests/{id}/test-rows/{row_id} — update a requested test. */
export function updateClientRequestTestRow(
  id: string,
  rowId: string,
  body: WorkOrderTestRowWriteWire,
): Promise<WorkOrderTestRowWire> {
  return unwrap<WorkOrderTestRowWire>(
    `/client-requests/${encodeURIComponent(id)}/test-rows/${encodeURIComponent(rowId)}`,
    { method: "PATCH", body },
  );
}

/** DELETE /client-requests/{id}/test-rows/{row_id} — remove a requested test. */
export async function deleteClientRequestTestRow(
  id: string,
  rowId: string,
): Promise<void> {
  await apiFetch(
    `/client-requests/${encodeURIComponent(id)}/test-rows/${encodeURIComponent(rowId)}`,
    { method: "DELETE" },
  );
}

/** GET /client-requests/{id}/attachments — attachment metadata. */
export async function listClientRequestAttachments(
  id: string,
): Promise<WorkOrderAttachmentWire[]> {
  const env = await apiFetch<SuccessEnvelope<WorkOrderAttachmentWire[]>>(
    `/client-requests/${encodeURIComponent(id)}/attachments`,
  );
  return unwrapData(env);
}

/**
 * POST /client-requests/{id}/attachments — upload one or more files.
 *
 * Multipart: every file travels under the `files` field of ONE request, so
 * the backend can write the attachment rows in a single transaction.
 *
 * `apiFetch` deliberately does NOT set a `Content-Type` for a `FormData`
 * body — the browser adds the multipart boundary itself.
 */
export async function uploadClientRequestAttachments(
  id: string,
  files: File[],
): Promise<WorkOrderAttachmentWire[]> {
  const form = new FormData();
  for (const file of files) {
    form.append("files", file, file.name);
  }
  const env = await apiFetch<SuccessEnvelope<WorkOrderAttachmentWire[]>>(
    `/client-requests/${encodeURIComponent(id)}/attachments`,
    { method: "POST", body: form },
  );
  return unwrapData(env);
}

/**
 * GET /client-requests/{id}/attachments/{attachment_id}/content — the bytes.
 *
 * The endpoint is Bearer-authenticated, so it cannot be a plain `<a href>` —
 * the browser would not attach the `Authorization` header. The response is
 * a blob, which the caller turns into an object URL.
 *
 * `responseType: "blob"` is required, not decorative: the backend stores the
 * browser-supplied MIME type verbatim, so a `.txt` or `.csv` attachment comes
 * back as `Content-Type: text/plain`. The default parsing heuristic would
 * hand back a string and `URL.createObjectURL(string)` throws.
 */
export async function downloadClientRequestAttachment(
  id: string,
  attachmentId: string,
): Promise<Blob> {
  return apiFetch<Blob>(
    `/client-requests/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}/content`,
    { method: "GET", responseType: "blob" },
  );
}

/** DELETE /client-requests/{id}/attachments/{attachment_id}. */
export async function deleteClientRequestAttachment(
  id: string,
  attachmentId: string,
): Promise<void> {
  await apiFetch(
    `/client-requests/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`,
    { method: "DELETE" },
  );
}

/**
 * GET /client-request-stages — the fixed nine-stage catalogue.
 *
 * A static backend constant, not a table. It is a *different* path from
 * `/workflow-stages`, which belongs to the samples domain.
 */
export async function listClientRequestStages(): Promise<
  WorkOrderStageCatalogueWire[]
> {
  const env = await apiFetch<SuccessEnvelope<WorkOrderStageCatalogueWire[]>>(
    "/client-request-stages",
  );
  return unwrapData(env);
}
