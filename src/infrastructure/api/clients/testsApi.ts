/**
 * Sample-tests API — typed client for the `/api/v1/samples/{id}/tests`
 * surface.
 *
 * All calls flow through `apiFetch` (Bearer auth, JSON envelopes, structured
 * ApiError). The client is activated by the HTTP repository adapter, which
 * the DI container selects when `VITE_USE_API=true`.
 *
 * WIRE FORMAT: every field is snake_case, mirroring the backend's `TestOut`
 * / `TestCreate` schemas. The mapping from wire to domain (`Test`) happens
 * in the repository adapter, not here — this module is the wire contract,
 * and only the wire contract.
 *
 * THE ORGANISED NUMBER IS THE ID: like the samples surface, the wire's
 * `sample_id` is a UUID but every `{sample_id}` path parameter accepts
 * either the organised number (`FD-2026-0001`) or the UUID. The SPA
 * addresses samples by the number it displays, so that is what is sent.
 *
 * WHAT THE BACKEND HOLDS: the scientific content — the name, the method,
 * the result, the specification and the PARAMETERS (the analytical limits
 * the TEST LIST catalogue resolved). What it does NOT hold is the approval
 * workflow (status, history, sign-off slots, the analyst list): those have
 * no column and are the SPA's own record. See `domain/sample/model.ts`.
 */

import { fetchEnvelope } from "@/infrastructure/api/api";

// ---------------------------------------------------------------------------
// Wire types
// ---------------------------------------------------------------------------

/**
 * One analytical parameter, as stored on the wire.
 *
 * The backend stores the parameter set as a JSON array of objects, so this
 * is the wire's own shape — it mirrors the domain's `ParameterValue` but
 * without the compiler enforcing it, because the column is untyped JSON.
 */
export interface ParameterWire {
  id: string;
  name: string;
  /** The recorded result. Empty until the analyst fills it in. */
  value: string;
  unit: string;
  min: number | null;
  max: number | null;
  /** Numeric for Range/Max/Min limits, textual for Pass / Fail limits. */
  target?: number | string | null;
  limitType?: string;
  mu?: string | null;
  method?: string | null;
  reference?: string | null;
  status: string;
  note?: string | null;
}

/** `GET /samples/{id}/tests` → 200, one row. */
export interface TestWire {
  id: string;
  sample_id: string;
  name: string;
  method: string | null;
  result_value: string | null;
  result_unit: string | null;
  specification: string | null;
  passed: boolean | null;
  /**
   * The analytical parameters, or null when the test has none.
   *
   * NULL rather than an empty array: a test with no resolved catalogue
   * entry is a different thing from a test whose parameter set is empty,
   * and the SPA flags the former ("No limits").
   */
  parameters: ParameterWire[] | null;
  analyst_user_id: string | null;
  performed_at: string;
  created_at: string;
  updated_at: string;
}

/**
 * The create payload.
 *
 * `parameters` is the whole point of this endpoint for the quotation
 * copy: the quotation line resolves against the TEST LIST catalogue into
 * a parameter set, and without a place to put it the limits existed only
 * in the browser.
 */
export interface TestCreateWire {
  name: string;
  method?: string | null;
  result_value?: string | null;
  result_unit?: string | null;
  specification?: string | null;
  passed?: boolean | null;
  parameters?: ParameterWire[] | null;
  /**
   * The analyst the test is assigned to.
   *
   * OMITTED leaves the backend to attribute the test to the caller, which is
   * what every pre-existing client relies on. The server validates a supplied
   * id against its own assignable-staff rules, so this is not a free-form FK.
   */
  analyst_user_id?: string | null;
}

/** The PATCH payload — every field is optional. */
export interface TestUpdateWire {
  name?: string;
  method?: string | null;
  result_value?: string | null;
  result_unit?: string | null;
  specification?: string | null;
  passed?: boolean | null;
  parameters?: ParameterWire[] | null;
}

/**
 * The per-PARAMETER PATCH payload — `PATCH /tests/{id}/parameters/{param_id}`.
 *
 * Why this exists alongside `TestUpdateWire.parameters`: that one replaces
 * the WHOLE array, so two operators editing different rows of one test
 * overwrote each other. This one touches a single row and leaves its
 * siblings alone.
 *
 * ABSENT ≠ NULL. A field that is not present is left alone by the server;
 * an explicit `null` CLEARS it. So the caller sends only what the operator
 * actually changed — that is the whole point.
 *
 * The server's `TestParameterPatch` is `extra="forbid"`, so a misspelled
 * field is a 422 rather than a silently ignored write.
 *
 * `limit_type` is sent snake_case (the wire policy); the server maps it
 * onto the stored row's `limitType` key. The other field names are
 * identical on both sides.
 */
export interface TestParameterPatchWire {
  min?: number | null;
  max?: number | null;
  target?: number | string | null;
  limit_type?: string | null;
  unit?: string | null;
  mu?: string | null;
  reference?: string | null;
  value?: string | null;
  status?: string | null;
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

/**
 * GET /samples/{id}/tests — the sample's test list.
 *
 * `sampleId` accepts the organised number or the UUID.
 */
export function listSampleTests(sampleId: string): Promise<TestWire[]> {
  return fetchEnvelope<TestWire[]>(
    `/samples/${encodeURIComponent(sampleId)}/tests`,
  );
}

/** POST /samples/{id}/tests — add one test to a sample. */
export function createSampleTest(
  sampleId: string,
  body: TestCreateWire,
): Promise<TestWire> {
  return fetchEnvelope<TestWire>(
    `/samples/${encodeURIComponent(sampleId)}/tests`,
    { method: "POST", body },
  );
}

/** PATCH /tests/{id} — patch a test's content. */
export function updateSampleTest(
  testId: string,
  body: TestUpdateWire,
): Promise<TestWire> {
  return fetchEnvelope<TestWire>(`/tests/${encodeURIComponent(testId)}`, {
    method: "PATCH",
    body,
  });
}

/** DELETE /tests/{id} — delete one test and its attachments. */
export function deleteSampleTest(testId: string): Promise<{ message: string }> {
  return fetchEnvelope<{ message: string }>(
    `/tests/${encodeURIComponent(testId)}`,
    { method: "DELETE" },
  );
}

/**
 * PATCH /tests/{id}/parameters/{parameter_id} — patch ONE parameter row.
 *
 * `parameterId` is the stored row's own id (`"P-1"`), NOT a UUID — the
 * `parameters` column holds the TEST LIST catalogue's ids. It is
 * URL-encoded for the same reason every other path segment here is.
 *
 * The response is the whole `TestWire`, so the caller can replace its
 * cached test in one step.
 */
export function patchTestParameter(
  testId: string,
  parameterId: string,
  body: TestParameterPatchWire,
): Promise<TestWire> {
  return fetchEnvelope<TestWire>(
    `/tests/${encodeURIComponent(testId)}/parameters/${encodeURIComponent(
      parameterId,
    )}`,
    { method: "PATCH", body },
  );
}
