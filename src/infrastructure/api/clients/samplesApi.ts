/**
 * Samples API — typed client for the `/api/v1/samples` surface.
 *
 * All calls flow through `apiFetch` (Bearer auth, JSON envelopes, structured
 * ApiError). The client is activated by the HTTP repository adapter, which
 * the DI container selects when `VITE_USE_API=true`.
 *
 * WIRE FORMAT: every field is snake_case, mirroring the backend's
 * `SampleOut` / `SampleCreate` / `SampleUpdate` schemas. The mapping from
 * wire to domain (`ReceivingSample`) happens in the repository adapter, not
 * here — this module is the wire contract, and only the wire contract.
 *
 * THE ORGANISED NUMBER IS THE ID: the wire's `code` (`FD-2026-0001`) is what
 * the SPA displays, prints on the barcode, and puts in the URL, so it is the
 * domain's `id`. The UUID primary key never crosses the wire; every `{id}`
 * path parameter accepts either the organised number or the UUID.
 *
 * THE NUMBER IS SERVER-OWNED: the create payload has NO `code` field. The
 * backend allocates it from the sample type's prefix and a locked counter
 * row, so a client-settable code is not reachable.
 */

import { apiFetch, fetchEnvelope } from "@/infrastructure/api/api";
import { buildQuery } from "@/infrastructure/api/query";
import { unwrapPage, type Pagination, type SuccessEnvelope } from "@/infrastructure/api/response";

// ---------------------------------------------------------------------------
// Wire types
// ---------------------------------------------------------------------------

/** The wire status vocabulary — mirrors the backend's `SampleStatus`. */
export type SampleStatusWire =
  | "received"
  | "in_progress"
  | "awaiting_review"
  | "approved"
  | "reported"
  | "cancelled";

/** One sample type from the catalogue. */
export interface SampleTypeWire {
  id: string;
  name: string;
  description: string | null;
  /** The prefix that opens the organised number, e.g. `FD`. */
  code_prefix: string | null;
  is_active: boolean;
  created_at: string;
}

/** `GET /samples` → 200, one row. */
export interface SampleWire {
  /** The organised number, e.g. `FD-2026-0001`. */
  code: string;
  sample_type_id: string;
  /** Resolved server-side so the table needs no second lookup. */
  sample_type_name: string | null;
  client_id: string;
  submitted_by_user_id: string | null;
  current_stage_id: string;
  status: SampleStatusWire;
  reference_no: string | null;
  product_name: string | null;
  product_qty: string | null;
  storage_condition: string | null;
  batch_no: string | null;
  /** `YYYY-MM-DD`, or null for "NA". */
  mfg_date: string | null;
  /** `YYYY-MM-DD`, or null for "NA". */
  expiry_date: string | null;
  priority: string;
  description: string | null;
  received_at: string;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * The create payload — every reception field is required.
 *
 * There is deliberately NO `code` field: the server allocates the organised
 * number from the sample type's prefix.
 */
export interface SampleCreateWire {
  sample_type_id: string;
  client_id: string;
  reference_no: string;
  product_name: string;
  product_qty: string;
  storage_condition: string;
  batch_no: string;
  mfg_date: string | null;
  expiry_date: string | null;
  priority: "Normal" | "High" | "Urgent";
  description: string;
}

/** The PATCH payload — every field is optional. */
export interface SampleUpdateWire {
  sample_type_id?: string;
  reference_no?: string;
  product_name?: string;
  product_qty?: string;
  storage_condition?: string;
  batch_no?: string;
  mfg_date?: string | null;
  expiry_date?: string | null;
  priority?: "Normal" | "High" | "Urgent";
  description?: string;
}

interface SampleFilters {
  client_id?: string;
  status?: SampleStatusWire;
  sample_type_id?: string;
  date_from?: string;
  date_to?: string;
  limit?: number;
  offset?: number;
}

interface SamplePage<T> {
  items: T[];
  pagination: Pagination;
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

/** GET /samples — list with filters + limit/offset pagination. */
export async function listSamples(
  filters: SampleFilters = {},
): Promise<SamplePage<SampleWire>> {
  const env = await apiFetch<SuccessEnvelope<SampleWire[]>>(
    `/samples${buildQuery(filters)}`,
  );
  const { items, pagination } = unwrapPage(env);
  return { items, pagination };
}

/** GET /samples/{id} — one, by organised number or UUID. */
export function getSample(id: string): Promise<SampleWire> {
  return fetchEnvelope<SampleWire>(`/samples/${encodeURIComponent(id)}`);
}

/** POST /samples — register a sample. The server allocates the number. */
export function createSample(body: SampleCreateWire): Promise<SampleWire> {
  return fetchEnvelope<SampleWire>("/samples", { method: "POST", body });
}

/** PATCH /samples/{id} — patch a sample's reception fields. */
export function updateSample(
  id: string,
  body: SampleUpdateWire,
): Promise<SampleWire> {
  return fetchEnvelope<SampleWire>(`/samples/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body,
  });
}

/** GET /sample-types — the active type catalogue, with its prefixes. */
export function listSampleTypes(): Promise<SampleTypeWire[]> {
  return fetchEnvelope<SampleTypeWire[]>("/sample-types");
}
