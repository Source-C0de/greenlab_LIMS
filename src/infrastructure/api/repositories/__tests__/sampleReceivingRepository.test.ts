/**
 * HTTP `SampleReceivingRepository` adapter — wire ↔ domain mapping.
 *
 * Four things are worth testing here:
 *
 *  1. **The organised number IS the id.** The wire's `code` (`FD-2026-0001`)
 *     is what the SPA shows, prints and puts in the URL. If the adapter
 *     mapped it to anything else, the table's ID column would show a UUID.
 *
 *  2. **The create payload carries no number.** The server allocates it from
 *     the sample type's prefix; a client-sent `code` would be a client-settable
 *     identity.
 *
 *  3. **The "NA" date convention.** The form uses a text input (a date
 *     input cannot express "NA"), so `"NA"` and `""` both go onto the wire as
 *     `null`.
 *
 *  4. **The error codes.** The `ApiError` → `RepositoryError` mapping must
 *     agree with the mock adapter's, or the UI's error handling differs
 *     between the two modes.
 *
 * The tests stub `fetch` and assert on the request the adapter actually
 * made. They run in a Node environment (no `window`), so they are immune to
 * the known jsdom `localStorage` failures.
 */

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { httpSampleReceivingRepository } from "@/infrastructure/api/repositories/sampleReceivingRepository";
import { jsonResponse, envelope } from "@/infrastructure/api/__tests__/helpers";

const repo = httpSampleReceivingRepository;

/** A sample as the backend sends it. */
const WIRE = {
  code: "FD-2026-0001",
  sample_type_id: "3f2a9c11-0000-4000-8000-000000000001",
  sample_type_name: "Food",
  client_id: "3f2a9c11-0000-4000-8000-000000000002",
  submitted_by_user_id: null,
  current_stage_id: "3f2a9c11-0000-4000-8000-000000000003",
  status: "received",
  reference_no: "REF-001",
  product_name: "Orange juice",
  product_qty: "12",
  storage_condition: "Ambient",
  batch_no: "B-2026-01",
  mfg_date: "2026-01-01",
  expiry_date: "2026-06-01",
  priority: "High",
  description: "Two crates, chilled on arrival.",
  received_at: "2026-01-05T08:00:00Z",
  completed_at: null,
  created_at: "2026-01-05T08:00:00Z",
  updated_at: "2026-01-05T08:00:00Z",
};

function stubFetch(
  handler: (url: string, init?: RequestInit) => Response,
): ReturnType<typeof vi.fn> {
  const fn = vi.fn(async (url: string, init?: RequestInit) => handler(url, init));
  vi.stubGlobal("fetch", fn);
  return fn;
}

/** The URL, method and parsed body of the most recent `fetch` call. */
function lastRequest(fetchMock: ReturnType<typeof vi.fn>): {
  url: string;
  method: string;
  body: Record<string, unknown> | null;
} {
  const call = fetchMock.mock.calls.at(-1);
  if (!call) throw new Error("fetch was not called");
  const init = (call[1] ?? {}) as RequestInit;
  let body: Record<string, unknown> | null = null;
  if (typeof init.body === "string") {
    body = JSON.parse(init.body) as Record<string, unknown>;
  }
  return { url: String(call[0]), method: init.method ?? "GET", body };
}

