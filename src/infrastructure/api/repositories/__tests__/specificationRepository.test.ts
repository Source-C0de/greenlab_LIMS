/**
 * HTTP `SpecificationRepository` adapter — wire ↔ domain mapping and error
 * mapping.
 *
 * Three things are worth testing here:
 *
 *  1. **The status / limit-type vocabularies.** The backend speaks
 *     snake_case (`"draft"`, `"max_only"`) and the domain speaks title-cased
 *     (`"Draft"`, `"Max Only"`). A mismatch is silent — the status badge
 *     renders blank and the limit column shows nothing.
 *
 *  2. **The `Numeric` columns.** The backend's `Numeric` columns arrive as
 *     STRINGS (`"12.50"`), because Pydantic renders a `Decimal` inside a
 *     model as a string rather than a float. The adapter must parse them to
 *     `number | null`.
 *
 *  3. **The identity rule.** The wire `id` IS the code — the table's UUID
 *     never crosses the wire. `Specification.id` must equal `Specification.code`.
 *
 * The tests stub `fetch` and assert on the request the adapter actually made.
 * They run in a Node environment (no `window`), so they are immune to the
 * known jsdom `localStorage` failures.
 */

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { httpSpecificationRepository } from "@/infrastructure/api/repositories/specificationRepository";
import { jsonResponse } from "@/infrastructure/api/__tests__/helpers";

const repo = httpSpecificationRepository;

const WIRE_HEADER = {
  id: "SPEC-DW-001",
  code: "SPEC-DW-001",
  name: "Drinking Water Standard",
  product_name: "Drinking Water",
  status: "draft",
  issuance_date: "2024-01-01",
  default_price: "12.50",
  created_at: "2024-01-01T08:00:00Z",
  updated_at: "2024-01-02T09:30:00Z",
  // The LIST route ships headers only — the count is the row's own
  // parameter count, aggregated server-side.
  parameter_count: 4,
};

const WIRE_PARAMETER = {
  id: "3f2a9c11-0000-4000-8000-000000000009",
  position: 0,
  parameter_code: "PM-001",
  name: "pH",
  method: "Electrometric",
  unit: "pH",
  mu: "0.05",
  sop_code: "SOP-PM-001",
  tests: "pH",
  reference_no: "REF-CH-PM-001",
  limit_range: "6.5 - 8.5",
  min_value: "6.5",
  max_value: "8.5",
  target: "7.5",
  limit_type: "range",
  mandatory: true,
  created_at: "2024-01-01T08:00:00Z",
  updated_at: "2024-01-01T08:00:00Z",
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

/** A paginated success envelope — `unwrapPage` REQUIRES `meta.pagination`. */
function pageEnvelope(data: unknown, total = 1) {
  return {
    data,
    meta: { pagination: { limit: 50, offset: 0, total } },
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
    stubFetch(() => jsonResponse(pageEnvelope([WIRE_HEADER], 1)));

    const result = await repo.list({ limit: 50, offset: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.total).toBe(1);
    expect(result.value.limit).toBe(50);
    expect(result.value.offset).toBe(0);
    expect(result.value.items).toHaveLength(1);

    const spec = result.value.items[0];
    expect(spec.code).toBe("SPEC-DW-001");
    expect(spec.name).toBe("Drinking Water Standard");
    expect(spec.productName).toBe("Drinking Water");
    expect(spec.issuanceDate).toBe("2024-01-01");
    // The `Numeric` column arrives as a STRING and must be parsed.
    expect(spec.defaultPrice).toBe(12.5);
  });

  it("maps the lowercase status onto the domain vocabulary", async () => {
    stubFetch(() => jsonResponse(pageEnvelope([WIRE_HEADER], 1)));

    const result = await repo.list();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.items[0].status).toBe("Draft");
  });

  it("maps the backend's absence of a category column to an empty string", async () => {
    stubFetch(() => jsonResponse(pageEnvelope([WIRE_HEADER], 1)));

    const result = await repo.list();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.items[0].category).toBe("");
  });

  it("seeds the child collection empty for a list row", async () => {
    // The backend's list schema carries no children — `SpecificationOut` has
    // no `parameters`. The domain model requires them, so they must be `[]`,
    // never `undefined`.
    stubFetch(() => jsonResponse(pageEnvelope([WIRE_HEADER], 1)));

    const result = await repo.list();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.items[0].parameters).toEqual([]);
  });

  it("maps the server's parameter count onto the domain field", async () => {
    // The list row's `parameters` is empty, so the "Parameters" column and
    // the KPI tile read `parameterCount` — the count the server aggregated.
    stubFetch(() => jsonResponse(pageEnvelope([WIRE_HEADER], 1)));

    const result = await repo.list();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.items[0].parameterCount).toBe(4);
  });

  it("falls back to a zero parameter count when the server omits it", async () => {
    const { parameter_count: _omitted, ...headerWithoutCount } = WIRE_HEADER;
    stubFetch(() => jsonResponse(pageEnvelope([headerWithoutCount], 1)));

    const result = await repo.list();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.items[0].parameterCount).toBe(0);
  });

  it("sends the filters as the backend's query parameters", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse(pageEnvelope([], 0)),
    );

    await repo.list({ search: "water", status: "Approved", limit: 10, offset: 20 });

    const { url } = lastRequest(fetchMock);
    expect(url).toContain("search=water");
    expect(url).toContain("status=approved");
    expect(url).toContain("limit=10");
    expect(url).toContain("offset=20");
  });
});

