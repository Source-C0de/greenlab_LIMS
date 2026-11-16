/**
 * Specifications API — typed client for the `/api/v1/specifications` surface.
 *
 * All calls flow through `apiFetch` (Bearer auth, JSON envelopes, structured
 * ApiError). The client is activated by the HTTP repository adapter, which
 * the DI container selects when `VITE_USE_API=true`.
 *
 * WIRE FORMAT: every field is snake_case, mirroring the backend's
 * `SpecificationOut` / `SpecificationDetailOut` / `SpecificationParameterOut`
 * schemas. The mapping from wire to domain (`Specification`) happens in the
 * repository adapter, not here — this module is the wire contract, and only
 * the wire contract.
 *
 * THE `id` FIELD CARRIES THE CODE, NOT THE UUID: the backend's
 * `SpecificationOut.id` is a `str` holding the specification's `code`
 * (e.g. `"SPEC-DW-001"`). The table's UUID primary key never crosses the
 * wire.
 *
 * THE `Numeric` COLUMNS ARRIVE AS STRINGS: `default_price`, `min_value`,
 * `max_value` and `target` are SQL `Numeric`, which Pydantic renders as a
 * string inside a model (`"12.50"`), not a float. The adapter parses them.
 *
 * NOTE ON THE LIST ROUTE: the backend declares
 * `response_model=Paginated[SpecificationOut]`, so the envelope carries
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

/** `GET /specifications` → 200, one row. */
export interface SpecificationWire {
  /** The specification CODE (e.g. `"SPEC-DW-001"`) — NOT the UUID. */
  id: string;
  code: string;
  name: string;
  product_name: string;
  status: "draft" | "pending" | "approved" | "rejected";
  issuance_date: string;
  /** A `Numeric` column — arrives as a STRING (e.g. `"12.50"`). */
  default_price: string | null;
  /**
   * How many acceptance parameters the specification has.
   *
   * The list route returns headers only — it does not ship every parameter
   * of every row — so the count is what the SPA's list renders.
   */
  parameter_count: number;
  created_at: string;
  updated_at: string;
}

/** `GET /specifications/{code}` → 200 — the header plus its parameters. */
export interface SpecificationDetailWire extends SpecificationWire {
  parameters: SpecificationParameterWire[];
}

/** One acceptance parameter. */
export interface SpecificationParameterWire {
  /** The child row's UUID. */
  id: string;
  position: number;
  parameter_code: string;
  name: string;
  method: string | null;
  unit: string | null;
  mu: string | null;
  sop_code: string | null;
  tests: string | null;
  reference_no: string | null;
  limit_range: string | null;
  /** `Numeric` columns — arrive as STRINGS. */
  min_value: string | null;
  max_value: string | null;
  target: string | null;
  limit_type:
    | "range"
    | "max_only"
    | "min_only"
    | "exact_value"
    | "pass_fail"
    | "text"
    | "not_detected";
  mandatory: boolean;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------

export interface SpecificationParameterCreateWire {
  parameter_code: string;
  name: string;
  method?: string | null;
  unit?: string | null;
  mu?: string | null;
  sop_code?: string | null;
  tests?: string | null;
  reference_no?: string | null;
  limit_range?: string | null;
  min_value?: string | null;
  max_value?: string | null;
  target?: string | null;
  limit_type?: SpecificationParameterWire["limit_type"];
  mandatory?: boolean;
}

export interface SpecificationCreateWire {
  code: string;
  name: string;
  product_name?: string;
  status?: SpecificationWire["status"];
  issuance_date: string;
  default_price?: string | null;
  parameters?: SpecificationParameterCreateWire[];
}

/**
 * The PATCH payload. There is deliberately NO `code` field — the code is the
 * identity and is immutable after create.
 */
export interface SpecificationUpdateWire {
  name?: string;
  product_name?: string;
  status?: SpecificationWire["status"];
  issuance_date?: string;
  default_price?: string | null;
  parameters?: SpecificationParameterCreateWire[];
}

export interface SpecificationFilters {
  search?: string;
  /** The wire vocabulary — lowercase, matching the backend's query param. */
  status?: SpecificationWire["status"];
  limit?: number;
  offset?: number;
}

export interface SpecificationPage<T> {
  items: T[];
  pagination: Pagination;
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

/** GET /specifications — list with filters + limit/offset pagination. */
export async function listSpecifications(
  filters: SpecificationFilters = {},
): Promise<SpecificationPage<SpecificationWire>> {
  const env = await apiFetch<SuccessEnvelope<SpecificationWire[]>>(
    `/specifications${buildQuery(filters)}`,
  );
  const { items, pagination } = unwrapPage(env);
  return { items, pagination };
}

/** GET /specifications/{code} — the header plus its parameters. */
export function getSpecification(
  code: string,
): Promise<SpecificationDetailWire> {
  return unwrap<SpecificationDetailWire>(
    `/specifications/${encodeURIComponent(code)}`,
  );
}

/** POST /specifications — create. */
export function createSpecification(
  body: SpecificationCreateWire,
): Promise<SpecificationDetailWire> {
  return unwrap<SpecificationDetailWire>("/specifications", {
    method: "POST",
    body,
  });
}

/** PATCH /specifications/{code} — partial update. `code` is not updatable. */
export function updateSpecification(
  code: string,
  body: SpecificationUpdateWire,
): Promise<SpecificationDetailWire> {
  return unwrap<SpecificationDetailWire>(
    `/specifications/${encodeURIComponent(code)}`,
    { method: "PATCH", body },
  );
}

/** DELETE /specifications/{code} — the row and its parameters go together. */
export function deleteSpecification(code: string): Promise<{ message: string }> {
  return unwrap<{ message: string }>(
    `/specifications/${encodeURIComponent(code)}`,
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

function buildQuery(filters: SpecificationFilters): string {
  const params = new URLSearchParams();
  if (filters.search && filters.search.trim()) {
    params.set("search", filters.search.trim());
  }
  if (filters.status) params.set("status", filters.status);
  if (typeof filters.limit === "number") {
    params.set("limit", String(filters.limit));
  }
  if (typeof filters.offset === "number") {
    params.set("offset", String(filters.offset));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}
