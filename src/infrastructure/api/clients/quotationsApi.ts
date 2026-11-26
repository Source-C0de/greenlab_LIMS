/**
 * Quotations API — typed client for the `/api/v1/quotations` surface.
 *
 * All calls flow through `apiFetch` (Bearer auth, JSON envelopes, structured
 * ApiError). The client is activated by the HTTP repository adapter, which
 * the DI container selects when `VITE_USE_API=true`.
 *
 * WIRE FORMAT: every field is snake_case, mirroring the backend's
 * `QuotationOut` / `QuotationCreate` / `QuotationUpdate` schemas. The
 * mapping from wire to domain (`Quotation`) happens in the repository
 * adapter, not here — this module is the wire contract, and only the wire
 * contract.
 *
 * THE `Numeric` COLUMNS ARRIVE AS STRINGS: `subtotal`, `discount_value`,
 * `discount_amount`, `vat_rate`, `vat_amount`, `total`, `quantity`,
 * `unit_price` and `line_total` are SQL `Numeric`, which Pydantic renders as
 * a string inside a model (`"12.50"`), not a float. The adapter parses them.
 *
 * THE TWO ORGANISED NUMBERS: the wire carries BOTH `code` (the issued
 * number, `QUO-YYYY-NNNN`) and `draft_code` (the draft number,
 * `QUO-YYYY-DNNNN`). Exactly one of them is set at a time — a draft has
 * `code = null`, an issued quotation has `draft_code = null`. The UUID
 * primary key never crosses the wire; every `{id}` path parameter accepts
 * either the organised number or the UUID.
 *
 * NOTE ON THE LIST ROUTE: the backend declares
 * `response_model=Paginated[QuotationOut]`, so the envelope carries
 * `meta.pagination`. `unwrapPage` requires it — a list call that returned a
 * bare `list[...]` would have no pagination and would throw.
 */

import { apiFetch } from "@/infrastructure/api/api";
import {
  unwrapData,
  unwrapPage,
  type Pagination,
  type SuccessEnvelope,
} from "@/infrastructure/api/response";

// ---------------------------------------------------------------------------
// Wire types
// ---------------------------------------------------------------------------

/** The wire status vocabulary — mirrors the backend's `QuotationStatus`. */
export type QuotationStatusWire =
  | "draft"
  | "issued"
  | "expired"
  | "superseded"
  | "reissued";

/** One quoted test. */
export interface QuotationLineItemWire {
  /** The child row's UUID. */
  id: string;
  /** The order the row was added in. */
  position: number;
  /** `"catalog"` (picked from the catalogue) or `"custom"`. */
  source: "catalog" | "custom";
  /** Set only for catalogue lines; `null` for custom lines. */
  specification_id: string | null;
  /** Display name — copied from the specification, or typed for a custom line. */
  name: string;
  /** The catalogue code of the source specification. */
  spec_code: string | null;
  /** The human-readable product name of the source specification. */
  product_name: string | null;
  /** Free-text per-line note. */
  description: string | null;
  /** `Numeric` columns — arrive as STRINGS. */
  quantity: string;
  unit_price: string;
  line_total: string;
}

/** The frozen client block. */
export interface QuotationClientSnapshotWire {
  /** The child row's UUID. */
  id: string;
  name_en: string;
  name_ar: string | null;
  /** The client's own 15-digit ZATCA VAT registration number. */
  vat_no: string | null;
  address: string | null;
  city: string | null;
  mobile: string | null;
  building: string | null;
  area: string | null;
  postal_code: string | null;
  country: string | null;
  contact_person: string | null;
  email: string | null;
  /** Office landline — distinct from `mobile`. */
  phone: string | null;
}

/** `GET /quotations` → 200, one row. */
export interface QuotationWire {
  /** The ISSUED number (`QUO-YYYY-NNNN`) — `null` while the quotation is a draft. */
  code: string | null;
  /** The DRAFT number (`QUO-YYYY-DNNNN`) — `null` once the quotation is issued. */
  draft_code: string | null;
  status: QuotationStatusWire;
  client_id: string | null;
  /** The source Technical Evaluation (work order) id. */
  work_order_id: string | null;
  subject: string | null;
  notes: string | null;
  terms: string | null;
  payment_terms: string | null;
  discount_type: "percent" | "fixed";
  /** `Numeric` columns — arrive as STRINGS. */
  discount_value: string;
  vat_rate: string;
  subtotal: string;
  discount_amount: string;
  vat_amount: string;
  total: string;
  /** `YYYY-MM-DD`. */
  issue_date: string | null;
  /** `YYYY-MM-DD`. */
  valid_until: string | null;
  approved_by: string | null;
  /** Username of the BDM who created the quotation. */
  created_by: string;
  created_at: string;
  updated_at: string;
  line_items: QuotationLineItemWire[];
  client_snapshot: QuotationClientSnapshotWire | null;
}

// ---------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------

