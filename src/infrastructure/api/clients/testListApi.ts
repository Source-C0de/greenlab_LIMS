/**
 * Test List API — typed client for `GET/POST/PATCH/DELETE /api/v1/test-list`.
 *
 * All calls flow through `apiFetch` (Bearer auth, JSON envelopes, structured
 * ApiError). Activated via `VITE_USE_API=true`; the consuming page branches
 * on `isApiEnabled()` so the rest of the app stays mock-only.
 *
 * Row shape mirrors the backend's `TestListOut` — a FLAT row where each record
 * is one parameter measurement (unlike the mock `TestMaster`, which nests N
 * parameters inside a test via `parameterDetails`).
 */

import { apiFetch, fetchEnvelope } from "@/infrastructure/api/api";
import { buildQuery } from "@/infrastructure/api/query";
import { extractValidationIssues, unwrapPage, type Pagination, type SuccessEnvelope } from "@/infrastructure/api/response";

// ---------------------------------------------------------------------------
// Types — mirror the backend's TestListOut / TestListCreate / TestListUpdate
// ---------------------------------------------------------------------------

/** `GET /test-list` → 200. */
export interface TestListItem {
  /** UUID — used in GET/PATCH/DELETE URLs. */
  id: string;
  /** Natural key, e.g. `GL-TL-001`. Rendered as the "ID" column. */
  code: string;
  /** Free-text spec tag, e.g. `FOOD`, `WATER`. Nullable. */
  spec: string | null;
  /** The parameter being measured, e.g. `pH`, `E.coli`. */
  parameter: string;
  /** Measurement uncertainty, e.g. `±0.05`. Nullable. */
  mu: string | null;
  /** Method / standard reference, e.g. `ISO 6579-1`. Nullable. */
  reference: string | null;
  /** The acceptance limit, e.g. `6.5 - 8.5`, `Absent`. Nullable. */
  limit_value: string | null;
  /** Soft-disable flag. `false` rows are hidden from active views. */
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/**
 * `GET /test-list` → 200.
 *
 * The window is `{limit, offset, total}` — the shared wire type. The items
 * live in `data` and the window in `meta.pagination` on the wire; the
 * `listTestList` call site unwraps both.
 */
export type { Pagination };

/** A page of catalogue rows plus the window they came from. */
export interface Paginated<T> {
  items: T[];
  pagination: Pagination;
}

/** `POST /test-list` body. `code` + `parameter` are required. */
export interface TestListCreate {
  code: string;
  parameter: string;
  spec?: string | null;
  mu?: string | null;
  reference?: string | null;
  limit_value?: string | null;
}

/** `PATCH /test-list/{id}` body. Every field optional (true partial patch). */
export interface TestListUpdate {
  code?: string;
  parameter?: string;
  spec?: string | null;
  mu?: string | null;
  reference?: string | null;
  limit_value?: string | null;
  is_active?: boolean;
}

/** `GET /test-list` query params. */
export interface TestListFilters {
  /** Case-insensitive substring over `code`, `parameter`, `spec` and `reference`. */
  search?: string;
  /** Exact match on `spec`. */
  spec?: string;
  is_active?: boolean;
  /** 1–200. Backend default 50. */
  limit?: number;
  offset?: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------


/**
 * Best-effort extract of an ApiError's message.
 *
 * Reads the canonical `error.message` (and `error.details.errors` for a
 * validation failure), falling back to the error's own message. Mirrors
 * `getErrorDetail` in `@/lib/testParametersApi` so the page's error toast
 * behaves identically across both API-backed catalogues.
 */
export function getTestListErrorDetail(err: unknown): {
  status: number;
  message: string;
} {
  if (err && typeof err === "object" && "status" in err && "body" in err) {
    const e = err as { status: number; body: unknown; message: string };
    const body = e.body;

    const issues = extractValidationIssues(body);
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

/** GET /test-list — list with filters + limit/offset pagination. */
export async function listTestList(
  filters: TestListFilters = {},
): Promise<Paginated<TestListItem>> {
  const env = await apiFetch<SuccessEnvelope<TestListItem[]>>(
    `/test-list${buildQuery(filters)}`,
  );
  const { items, pagination } = unwrapPage(env);
  return { items, pagination };
}

/**
 * GET /test-list — one spec's rows, paged through.
 *
 * The endpoint caps `limit` at 200 (`le=200` → 422 above it), so a spec with
 * more rows than that needs several requests. The pages are walked
 * SEQUENTIALLY — each one needs the previous page's `total` to know whether
 * another page exists.
 */
async function listSpecPages(spec: string): Promise<TestListItem[]> {
  const PAGE = 200;
  const items: TestListItem[] = [];
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;

  while (offset < total) {
    const page = await listTestList({ spec, limit: PAGE, offset });
    items.push(...page.items);
    total = page.pagination.total;
    // A page that comes back empty ends the walk even if `total` disagrees —
    // otherwise a wrong `total` would loop forever.
    if (page.items.length === 0) break;
    offset += page.items.length;
  }

  return items;
}

/**
 * GET /test-list — the whole catalogue, fetched ONE SPEC AT A TIME.
 *
 * WHY THIS EXISTS
 * ───────────────
 * The backend sorts the catalogue numerically on the tail of `code`:
 *
 *     ORDER BY CAST(substr(test_list.code, 7) AS INTEGER)
 *
 * (`lims_backend/app/domains/tests/service_catalogue.py:74-76`, with
 * `code_prefix_length = 7`.) A row whose `code` is shorter than 7 characters
 * makes `substr` return `''`, and `CAST('' AS INTEGER)` raises
 *
 *     invalid input syntax for type integer: ""
 *
 * which surfaces as a 500 for the WHOLE endpoint — the `ORDER BY` runs before
 * `LIMIT`/`OFFSET`, so the bad row breaks every page, at every offset.
 *
 * The backend applies `search` and `spec` to the statement BEFORE the sort
 * (`service_catalogue.py:111-137`), so a request whose result set EXCLUDES
 * the malformed row only ever sorts well-formed codes and returns 200.
 *
 * So the catalogue is fetched one `spec` at a time: every per-spec request
 * is filtered, so the malformed row is never sorted.
 *
 * This is a WORKAROUND, not a fix. The row is still in the database and the
 * endpoint is still broken for any other consumer. The durable fix is one
 * line in the backend — `NULLIF` the empty substring before casting — plus
 * deleting or renaming the malformed row.
 */
export async function listAllTestListBySpec(): Promise<TestListItem[]> {
  // Step 1 — discover the distinct `spec` values from a FILTERED request.
  //
  // The discovery request cannot be unfiltered (that is the 500), so it uses
  // a `search` that every well-formed code contains: the hyphen in
  // `GL-TM-2967`. The malformed `Test1` has no hyphen, so it is excluded —
  // which is exactly what we want, since it cannot be fetched at all.
  const discovery = await listTestList({
    search: "-",
    limit: 200,
    offset: 0,
  });

  const specValues = new Set<string>();
  for (const item of discovery.items) {
    if (item.spec) specValues.add(item.spec);
  }

  // Step 2 — fetch every spec, one filtered request each.
  //
  // Each request is filtered by `spec`, so the malformed row (whose `spec` is
  // empty) is never in a sorted result set. Pages are walked per spec so a
  // spec with more than 200 rows still comes back complete. A row belongs to
  // exactly one spec, so the per-spec results do not overlap.
  const perSpec = await Promise.all(
    [...specValues].map((spec) => listSpecPages(spec)),
  );

  return perSpec.flat();
}

/** GET /test-list/{id} — fetch one. */
export function getTestListItem(id: string): Promise<TestListItem> {
  return fetchEnvelope<TestListItem>(`/test-list/${encodeURIComponent(id)}`);
}

/** POST /test-list — create (admin only). */
export function createTestListItem(
  body: TestListCreate,
): Promise<TestListItem> {
  return fetchEnvelope<TestListItem>("/test-list", { method: "POST", body });
}

/** PATCH /test-list/{id} — partial update (admin only). */
export function updateTestListItem(
  id: string,
  body: TestListUpdate,
): Promise<TestListItem> {
  return fetchEnvelope<TestListItem>(`/test-list/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body,
  });
}

/** DELETE /test-list/{id} — hard delete, 204 (admin only). */
export function deleteTestListItem(id: string): Promise<void> {
  return fetchEnvelope<void>(`/test-list/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}