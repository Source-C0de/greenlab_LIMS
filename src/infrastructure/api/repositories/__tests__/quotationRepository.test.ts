/**
 * HTTP `QuotationRepository` adapter — wire ↔ domain mapping and error
 * mapping.
 *
 * Four things are worth testing here:
 *
 *  1. **The two organised numbers.** The wire carries `code` (the issued
 *     number) AND `draft_code` (the draft number), exactly one of them set
 *     at a time. They map to the domain's `id` and `draftNumber`. A
 *     mismatch is silent — the table's ID column would show a draft
 *     number for an issued quotation.
 *
 *  2. **The `Numeric` columns.** The backend's `Numeric` columns arrive as
 *     STRINGS (`"12.50"`), because Pydantic renders a `Decimal` inside a
 *     model as a string rather than a float. The adapter must parse them to
 *     numbers.
 *
 *  3. **The money is sent as strings too.** The adapter's write path must
 *     put the money on the wire as strings, or the backend's `Decimal`
 *     parser will reject the payload.
 *
 *  4. **The error codes.** The adapter's `ApiError` → `RepositoryError`
 *     mapping must agree with the mock adapter's, or the UI's error
 *     handling differs between the two modes.
 *
 * The tests stub `fetch` and assert on the request the adapter actually
 * made. They run in a Node environment (no `window`), so they are immune to
 * the known jsdom `localStorage` failures.
 */

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { httpQuotationRepository } from "@/infrastructure/api/repositories/quotationRepository";
import { jsonResponse, envelope } from "@/infrastructure/api/__tests__/helpers";

const repo = httpQuotationRepository;

/** A DRAFT record as the backend sends it. */
const WIRE_DRAFT = {
  code: null,
  draft_code: "QUO-2026-D0001",
  status: "draft",
  client_id: "client-1",
  work_order_id: null,
  subject: "Water testing",
  notes: null,
  terms: "Terms",
  payment_terms: "Net 30",
  client_requirements: ["Provide 5 samples", "Send the CoA"],
  discount_type: "percent",
  discount_value: "10.00",
  vat_rate: "0.1500",
  subtotal: "200.00",
  discount_amount: "20.00",
  vat_amount: "27.00",
  total: "207.00",
  issue_date: "2026-01-01",
  valid_until: "2026-01-15",
  approved_by: null,
  created_by: "bdm",
  created_at: "2026-01-01T08:00:00Z",
  updated_at: "2026-01-02T09:30:00Z",
  line_items: [
    {
      id: "3f2a9c11-0000-4000-8000-000000000009",
      position: 0,
      source: "catalog",
      specification_id: null,
      name: "pH",
      spec_code: "SPEC-001",
      product_name: "Water",
      description: null,
      quantity: "2.000",
      unit_price: "100.00",
      line_total: "200.00",
    },
  ],
  client_snapshot: {
    id: "3f2a9c11-0000-4000-8000-000000000010",
    name_en: "Acme Ltd",
    name_ar: "شركة أكمي",
    vat_no: "300012345600003",
    address: "Exit 7",
    city: "Riyadh",
    mobile: "0500000000",
    building: null,
    area: null,
    postal_code: "11432",
    country: "Kingdom of Saudi Arabia",
    contact_person: null,
    email: null,
    phone: null,
  },
};