export interface QuotationLineItemCreateWire {
  source?: "catalog" | "custom";
  specification_id?: string | null;
  name?: string;
  spec_code?: string | null;
  product_name?: string | null;
  description?: string | null;
  /** `Numeric` columns — sent as STRINGS. */
  quantity?: string;
  unit_price?: string;
  line_total?: string;
}

export interface QuotationClientSnapshotCreateWire {
  name_en?: string;
  name_ar?: string | null;
  vat_no?: string | null;
  address?: string | null;
  city?: string | null;
  mobile?: string | null;
  building?: string | null;
  area?: string | null;
  postal_code?: string | null;
  country?: string | null;
  contact_person?: string | null;
  email?: string | null;
  phone?: string | null;
}

/**
 * The create payload — it makes a DRAFT.
 *
 * There is deliberately NO `code` / `draft_code` / `status` field: the server
 * allocates the draft number and computes the money.
 */
export interface QuotationCreateWire {
  client_id?: string | null;
  work_order_id?: string | null;
  subject?: string | null;
  notes?: string | null;
  terms?: string | null;
  payment_terms?: string | null;
  discount_type?: "percent" | "fixed";
  discount_value?: string;
  vat_rate?: string;
  issue_date?: string | null;
  valid_until?: string | null;
  approved_by?: string | null;
  client_snapshot?: QuotationClientSnapshotCreateWire | null;
  line_items?: QuotationLineItemCreateWire[];
}

/**
 * The PATCH payload. There is deliberately NO `code` / `draft_code` /
 * `status` field — the numbers are allocated by the server and the status
 * moves only through the `/issue` route.
 */
export interface QuotationUpdateWire {
  client_id?: string | null;
  work_order_id?: string | null;
  subject?: string | null;
  notes?: string | null;
  terms?: string | null;
  payment_terms?: string | null;
  discount_type?: "percent" | "fixed";
  discount_value?: string;
  vat_rate?: string;
  issue_date?: string | null;
  valid_until?: string | null;
  approved_by?: string | null;
  client_snapshot?: QuotationClientSnapshotCreateWire | null;
  line_items?: QuotationLineItemCreateWire[];
}

export interface QuotationFilters {
  search?: string;
  /** The wire vocabulary — lowercase, matching the backend's query param. */
  status?: QuotationStatusWire;
  client_id?: string;
  limit?: number;
  offset?: number;
}

export interface QuotationPage<T> {
  items: T[];
  pagination: Pagination;
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

/** GET /quotations — list with filters + limit/offset pagination. */
export async function listQuotations(
  filters: QuotationFilters = {},
): Promise<QuotationPage<QuotationWire>> {
  const env = await apiFetch<SuccessEnvelope<QuotationWire[]>>(
    `/quotations${buildQuery(filters)}`,
  );
  const { items, pagination } = unwrapPage(env);
  return { items, pagination };
}

/** GET /quotations/{id} — one, by organised number or UUID. */
export function getQuotation(id: string): Promise<QuotationWire> {
  return unwrap<QuotationWire>(
    `/quotations/${encodeURIComponent(id)}`,
  );
}

/** POST /quotations — create a DRAFT. The server allocates the draft number. */
export function createQuotationDraft(
  body: QuotationCreateWire,
): Promise<QuotationWire> {
  return unwrap<QuotationWire>("/quotations", {
    method: "POST",
    body,
  });
}

/** PATCH /quotations/{id} — patch a DRAFT. */
export function updateQuotation(
  id: string,
  body: QuotationUpdateWire,
): Promise<QuotationWire> {
  return unwrap<QuotationWire>(
    `/quotations/${encodeURIComponent(id)}`,
    { method: "PATCH", body },
  );
}

/** POST /quotations/{id}/issue — issue a DRAFT. The server allocates the number. */
export function issueQuotation(id: string): Promise<QuotationWire> {
  return unwrap<QuotationWire>(
    `/quotations/${encodeURIComponent(id)}/issue`,
    { method: "POST" },
  );
}

/**
 * DELETE /quotations/{id} — delete a DRAFT.
 *
 * NOTE: the backend answers 200 with a `MessageResponse` envelope, not a
 * 204 — so this call DOES go through `unwrap()`. (See `rolesApi.ts` for the
 * 204 case, where the envelope is absent and unwrapping would throw.)
 */
export function deleteQuotation(id: string): Promise<{ message: string }> {
  return unwrap<{ message: string }>(
    `/quotations/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

async function unwrap<T>(
  path: string,
  init?: Parameters<typeof apiFetch>[1],
): Promise<T> {
  const env = await apiFetch<SuccessEnvelope<T>>(path, init);
  return unwrapData(env);
}

function buildQuery(filters: QuotationFilters): string {
  const params = new URLSearchParams();
  if (filters.search && filters.search.trim()) {
    params.set("search", filters.search.trim());
  }
  if (filters.status) params.set("status", filters.status);
  if (filters.client_id) params.set("client_id", filters.client_id);
  if (typeof filters.limit === "number") {
    params.set("limit", String(filters.limit));
  }
  if (typeof filters.offset === "number") {
    params.set("offset", String(filters.offset));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}
