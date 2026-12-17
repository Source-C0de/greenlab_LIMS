/**
 * HTTP `SampleTestRepository` adapter — wire ↔ domain mapping.
 *
 * Four things are worth testing here:
 *
 *  1. **The sample is addressed by the ORGANISED NUMBER.** The SPA shows
 *     `FD-2026-0001` and puts it in the URL; the adapter must send that,
 *     not a UUID. (The backend accepts both.)
 *
 *  2. **The PARAMETERS survive the round trip.** They are the analytical
 *     limits the quotation resolution produced — the whole point of the
 *     copy. If they were dropped, the row would come back as an empty
 *     "—" on reload.
 *
 *  3. **The workflow fields are filled with their documented defaults.**
 *     The backend stores no review status, no review history, no approval
 *     slots and no analyst LIST — so a server row maps to a `Test` with
 *     `reviewStatus: "draft"` and the rest at their defaults. This is an
 *     HONEST partial mapping, and the test says so.
 *
 *  4. **The error codes.** The `ApiError` → `RepositoryError` mapping is
 *     shared with the receiving adapter, so a 404 reads the same in both.
 *
 * These tests stub `fetch` and assert on the request the adapter actually
 * made. They run in a Node environment (no `window`), so they are immune to
 * the known jsdom `localStorage` failures.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { httpSampleTestRepository } from "@/infrastructure/api/repositories/sampleTestRepository";
import {
  envelope,
  jsonResponse,
  lastCall,
} from "@/infrastructure/api/__tests__/helpers";
import type { Test } from "@/domain/sample/model";

const repo = httpSampleTestRepository;

/** A test as the backend sends it, with its resolved parameters. */
const WIRE = {
  id: "3f2a9c11-0000-4000-8000-0000000000aa",
  sample_id: "3f2a9c11-0000-4000-8000-0000000000bb",
  name: "E.coli",
  method: "AOAC 989.05",
  result_value: null,
  result_unit: null,
  specification: null,
  passed: null,
  parameters: [
    {
      id: "P-1",
      name: "E.coli",
      value: "",
      unit: "cfu/g",
      min: null,
      max: 0,
      target: null,
      limitType: "Max Only",
      mu: null,
      method: "AOAC 989.05",
      reference: "Standard Methods 9222B",
      status: "pending",
      note: null,
    },
  ],
  analyst_user_id: "3f2a9c11-0000-4000-8000-0000000000cc",
  performed_at: "2026-01-05T08:00:00Z",
  created_at: "2026-01-05T08:00:00Z",
  updated_at: "2026-01-05T08:00:00Z",
};