/** The reception fields the port's `create` takes. */
const INPUT = {
  clientId: "client-1",
  clientName: "",
  sampleTypeId: "type-1",
  sampleTypeName: "Food",
  referenceNo: "REF-001",
  productName: "Orange juice",
  productQty: "12",
  storageCondition: "Ambient",
  batchNo: "B-2026-01",
  mfgDate: "2026-01-01",
  expiryDate: "2026-06-01",
  priority: "Normal" as const,
  description: "Two crates, chilled on arrival.",
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the wire → domain mapping", () => {
  it("maps the organised number onto `id`", async () => {
    stubFetch(() => jsonResponse(envelope(WIRE)));
    const result = await repo.get("FD-2026-0001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.id).toBe("FD-2026-0001");
  });

  it("maps the reception fields and the resolved type name", async () => {
    stubFetch(() => jsonResponse(envelope(WIRE)));
    const result = await repo.get("FD-2026-0001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.productName).toBe("Orange juice");
    expect(result.value.productQty).toBe("12");
    expect(result.value.storageCondition).toBe("Ambient");
    expect(result.value.batchNo).toBe("B-2026-01");
    expect(result.value.referenceNo).toBe("REF-001");
    expect(result.value.description).toBe("Two crates, chilled on arrival.");
    expect(result.value.priority).toBe("High");
    expect(result.value.sampleTypeName).toBe("Food");
    expect(result.value.status).toBe("received");
  });

  it("maps a null date onto the empty string", async () => {
    stubFetch(() =>
      jsonResponse(envelope({ ...WIRE, mfg_date: null, expiry_date: null })),
    );
    const result = await repo.get("FD-2026-0001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.mfgDate).toBe("");
    expect(result.value.expiryDate).toBe("");
  });

  it("maps the backend's literal \"NA\" onto the empty string", async () => {
    // The backend may store the literal "NA" rather than null; the form
    // must not show "NA" twice.
    stubFetch(() =>
      jsonResponse(envelope({ ...WIRE, mfg_date: "NA", expiry_date: "NA" })),
    );
    const result = await repo.get("FD-2026-0001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.mfgDate).toBe("");
    expect(result.value.expiryDate).toBe("");
  });
});

describe("the domain → wire mapping", () => {
  it("never sends a number on the create payload", async () => {
    // The server allocates the organised number from the sample type's
    // prefix; a client-sent code would be a client-settable identity.
    const fetchMock = stubFetch(() => jsonResponse(envelope(WIRE), 201));
    await repo.create(INPUT);
    const { method, body } = lastRequest(fetchMock);
    expect(method).toBe("POST");
    expect(body).not.toHaveProperty("code");
  });

  it("sends every reception field on the create payload", async () => {
    const fetchMock = stubFetch(() => jsonResponse(envelope(WIRE), 201));
    await repo.create(INPUT);
    const { body } = lastRequest(fetchMock);
    expect(body?.reference_no).toBe("REF-001");
    expect(body?.product_name).toBe("Orange juice");
    expect(body?.product_qty).toBe("12");
    expect(body?.storage_condition).toBe("Ambient");
    expect(body?.batch_no).toBe("B-2026-01");
    expect(body?.priority).toBe("Normal");
    expect(body?.description).toBe("Two crates, chilled on arrival.");
  });

  it("sends an empty date as null, not as \"\"", async () => {
    const fetchMock = stubFetch(() => jsonResponse(envelope(WIRE), 201));
    await repo.create({ ...INPUT, mfgDate: "", expiryDate: "NA" });
    const { body } = lastRequest(fetchMock);
    expect(body?.mfg_date).toBeNull();
    expect(body?.expiry_date).toBeNull();
  });

  it("omits an absent patch field rather than sending null", async () => {
    // The backend's PATCH schema treats an explicit `null` as "clear this
    // field" — so an absent field must stay absent.
    const fetchMock = stubFetch(() => jsonResponse(envelope(WIRE)));
    await repo.update("FD-2026-0001", { productName: "Apple juice" });
    const { method, body } = lastRequest(fetchMock);
    expect(method).toBe("PATCH");
    expect(body?.product_name).toBe("Apple juice");
    expect(body).not.toHaveProperty("reference_no");
    expect(body).not.toHaveProperty("batch_no");
  });
});

describe("the list route", () => {
  it("requests the paginated envelope", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({
        data: [WIRE],
        meta: { pagination: { limit: 20, offset: 0, total: 1 } },
      }),
    );
    const result = await repo.list({ limit: 20, offset: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.total).toBe(1);
    expect(result.value.items).toHaveLength(1);
    expect(result.value.items[0].id).toBe("FD-2026-0001");
    const { url } = lastRequest(fetchMock);
    expect(url).toContain("/api/v1/samples");
    expect(url).toContain("limit=20");
  });

  it("sends the filters as the wire vocabulary", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({
        data: [],
        meta: { pagination: { limit: 20, offset: 0, total: 0 } },
      }),
    );
    await repo.list({ clientId: "client-1", status: "received", limit: 20 });
    const { url } = lastRequest(fetchMock);
    expect(url).toContain("client_id=client-1");
    expect(url).toContain("status=received");
  });

  it("sends the date range as the wire vocabulary", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({
        data: [],
        meta: { pagination: { limit: 20, offset: 0, total: 0 } },
      }),
    );
    await repo.list({ fromDate: "2026-01-01", toDate: "2026-01-31" });
    const { url } = lastRequest(fetchMock);
    expect(url).toContain("date_from=2026-01-01");
    expect(url).toContain("date_to=2026-01-31");
  });

  it("never sends a free-text search parameter", async () => {
    // `GET /samples` has no `q` / `search` parameter — FastAPI rejects an
    // unknown one. The mock adapter honours `search`; this one cannot, so
    // the page narrows the rows it already holds instead. This is the
    // tripwire against "fixing" it with a parameter the backend rejects.
    const fetchMock = stubFetch(() =>
      jsonResponse({
        data: [],
        meta: { pagination: { limit: 20, offset: 0, total: 0 } },
      }),
    );
    await repo.list({ search: "apple" });
    const { url } = lastRequest(fetchMock);
    expect(url).not.toContain("search=");
    expect(url).not.toContain("q=");
  });

  it("maps the reception fields the list renders", async () => {
    stubFetch(() =>
      jsonResponse({
        data: [WIRE],
        meta: { pagination: { limit: 20, offset: 0, total: 1 } },
      }),
    );
    const result = await repo.list();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const row = result.value.items[0];
    expect(row.batchNo).toBe("B-2026-01");
    expect(row.productName).toBe("Orange juice");
    expect(row.referenceNo).toBe("REF-001");
    expect(row.sampleTypeName).toBe("Food");
    expect(row.status).toBe("received");
    expect(row.receivedDate).toBe("2026-01-05T08:00:00Z");
  });
});