/** An ISSUED record as the backend sends it. */
const WIRE_ISSUED = {
  ...WIRE_DRAFT,
  code: "QUO-2026-0001",
  draft_code: null,
  status: "issued",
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

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the wire → domain mapping", () => {
  it("maps the draft number onto `draftNumber`, not `id`", async () => {
    stubFetch(() => jsonResponse(envelope(WIRE_DRAFT)));
    const result = await repo.get("QUO-2026-D0001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.draftNumber).toBe("QUO-2026-D0001");
    // A draft has no issued number.
    expect(result.value.id).toBeUndefined();
    expect(result.value.status).toBe("draft");
  });

  it("maps the issued number onto `id` and drops the draft number", async () => {
    stubFetch(() => jsonResponse(envelope(WIRE_ISSUED)));
    const result = await repo.get("QUO-2026-0001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.id).toBe("QUO-2026-0001");
    expect(result.value.draftNumber).toBeUndefined();
    expect(result.value.status).toBe("issued");
  });

  it("parses the money columns from their Decimal strings", async () => {
    stubFetch(() => jsonResponse(envelope(WIRE_DRAFT)));
    const result = await repo.get("QUO-2026-D0001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.subtotal).toBe(200);
    expect(result.value.discountAmount).toBe(20);
    expect(result.value.vatAmount).toBe(27);
    expect(result.value.total).toBe(207);
    expect(result.value.vatRate).toBe(0.15);
    expect(result.value.discountValue).toBe(10);
  });

  it("parses the line items' money from their Decimal strings", async () => {
    stubFetch(() => jsonResponse(envelope(WIRE_DRAFT)));
    const result = await repo.get("QUO-2026-D0001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.lineItems).toHaveLength(1);
    const item = result.value.lineItems[0];
    expect(item.quantity).toBe(2);
    expect(item.unitPrice).toBe(100);
    expect(item.lineTotal).toBe(200);
    expect(item.name).toBe("pH");
    expect(item.specCode).toBe("SPEC-001");
  });

  it("maps the frozen client snapshot", async () => {
    stubFetch(() => jsonResponse(envelope(WIRE_DRAFT)));
    const result = await repo.get("QUO-2026-D0001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.clientSnapshot.nameEn).toBe("Acme Ltd");
    expect(result.value.clientSnapshot.nameAr).toBe("شركة أكمي");
    expect(result.value.clientSnapshot.vatNo).toBe("300012345600003");
    expect(result.value.clientSnapshot.postalCode).toBe("11432");
  });

  it("survives a record with no client snapshot", async () => {
    stubFetch(() =>
      jsonResponse(envelope({ ...WIRE_DRAFT, client_snapshot: null })),
    );
    const result = await repo.get("QUO-2026-D0001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.clientSnapshot.nameEn).toBe("");
  });
});

describe("the domain → wire mapping", () => {
  it("sends the money as strings, not numbers", async () => {
    const fetchMock = stubFetch(() => jsonResponse(envelope(WIRE_DRAFT), 201));
    await repo.create({
      clientId: "client-1",
      clientSnapshot: { nameEn: "Acme Ltd" },
      lineItems: [
        {
          id: "li-1",
          source: "catalog",
          specificationId: null,
          name: "pH",
          quantity: 2,
          unitPrice: 100,
          lineTotal: 200,
        },
      ],
      discountType: "percent",
      discountValue: 10,
      vatRate: 0.15,
    });
    const { method, body } = lastRequest(fetchMock);
    expect(method).toBe("POST");
    expect(body?.discount_value).toBe("10");
    expect(body?.vat_rate).toBe("0.15");
    const items = body?.line_items as Array<Record<string, unknown>>;
    expect(items[0].quantity).toBe("2");
    expect(items[0].unit_price).toBe("100");
    expect(items[0].line_total).toBe("200");
  });

  it("never sends a number or a status on the create payload", async () => {
    // The server allocates both numbers and owns the status — a client-
    // sent value would be ignored at best and rejected at worst.
    const fetchMock = stubFetch(() => jsonResponse(envelope(WIRE_DRAFT), 201));
    await repo.create({
      clientId: "client-1",
      clientSnapshot: { nameEn: "Acme Ltd" },
      lineItems: [],
    });
    const { body } = lastRequest(fetchMock);
    expect(body).not.toHaveProperty("code");
    expect(body).not.toHaveProperty("draft_code");
    expect(body).not.toHaveProperty("status");
  });

  it("never sends a number or a status on the patch payload", async () => {
    const fetchMock = stubFetch(() => jsonResponse(envelope(WIRE_DRAFT)));
    await repo.update("QUO-2026-D0001", { subject: "Water testing" });
    const { method, body } = lastRequest(fetchMock);
    expect(method).toBe("PATCH");
    expect(body?.subject).toBe("Water testing");
    expect(body).not.toHaveProperty("code");
    expect(body).not.toHaveProperty("draft_code");
    expect(body).not.toHaveProperty("status");
  });

  it("omits an absent field rather than sending null", async () => {
    // The backend's PATCH schema treats an explicit `null` as "clear this
    // field" — so an absent field must stay absent.
    const fetchMock = stubFetch(() => jsonResponse(envelope(WIRE_DRAFT)));
    await repo.update("QUO-2026-D0001", { subject: "Water testing" });
    const { body } = lastRequest(fetchMock);
    expect(body).not.toHaveProperty("notes");
    expect(body).not.toHaveProperty("terms");
  });

  it("omits the requirements when the patch does not carry them", async () => {
    // The same rule as every other field — an absent field stays absent, so
    // a patch that says nothing about the requirements does not clear them.
    const fetchMock = stubFetch(() => jsonResponse(envelope(WIRE_DRAFT)));
    await repo.update("QUO-2026-D0001", { subject: "Water testing" });
    const { body } = lastRequest(fetchMock);
    expect(body).not.toHaveProperty("client_requirements");
  });
});

describe("the client requirements", () => {
  it("maps the wire's client_requirements onto the domain", async () => {
    stubFetch(() => jsonResponse(envelope(WIRE_DRAFT)));
    const result = await repo.get("QUO-2026-D0001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.clientRequirements).toEqual([
      "Provide 5 samples",
      "Send the CoA",
    ]);
  });

  it("survives a record with no requirements", async () => {
    stubFetch(() =>
      jsonResponse(envelope({ ...WIRE_DRAFT, client_requirements: null })),
    );
    const result = await repo.get("QUO-2026-D0001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.clientRequirements).toBeUndefined();
  });

  it("sends the requirements on the create payload", async () => {
    const fetchMock = stubFetch(() => jsonResponse(envelope(WIRE_DRAFT), 201));
    await repo.create({
      clientId: "client-1",
      clientSnapshot: { nameEn: "Acme Ltd" },
      lineItems: [],
      discountType: "percent",
      discountValue: 0,
      vatRate: 0.15,
      clientRequirements: ["Provide 5 samples", "Send the CoA"],
    });
    const { method, body } = lastRequest(fetchMock);
    expect(method).toBe("POST");
    expect(body?.client_requirements).toEqual([
      "Provide 5 samples",
      "Send the CoA",
    ]);
  });

  it("sends the requirements on the patch payload", async () => {
    // The wizard's autosave is PATCH-only, so this is the path that carries
    // the BDM's typed requirements to the server.
    const fetchMock = stubFetch(() => jsonResponse(envelope(WIRE_DRAFT)));
    await repo.update("QUO-2026-D0001", {
      clientRequirements: ["Provide 5 samples"],
    });
    const { method, body } = lastRequest(fetchMock);
    expect(method).toBe("PATCH");
    expect(body?.client_requirements).toEqual(["Provide 5 samples"]);
  });

  it("sends null to clear the requirements", async () => {
    // An explicitly empty array means "clear this field" — the same meaning
    // the other patchable fields carry.
    const fetchMock = stubFetch(() => jsonResponse(envelope(WIRE_DRAFT)));
    await repo.update("QUO-2026-D0001", { clientRequirements: [] });
    const { body } = lastRequest(fetchMock);
    expect(body?.client_requirements).toBeNull();
  });
});

describe("the list route", () => {
  it("requests the paginated envelope", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({
        data: [WIRE_DRAFT],
        meta: { pagination: { limit: 200, offset: 0, total: 1 } },
      }),
    );
    const result = await repo.list({ limit: 200, offset: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.total).toBe(1);
    expect(result.value.items).toHaveLength(1);
    expect(result.value.items[0].draftNumber).toBe("QUO-2026-D0001");
    const { url } = lastRequest(fetchMock);
    expect(url).toContain("/api/v1/quotations");
    expect(url).toContain("limit=200");
  });

  it("sends the status filter as the wire vocabulary", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({
        data: [],
        meta: { pagination: { limit: 200, offset: 0, total: 0 } },
      }),
    );
    await repo.list({ status: "draft", limit: 200, offset: 0 });
    const { url } = lastRequest(fetchMock);
    expect(url).toContain("status=draft");
  });
});

describe("the error mapping", () => {
  it("maps a 404 to not_found", async () => {
    stubFetch(() =>
      jsonResponse({ error: { code: "not_found", message: "gone" } }, 404),
    );
    const result = await repo.get("QUO-2026-9999");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });

  it("maps a 400 to validation_failed", async () => {
    // The backend answers 400 for "only a draft can be issued".
    stubFetch(() =>
      jsonResponse({ error: { code: "bad_request", message: "nope" } }, 400),
    );
    const result = await repo.issue("QUO-2026-0001");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("validation_failed");
  });

  it("maps a 403 to forbidden", async () => {
    stubFetch(() =>
      jsonResponse({ error: { code: "forbidden", message: "nope" } }, 403),
    );
    const result = await repo.create({ clientId: "c-1" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("forbidden");
  });

  it("maps a 409 to conflict", async () => {
    stubFetch(() =>
      jsonResponse({ error: { code: "conflict", message: "dupe" } }, 409),
    );
    const result = await repo.create({ clientId: "c-1" });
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
            details: {
              errors: [{ loc: ["body", "line_items", 0, "quantity"], msg: "bad" }],
            },
          },
        },
        422,
      ),
    );
    const result = await repo.create({ clientId: "c-1" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("validation_failed");
    expect(result.error.issues?.[0]?.field).toBe("body.line_items.0.quantity");
  });
});
