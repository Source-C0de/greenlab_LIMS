/**
 * HTTP `WorkOrderRepository` adapter — wire ↔ domain mapping and error
 * mapping.
 *
 * Two things are worth testing here and nothing else:
 *
 *  1. **The mapping.** The backend speaks snake_case; the domain speaks
 *     camelCase. A mismatch is silent — the field simply arrives `undefined`
 *     and renders as blank. `column_name` → `columnName` is the sharpest
 *     case, because the backend column is `column_name` only because `column`
 *     is a SQL reserved word.
 *
 *  2. **The error mapping.** The adapter turns HTTP status codes into the
 *     domain's coarse error vocabulary. This is what lets the UI say "not
 *     found" instead of "HTTP 404", and what makes an illegal transition
 *     (400) distinguishable from an unauthorised one (403).
 *
 * The tests stub `fetch` and assert on the request the adapter actually made.
 */

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { httpWorkOrderRepository } from "@/infrastructure/api/repositories/workOrderRepository";
import { jsonResponse, envelope } from "@/infrastructure/api/__tests__/helpers";

const repo = httpWorkOrderRepository;

const WIRE_HEADER = {
  id: "3f2a9c11-0000-4000-8000-000000000001",
  code: "WO-2026-0001",
  client_id: "C-001",
  client_name: "Acme Industries",
  sample_type: "Water",
  sample_name: "Borehole A",
  description: "Routine panel",
  requested_by: "N. Al-Harbi",
  aof_number: "AOF-99120",
  received_via: "email",
  requested_at: "2026-03-01T08:00:00Z",
  stage: "csr_drafting",
  prepared_by_name: "Eng. Sara",
  prepared_by_position: "Senior Chemist",
  checked_by_name: null,
  checked_by_position: null,
  rejection_reason: null,
  created_by_user_id: "R-001",
  created_at: "2026-03-01T08:00:00Z",
  updated_at: "2026-03-02T09:30:00Z",
};

const WIRE_ROW = {
  id: "row-1",
  work_order_id: "3f2a9c11-0000-4000-8000-000000000001",
  test_required: "pH @ 25C",
  technique_instrument: "pH meter",
  status: "applicable",
  reference: "SM-001",
  number_of_samples: "2",
  column_name: "C-1",
  std: "4.5-5.5",
  chemical_reagent: "Buffer 7",
  time_frame: "24h",
  position: 0,
  created_at: "2026-03-01T08:00:00Z",
  updated_at: "2026-03-01T08:00:00Z",
};

const WIRE_HISTORY = {
  id: "hist-1",
  work_order_id: "3f2a9c11-0000-4000-8000-000000000001",
  from_stage: "csr_drafting",
  to_stage: "te_pending",
  changed_by_user_id: "R-002",
  changed_by_name: "Eng. Sara",
  changed_by_role: "lab_manager",
  note: "Submitted for review",
  changed_at: "2026-03-03T10:00:00Z",
};

const WIRE_ATTACHMENT = {
  id: "att-1",
  work_order_id: "3f2a9c11-0000-4000-8000-000000000001",
  name: "request-form.pdf",
  size_bytes: 2048,
  content_type: "application/pdf",
  added_by_user_id: "R-001",
  added_at: "2026-03-01T08:05:00Z",
};

function stubFetch(
  handler: (url: string, init?: RequestInit) => Response,
): ReturnType<typeof vi.fn> {
  const fn = vi.fn(async (url: string, init?: RequestInit) => handler(url, init));
  vi.stubGlobal("fetch", fn);
  return fn;
}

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
  return {
    url: String(call[0]),
    method: init.method ?? "GET",
    body,
  };
}