describe("the error mapping", () => {
  it("maps a 404 to not_found", async () => {
    stubFetch(() =>
      jsonResponse({ error: { code: "not_found", message: "gone" } }, 404),
    );
    const result = await repo.get("FD-2026-9999");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });

  it("maps a 422 to validation_failed", async () => {
    stubFetch(() =>
      jsonResponse({ error: { code: "validation_error", message: "bad" } }, 422),
    );
    const result = await repo.create(INPUT);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("validation_failed");
  });

  it("maps a 403 to forbidden", async () => {
    stubFetch(() =>
      jsonResponse({ error: { code: "forbidden", message: "nope" } }, 403),
    );
    const result = await repo.create(INPUT);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("forbidden");
  });

  it("maps a 409 to conflict", async () => {
    stubFetch(() =>
      jsonResponse({ error: { code: "conflict", message: "dupe" } }, 409),
    );
    const result = await repo.create(INPUT);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("conflict");
  });

  it("maps a 500 to network", async () => {
    stubFetch(() =>
      jsonResponse({ error: { code: "internal", message: "boom" } }, 500),
    );
    const result = await repo.list();
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("network");
  });

  it("carries the field-level validation issues through", async () => {
    stubFetch(() =>
      jsonResponse(
        {
          error: {
            code: "validation_error",
            message: "invalid",
            details: { errors: [{ loc: ["body", "product_name"], msg: "bad" }] },
          },
        },
        422,
      ),
    );
    const result = await repo.create(INPUT);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("validation_failed");
    expect(result.error.issues?.[0]?.field).toBe("body.product_name");
  });
});