/** A domain test, as the quotation resolution builds it. */
const DOMAIN: Test = {
  id: "T-1",
  sampleId: "FD-2026-0001",
  name: "E.coli",
  category: "From Quotation",
  method: "AOAC 989.05",
  assignedTo: null,
  assignedAnalysts: [],
  reviewStatus: "draft",
  parameters: [
    {
      id: "P-1",
      name: "E.coli",
      value: "",
      unit: "cfu/g",
      min: null,
      max: 0,
      target: null,
      limitType: "Max Only",
      mu: undefined,
      method: "AOAC 989.05",
      reference: "Standard Methods 9222B",
      status: "pending",
      note: undefined,
    },
  ],
  reviewHistory: [],
  approvals: { lab_supervisor: null, tech_manager: null, qa: null },
  createdAt: "2026-01-05T08:00:00Z",
  updatedAt: "2026-01-05T08:00:00Z",
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the HTTP SampleTestRepository", () => {
  it("lists a sample's tests, addressed by the ORGANISED NUMBER", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(envelope([WIRE])));

    const result = await repo.list("FD-2026-0001");

    expect(result.ok).toBe(true);
    const { url, init } = lastCall();
    expect(url).toContain("/samples/FD-2026-0001/tests");
    // `fetch` defaults to GET — the client sends no explicit method.
    expect(init.method ?? "GET").toBe("GET");
  });

  it("maps the wire's parameters onto the domain's — the limits survive", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(envelope([WIRE])));

    const result = await repo.list("FD-2026-0001");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value[0].parameters).toHaveLength(1);
    expect(result.value[0].parameters[0]).toMatchObject({
      name: "E.coli",
      unit: "cfu/g",
      min: null,
      max: 0,
      reference: "Standard Methods 9222B",
    });
  });

  it("fills the WORKFLOW fields with their documented defaults", async () => {
    // The backend stores no review status, no review history, no approval
    // slots and no analyst list — so the mapped row carries the defaults,
    // rather than claiming a workflow the server never saw.
    vi.mocked(fetch).mockResolvedValue(jsonResponse(envelope([WIRE])));

    const result = await repo.list("FD-2026-0001");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value[0].reviewStatus).toBe("draft");
    expect(result.value[0].reviewHistory).toEqual([]);
    expect(result.value[0].approvals).toEqual({
      lab_supervisor: null,
      tech_manager: null,
      qa: null,
    });
    expect(result.value[0].assignedAnalysts).toEqual([]);
    // The ONE analyst the backend does store is carried in `assignedTo`.
    expect(result.value[0].assignedTo).toBe(WIRE.analyst_user_id);
  });

  it("treats a NULL parameter set as no parameters", async () => {
    // NULL and an empty array are different things: a test with no
    // resolved catalogue entry has no parameters at all.
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse(envelope([{ ...WIRE, parameters: null }])),
    );

    const result = await repo.list("FD-2026-0001");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value[0].parameters).toEqual([]);
  });

  it("creates a test with its parameters, addressed by the sample number", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(envelope(WIRE), 201));

    const result = await repo.create("FD-2026-0001", DOMAIN);

    expect(result.ok).toBe(true);
    const { url, init } = lastCall();
    expect(url).toContain("/samples/FD-2026-0001/tests");
    expect(init.method).toBe("POST");
    const body = init.body as unknown as { parameters: unknown[] };
    // The limits went onto the wire — this is the whole point of the copy.
    expect(body.parameters).toHaveLength(1);
    expect(body.parameters[0]).toMatchObject({ name: "E.coli", max: 0 });
  });

  it("sends NO parameters key when the test has none", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(envelope(WIRE), 201));

    await repo.create("FD-2026-0001", { ...DOMAIN, parameters: [] });

    const { init } = lastCall();
    const body = init.body as unknown as { parameters: unknown };
    expect(body.parameters).toBeNull();
  });

  it("sends only the fields the backend STORES on create", async () => {
    // The workflow fields have no backend column, so they are not sent.
    vi.mocked(fetch).mockResolvedValue(jsonResponse(envelope(WIRE), 201));

    await repo.create("FD-2026-0001", DOMAIN);

    const { init } = lastCall();
    const body = init.body as unknown as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual([
      "method",
      "name",
      "parameters",
      "passed",
      "result_unit",
      "result_value",
      "specification",
    ]);
  });

  it("patches a test at /tests/{id}", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(envelope(WIRE)));

    const result = await repo.update(WIRE.id, { name: "Renamed" });

    expect(result.ok).toBe(true);
    const { url, init } = lastCall();
    expect(url).toContain(`/tests/${WIRE.id}`);
    expect(init.method).toBe("PATCH");
    expect(init.body).toEqual({ name: "Renamed" });
  });

  it("maps a 404 to NOT FOUND", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ error: { message: "Sample not found" } }, 404),
    );

    const result = await repo.list("FD-NOPE-0001");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });

  it("maps a 403 to FORBIDDEN", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ error: { message: "Not allowed" } }, 403),
    );

    const result = await repo.create("FD-2026-0001", DOMAIN);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("forbidden");
  });

  it("deletes a test at DELETE /tests/{id}", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse(envelope({ message: "Test deleted" })),
    );

    const result = await repo.remove(WIRE.id);

    expect(result.ok).toBe(true);
    const { url, init } = lastCall();
    expect(url).toContain(`/tests/${WIRE.id}`);
    expect(init.method).toBe("DELETE");
  });

  it("maps a delete 404 to NOT FOUND", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ error: { message: "Test not found" } }, 404),
    );

    const result = await repo.remove(WIRE.id);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });
});