describe("get", () => {
  it("maps the detail wire shape, including the parameters", async () => {
    stubFetch(() =>
      jsonResponse({
        data: { ...WIRE_HEADER, parameters: [WIRE_PARAMETER] },
        meta: {},
      }),
    );

    const result = await repo.get("SPEC-DW-001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const spec = result.value;
    expect(spec.parameters).toHaveLength(1);
    // The DETAIL route carries the full parameter set, so the count is the
    // set's own length — it must agree with the header route's count.
    expect(spec.parameterCount).toBe(1);
    const param = spec.parameters[0];
    expect(param.parameterId).toBe("PM-001");
    expect(param.name).toBe("pH");
    expect(param.method).toBe("Electrometric");
    expect(param.unit).toBe("pH");
    expect(param.limitRange).toBe("6.5 - 8.5");
    expect(param.mandatory).toBe(true);
  });

  it("maps the limit-type vocabulary", async () => {
    stubFetch(() =>
      jsonResponse({
        data: {
          ...WIRE_HEADER,
          parameters: [{ ...WIRE_PARAMETER, limit_type: "max_only" }],
        },
        meta: {},
      }),
    );

    const result = await repo.get("SPEC-DW-001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.parameters[0].limitType).toBe("Max Only");
  });

  it("parses the Numeric limit columns into numbers", async () => {
    stubFetch(() =>
      jsonResponse({
        data: { ...WIRE_HEADER, parameters: [WIRE_PARAMETER] },
        meta: {},
      }),
    );

    const result = await repo.get("SPEC-DW-001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const param = result.value.parameters[0];
    expect(param.min).toBe(6.5);
    expect(param.max).toBe(8.5);
    expect(param.target).toBe(7.5);
  });

  it("maps a null Numeric column to null, not NaN", async () => {
    stubFetch(() =>
      jsonResponse({
        data: {
          ...WIRE_HEADER,
          parameters: [
            { ...WIRE_PARAMETER, min_value: null, max_value: null, target: null },
          ],
        },
        meta: {},
      }),
    );

    const result = await repo.get("SPEC-DW-001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const param = result.value.parameters[0];
    expect(param.min).toBeNull();
    expect(param.max).toBeNull();
    expect(param.target).toBeNull();
  });

  it("keeps the id equal to the code — the UUID never crosses the wire", async () => {
    stubFetch(() =>
      jsonResponse({
        data: { ...WIRE_HEADER, parameters: [] },
        meta: {},
      }),
    );

    const result = await repo.get("SPEC-DW-001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.id).toBe(result.value.code);
  });

  it("maps a 404 onto the domain's not_found code", async () => {
    stubFetch(() =>
      jsonResponse(
        { error: { code: "not_found", message: "Specification not found" } },
        404,
      ),
    );

    const result = await repo.get("NOPE-001");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });

  it("maps a 403 onto the domain's forbidden code", async () => {
    stubFetch(() =>
      jsonResponse(
        { error: { code: "forbidden", message: "Insufficient role" } },
        403,
      ),
    );

    const result = await repo.get("SPEC-DW-001");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("forbidden");
  });
});

describe("create", () => {
  it("sends the create body and maps the response", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({
        data: { ...WIRE_HEADER, parameters: [WIRE_PARAMETER] },
        meta: {},
      }),
    );

    const result = await repo.create({
      code: "SPEC-DW-001",
      name: "Drinking Water Standard",
      productName: "Drinking Water",
      status: "Draft",
      issuanceDate: "2024-01-01",
      defaultPrice: 12.5,
      parameters: [
        {
          parameterId: "PM-001",
          name: "pH",
          method: "Electrometric",
          unit: "pH",
          min: 6.5,
          max: 8.5,
          target: 7.5,
          limitType: "Range",
          mandatory: true,
        },
      ],
    });

    expect(result.ok).toBe(true);
    const { method, body } = lastRequest(fetchMock);
    expect(method).toBe("POST");
    expect(body?.code).toBe("SPEC-DW-001");
    expect(body?.product_name).toBe("Drinking Water");
    // The status vocabulary is translated on the way out too.
    expect(body?.status).toBe("draft");
    // The `Numeric` columns are stringified for the wire.
    expect(body?.default_price).toBe("12.5");

    const params = body?.parameters as Array<Record<string, unknown>>;
    expect(params).toHaveLength(1);
    expect(params[0].parameter_code).toBe("PM-001");
    expect(params[0].limit_type).toBe("range");
    expect(params[0].min_value).toBe("6.5");
    expect(params[0].max_value).toBe("8.5");
  });

  it("maps a 409 onto the domain's conflict code", async () => {
    stubFetch(() =>
      jsonResponse(
        { error: { code: "conflict", message: "Specification could not be created" } },
        409,
      ),
    );

    const result = await repo.create({
      code: "SPEC-DW-001",
      name: "Drinking Water Standard",
      issuanceDate: "2024-01-01",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("conflict");
  });

  it("maps a 422 onto the domain's validation_failed code", async () => {
    stubFetch(() =>
      jsonResponse(
        { error: { code: "validation_error", message: "name is required" } },
        422,
      ),
    );

    const result = await repo.create({
      code: "SPEC-X",
      name: "",
      issuanceDate: "2024-01-01",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("validation_failed");
  });

  it("carries the field-level issues of a 422 into the domain error", async () => {
    // The API's issue shape is `{ loc, msg, type }`; the domain's is
    // `{ field, message }`. The conversion belongs to the adapter, so the
    // domain never learns about HTTP field paths.
    stubFetch(() =>
      jsonResponse(
        {
          error: {
            code: "validation_error",
            message: "Validation failed",
            details: {
              errors: [
                { loc: ["body", "name"], msg: "String should have at least 1 character", type: "string_too_short" },
              ],
            },
          },
        },
        422,
      ),
    );

    const result = await repo.create({
      code: "SPEC-X",
      name: "",
      issuanceDate: "2024-01-01",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.issues).toHaveLength(1);
    expect(result.error.issues?.[0]).toEqual({
      field: "body.name",
      message: "String should have at least 1 character",
    });
  });
});

describe("update", () => {
  it("sends only the fields the patch carries", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({ data: { ...WIRE_HEADER, parameters: [] }, meta: {} }),
    );

    await repo.update("SPEC-DW-001", { name: "Renamed" });

    const { method, url, body } = lastRequest(fetchMock);
    expect(method).toBe("PATCH");
    expect(url).toContain("SPEC-DW-001");
    expect(body).toEqual({ name: "Renamed" });
  });

  it("never sends the code — it is the identity and is immutable", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({ data: { ...WIRE_HEADER, parameters: [] }, meta: {} }),
    );

    await repo.update("SPEC-DW-001", {
      name: "Renamed",
      status: "Approved",
    });

    const { body } = lastRequest(fetchMock);
    expect(body?.code).toBeUndefined();
    expect(body?.status).toBe("approved");
  });

  it("sends the parameters as a full replacement", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({ data: { ...WIRE_HEADER, parameters: [] }, meta: {} }),
    );

    await repo.update("SPEC-DW-001", {
      parameters: [
        {
          parameterId: "PM-002",
          name: "TDS",
          limitType: "Max Only",
          min: null,
          max: 2000,
        },
      ],
    });

    const params = lastRequest(fetchMock).body?.parameters as Array<
      Record<string, unknown>
    >;
    expect(params).toHaveLength(1);
    expect(params[0].parameter_code).toBe("PM-002");
    expect(params[0].limit_type).toBe("max_only");
    expect(params[0].min_value).toBeNull();
    expect(params[0].max_value).toBe("2000");
  });
});

describe("delete", () => {
  it("issues a DELETE against the code", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({ data: { message: "Specification deleted" }, meta: {} }),
    );

    const result = await repo.delete("SPEC-DW-001");
    expect(result.ok).toBe(true);

    const { method, url } = lastRequest(fetchMock);
    expect(method).toBe("DELETE");
    expect(url).toContain("SPEC-DW-001");
  });

  it("maps a 404 onto the domain's not_found code", async () => {
    stubFetch(() =>
      jsonResponse(
        { error: { code: "not_found", message: "Specification not found" } },
        404,
      ),
    );

    const result = await repo.delete("NOPE-001");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });
});
