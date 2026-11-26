/**
 * Clients API — typed client for the `/api/v1/clients` surface.
 *
 * All calls flow through `apiFetch` (Bearer auth, JSON envelopes, structured
 * ApiError). The client is activated by the HTTP repository adapter, which
 * the DI container selects when `VITE_USE_API=true`.
 *
 * WIRE FORMAT: every field is snake_case, mirroring the backend's `ClientOut`
 * schema. The mapping from wire to domain (`Client`) happens in the
 * repository adapter, not here — this module is the wire contract, and only
 * the wire contract.
 *
 * NOTE ON THE LIST ROUTE: the backend declares
 * `response_model=Paginated[ClientOut]`, so the envelope carries
 * `meta.pagination`. `unwrapPage` requires it — a list call that returned a
 * bare `list[...]` would have no pagination and would throw.
 *
 * NOTE ON `id`: the backend's `ClientOut.id` is the client's UUID primary
 * key. It is NOT a code like the mock fixture's `"C001"` — the mock and the
 * API disagree on the shape of a client identifier, and anything that joins a
 * sample to a client by id must not assume one or the other.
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

/** `GET /clients` → 200, one row. */
export interface ClientWire {
  /** The client's UUID primary key. */
  id: string;
  /** The company name. */
  name: string;
  /**
   * The contact email, or `null` when the source record had no valid
   * address. The backend validates this as an `EmailStr`, so it is either a
   * well-formed address or `null` — never a malformed string.
   */
  contact_email: string | null;
  contact_phone: string | null;
  address: string | null;
  /**
   * The legacy SDS/AOF customer account code (e.g. `"GL/7001-106"`).
   *
   * NOT unique — the customer master repeats a handful of codes, so this
   * cannot be used as an identity.
   */
  code: string | null;
  /**
   * The legacy SDS/AOF customer account number (e.g. `"1130135"`).
   *
   * Also NOT unique in the source data.
   */
  financial_account: string | null;
  /** The named contact on the account. */
  contact_person: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------

export interface ClientCreateWire {
  name: string;
  contact_email?: string | null;
  contact_phone?: string | null;
  address?: string | null;
  code?: string | null;
  financial_account?: string | null;
  contact_person?: string | null;
  is_active?: boolean;
}

export interface ClientUpdateWire {
  name?: string;
  contact_email?: string | null;
  contact_phone?: string | null;
  address?: string | null;
  code?: string | null;
  financial_account?: string | null;
  contact_person?: string | null;
  is_active?: boolean;
}

// ---------------------------------------------------------------------------
// Filters and pages
// ---------------------------------------------------------------------------

export interface ClientFilters {
  /** Matches the company name OR the contact email. */
  search?: string;
  is_active?: boolean;
  /** 1–200. Backend default 50. */
  limit?: number;
  offset?: number;
}

export interface ClientPage<T> {
  items: T[];
  pagination: Pagination;
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

/** GET /clients — list with filters + limit/offset pagination. */
export async function listClients(
  filters: ClientFilters = {},
): Promise<ClientPage<ClientWire>> {
  const env = await apiFetch<SuccessEnvelope<ClientWire[]>>(
    `/clients${buildQuery(filters)}`,
  );
  const { items, pagination } = unwrapPage(env);
  return { items, pagination };
}

/** GET /clients/{id} — one client. */
export function getClient(id: string): Promise<ClientWire> {
  return unwrap<ClientWire>(`/clients/${encodeURIComponent(id)}`);
}

/** POST /clients — create. */
export function createClient(body: ClientCreateWire): Promise<ClientWire> {
  return unwrap<ClientWire>("/clients", { method: "POST", body });
}

/** PATCH /clients/{id} — partial update. */
export function updateClient(
  id: string,
  body: ClientUpdateWire,
): Promise<ClientWire> {
  return unwrap<ClientWire>(`/clients/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body,
  });
}

/** DELETE /clients/{id} — remove the client. */
export function deleteClient(id: string): Promise<{ message: string }> {
  return unwrap<{ message: string }>(
    `/clients/${encodeURIComponent(id)}`,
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

function buildQuery(filters: ClientFilters): string {
  const params = new URLSearchParams();
  if (filters.search && filters.search.trim()) {
    params.set("search", filters.search.trim());
  }
  if (typeof filters.is_active === "boolean") {
    params.set("is_active", String(filters.is_active));
  }
  if (typeof filters.limit === "number") {
    params.set("limit", String(filters.limit));
  }
  if (typeof filters.offset === "number") {
    params.set("offset", String(filters.offset));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}
