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