beforeEach(() => {
  vi.stubEnv("VITE_USE_API", "true");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("list", () => {
  it("maps the wire page onto the domain page", async () => {
    stubFetch(() =>
      jsonResponse({
        data: [WIRE_HEADER],
        meta: { pagination: { limit: 50, offset: 0, total: 1 } },
      }),
    );

    const result = await repo.list({ limit: 50, offset: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.total).toBe(1);
    expect(result.value.limit).toBe(50);
    expect(result.value.offset).toBe(0);
    expect(result.value.items).toHaveLength(1);

    const wo = result.value.items[0];
    expect(wo.id).toBe("WO-2026-0001");
    expect(wo.clientId).toBe("C-001");
    expect(wo.clientName).toBe("Acme Industries");
    expect(wo.aofNumber).toBe("AOF-99120");
    expect(wo.receivedVia).toBe("email");
    expect(wo.stage).toBe("csr_drafting");
    expect(wo.requestedAt).toBe("2026-03-01T08:00:00Z");
  });

  it("seeds the child collections empty for a list row", async () => {
    // The backend's list schema carries no children — `WorkOrderOut` has no
    // `test_rows`. The domain model requires them, so they must be `[]`,
    // never `undefined`.
    stubFetch(() =>
      jsonResponse({
        data: [WIRE_HEADER],
        meta: { pagination: { limit: 50, offset: 0, total: 1 } },
      }),
    );

    const result = await repo.list();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const wo = result.value.items[0];
    expect(wo.testRows).toEqual([]);
    expect(wo.stageHistory).toEqual([]);
    expect(wo.attachments).toEqual([]);
  });

  it("sends the filters as the backend's query parameters", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({
        data: [],
        meta: { pagination: { limit: 10, offset: 20, total: 0 } },
      }),
    );

    await repo.list({
      search: "acme",
      stage: "te_pending",
      clientId: "C-001",
      fromDate: "2026-01-01",
      toDate: "2026-12-31",
      limit: 10,
      offset: 20,
    });

    const url = lastRequest(fetchMock).url;
    expect(url).toContain("q=acme");
    expect(url).toContain("stage=te_pending");
    expect(url).toContain("client_id=C-001");
    expect(url).toContain("date_from=2026-01-01");
    expect(url).toContain("date_to=2026-12-31");
    expect(url).toContain("limit=10");
    expect(url).toContain("offset=20");
  });
});

describe("get", () => {
  it("addresses a client request by its human code, not its UUID", async () => {
    // The domain's `id` is the code (`WO-2026-0001`) — that is what the
    // list shows, what the detail route links to, and what the mock store
    // used. The backend's `id` is the UUID. The API accepts BOTH, so the
    // adapter may keep the human-facing code as the domain id and still
    // address the right row.
    const fetchMock = stubFetch(() =>
      jsonResponse(
        envelope({
          ...WIRE_HEADER,
          test_rows: [],
          stage_history: [],
          attachments: [],
        }),
      ),
    );

    const result = await repo.get("WO-2026-0001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.id).toBe("WO-2026-0001");

    const req = lastRequest(fetchMock);
    expect(req.url).toContain("/client-requests/WO-2026-0001");
  });

  it("maps the detail aggregate, including all three children", async () => {
    stubFetch(() =>
      jsonResponse(
        envelope({
          ...WIRE_HEADER,
          test_rows: [WIRE_ROW],
          stage_history: [WIRE_HISTORY],
          attachments: [WIRE_ATTACHMENT],
        }),
      ),
    );

    const result = await repo.get("WO-2026-0001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const wo = result.value;

    expect(wo.testRows).toHaveLength(1);
    const row = wo.testRows[0];
    expect(row.testRequired).toBe("pH @ 25C");
    expect(row.techniqueInstrument).toBe("pH meter");
    expect(row.status).toBe("applicable");
    expect(row.numberOfSamples).toBe("2");
    // The sharpest mapping: `column_name` on the wire, `columnName` in the
    // domain. The backend column is `column_name` because `column` is a SQL
    // reserved word.
    expect(row.columnName).toBe("C-1");
    expect(row.chemicalReagent).toBe("Buffer 7");
    expect(row.timeFrame).toBe("24h");
    expect(row.position).toBe(0);

    expect(wo.stageHistory).toHaveLength(1);
    const entry = wo.stageHistory[0];
    expect(entry.id).toBe("hist-1");
    expect(entry.stage).toBe("te_pending");
    expect(entry.fromStage).toBe("csr_drafting");
    expect(entry.byUserName).toBe("Eng. Sara");
    expect(entry.byUserRole).toBe("lab_manager");
    expect(entry.at).toBe("2026-03-03T10:00:00Z");

    expect(wo.attachments).toHaveLength(1);
    const att = wo.attachments[0];
    expect(att.id).toBe("att-1");
    expect(att.name).toBe("request-form.pdf");
    expect(att.size).toBe(2048);
    expect(att.contentType).toBe("application/pdf");
    expect(att.addedAt).toBe("2026-03-01T08:05:00Z");
  });

  it("passes a null content type through as null, not the string 'null'", async () => {
    stubFetch(() =>
      jsonResponse(
        envelope({
          ...WIRE_HEADER,
          test_rows: [],
          stage_history: [],
          attachments: [{ ...WIRE_ATTACHMENT, content_type: null }],
        }),
      ),
    );
    const result = await repo.get("WO-2026-0001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.attachments[0].contentType).toBeNull();
  });
});

describe("create", () => {
  it("posts the header and returns the human code as the id", async () => {
    const fetchMock = stubFetch(() => jsonResponse(envelope(WIRE_HEADER)));

    const result = await repo.create({
      clientId: "C-001",
      clientName: "Acme Industries",
      sampleType: "Water",
      sampleName: "Borehole A",
      receivedVia: "email",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.id).toBe("WO-2026-0001");

    const req = lastRequest(fetchMock);
    expect(req.method).toBe("POST");
    expect(req.body).toMatchObject({
      client_id: "C-001",
      client_name: "Acme Industries",
      sample_type: "Water",
      sample_name: "Borehole A",
      received_via: "email",
    });
  });

  it("creates the child rows through their own endpoints", async () => {
    const fetchMock = stubFetch((url) => {
      if (url.includes("/test-rows")) return jsonResponse(envelope(WIRE_ROW));
      if (url.includes("/attachments")) {
        return jsonResponse(envelope(WIRE_ATTACHMENT));
      }
      return jsonResponse(envelope(WIRE_HEADER));
    });

    const result = await repo.create({
      clientName: "Acme Industries",
      receivedVia: "email",
      testRows: [
        {
          testRequired: "pH @ 25C",
          techniqueInstrument: "pH meter",
          status: "applicable",
          reference: "SM-001",
          numberOfSamples: "2",
          columnName: "C-1",
          std: "",
          chemicalReagent: "",
          timeFrame: "",
        },
      ],
      attachments: [
        {
          name: "request-form.pdf",
          size: 2048,
          contentType: "application/pdf",
          file: new File(["request-form"], "request-form.pdf", {
            type: "application/pdf",
          }),
        },
      ],
    });

    expect(result.ok).toBe(true);
    const calls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(calls.some((u) => u.includes("/test-rows"))).toBe(true);
    expect(calls.some((u) => u.includes("/attachments"))).toBe(true);
  });

  it("reports an error rather than pretending a partially-created order succeeded", async () => {
    stubFetch((url) => {
      if (url.includes("/test-rows")) {
        return jsonResponse(
          { error: { code: "bad_request", message: "Row rejected" } },
          400,
        );
      }
      return jsonResponse(envelope(WIRE_HEADER));
    });

    const result = await repo.create({
      clientName: "Acme Industries",
      receivedVia: "email",
      testRows: [
        {
          testRequired: "pH",
          techniqueInstrument: "",
          status: "applicable",
          reference: "",
          numberOfSamples: "1",
          columnName: "",
          std: "",
          chemicalReagent: "",
          timeFrame: "",
        },
      ],
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("validation_failed");
  });
});

describe("transition", () => {
  it("posts the stage, note and rejection reason in snake_case", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse(
        envelope({
          ...WIRE_HISTORY,
          from_stage: "te_pending",
          to_stage: "te_rejected",
        }),
      ),
    );

    const result = await repo.transition("WO-2026-0001", {
      toStage: "te_rejected",
      note: "Missing method",
      rejectionReason: "Method not specified",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.stage).toBe("te_rejected");
    expect(result.value.fromStage).toBe("te_pending");

    const req = lastRequest(fetchMock);
    expect(req.method).toBe("POST");
    expect(req.body).toEqual({
      to_stage: "te_rejected",
      note: "Missing method",
      rejection_reason: "Method not specified",
    });
  });

  it("sends null rather than omitting the optional fields", async () => {
    const fetchMock = stubFetch(() => jsonResponse(envelope(WIRE_HISTORY)));
    await repo.transition("WO-2026-0001", { toStage: "te_pending" });
    const req = lastRequest(fetchMock);
    expect(req.body).toEqual({
      to_stage: "te_pending",
      note: null,
      rejection_reason: null,
    });
  });
});

describe("test rows", () => {
  it("sends a row draft as snake_case wire fields", async () => {
    const fetchMock = stubFetch(() => jsonResponse(envelope(WIRE_ROW)));

    const result = await repo.addTestRow("WO-2026-0001", {
      testRequired: "pH @ 25C",
      techniqueInstrument: "pH meter",
      status: "applicable",
      reference: "SM-001",
      numberOfSamples: "2",
      columnName: "C-1",
      std: "4.5-5.5",
      chemicalReagent: "Buffer 7",
      timeFrame: "24h",
    });

    expect(result.ok).toBe(true);
    const req = lastRequest(fetchMock);
    expect(req.method).toBe("POST");
    expect(req.body).toEqual({
      test_required: "pH @ 25C",
      technique_instrument: "pH meter",
      status: "applicable",
      reference: "SM-001",
      number_of_samples: "2",
      column_name: "C-1",
      std: "4.5-5.5",
      chemical_reagent: "Buffer 7",
      time_frame: "24h",
    });
  });

  it("removes a row with DELETE", async () => {
    const fetchMock = stubFetch(() => jsonResponse({}, 204));
    const result = await repo.removeTestRow("WO-2026-0001", "row-1");
    expect(result.ok).toBe(true);
    const req = lastRequest(fetchMock);
    expect(req.method).toBe("DELETE");
    expect(req.url).toContain("/test-rows/row-1");
  });
});

describe("error mapping", () => {
  async function errorCodeFor(
    status: number,
    body: unknown = {
      error: { code: "bad_request", message: "nope" },
    },
  ): Promise<string | undefined> {
    stubFetch(() => jsonResponse(body, status));
    const result = await repo.get("WO-2026-0001");
    expect(result.ok).toBe(false);
    if (result.ok) return undefined;
    return result.error.code;
  }

  it("maps 404 to not_found", async () => {
    expect(await errorCodeFor(404)).toBe("not_found");
  });

  it("maps 400 to validation_failed", async () => {
    // This is the illegal-transition case: the backend raises `BadRequest`
    // for a state-machine violation, never 422.
    expect(await errorCodeFor(400)).toBe("validation_failed");
  });

  it("maps 422 to validation_failed", async () => {
    expect(await errorCodeFor(422)).toBe("validation_failed");
  });

  it("maps 401 to unauthorized", async () => {
    expect(await errorCodeFor(401)).toBe("unauthorized");
  });

  it("maps 403 to forbidden", async () => {
    // This is the unauthorised technical-evaluation decision case.
    expect(await errorCodeFor(403)).toBe("forbidden");
  });

  it("maps 409 to conflict", async () => {
    expect(await errorCodeFor(409)).toBe("conflict");
  });

  it("maps 5xx to network", async () => {
    expect(await errorCodeFor(500)).toBe("network");
    expect(await errorCodeFor(503)).toBe("network");
  });

  it("never throws — every failure is an Err result", async () => {
    // The port's contract: the repository returns a Result, it does not
    // raise. A thrown error would escape to the nearest `try`, which is
    // rarely the layer that knows how to render it.
    stubFetch(() => {
      throw new Error("socket hang up");
    });
    const result = await repo.get("WO-2026-0001");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("network");
  });
});

describe("listStages", () => {
  it("maps the catalogue entry's snake_case fields", async () => {
    stubFetch(() =>
      jsonResponse(
        envelope([
          {
            value: "te_pending",
            order: 2,
            next_stages: ["te_approved", "te_rejected"],
            is_te_decision: false,
          },
        ]),
      ),
    );

    const result = await repo.listStages();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value[0].value).toBe("te_pending");
    expect(result.value[0].order).toBe(2);
    expect(result.value[0].nextStages).toEqual(["te_approved", "te_rejected"]);
    expect(result.value[0].isTeDecision).toBe(false);
  });
});

describe("previewAttachment", () => {
  /** A binary response stand-in — the content endpoint streams raw bytes. */
  function blobResponse(bytes: Blob, status = 200) {
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: {
        get: (name: string) =>
          name.toLowerCase() === "content-type" ? bytes.type : null,
      },
      json: async () => ({}),
      text: async () => "",
      blob: async () => bytes,
    } as unknown as Response;
  }

  it("returns the bytes, the content type and the size", async () => {
    const bytes = new Blob(["hello"], { type: "text/plain" });
    stubFetch(() => blobResponse(bytes));

    const result = await repo.previewAttachment("WO-2026-0001", "att-1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.blob).toBeInstanceOf(Blob);
    expect(await result.value.blob.text()).toBe("hello");
    expect(result.value.contentType).toBe("text/plain");
    expect(result.value.size).toBe(5);
  });

  it("requests the content endpoint for the given attachment", async () => {
    const fetchMock = stubFetch(() =>
      blobResponse(new Blob(["x"], { type: "application/pdf" })),
    );

    await repo.previewAttachment("WO-2026-0001", "att-1");

    const url = lastRequest(fetchMock).url;
    expect(url).toContain("/client-requests/WO-2026-0001");
    expect(url).toContain("/attachments/att-1");
    expect(url).toContain("/content");
  });

  it("returns a null content type when the server sends none", async () => {
    stubFetch(() => blobResponse(new Blob([], { type: "" })));

    const result = await repo.previewAttachment("WO-2026-0001", "att-1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.contentType).toBeNull();
  });

  it("maps a 404 to not_found", async () => {
    stubFetch(() =>
      jsonResponse({ error: { code: "not_found", message: "gone" } }, 404),
    );

    const result = await repo.previewAttachment("WO-2026-0001", "att-1");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });

  it("maps a 410 to not_found — the row survives but the object is gone", async () => {
    stubFetch(() =>
      jsonResponse({ error: { code: "gone", message: "file missing" } }, 410),
    );

    const result = await repo.previewAttachment("WO-2026-0001", "att-1");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });
});
