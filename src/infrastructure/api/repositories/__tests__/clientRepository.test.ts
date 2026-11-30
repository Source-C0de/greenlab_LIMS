/**
 * HTTP `ClientRepository` adapter — wire ↔ domain mapping and error mapping.
 *
 * The customer master is the one domain where the DOMAIN MODEL WAS RICHER
 * THAN THE TABLE, so most of these tests are about what the adapter does
 * with the columns the backend does not have:
 *
 *  1. **The identity rule.** The wire `id` is the client's UUID. The mock
 *     fixture's ids are `"C001"`-style short codes, so the two adapters do
 *     not agree on the shape of a client identifier — anything that joins a
 *     sample to a client by id must not assume one or the other.
 *
 *  2. **The columns the backend still does not have.** The `clients` table
 *     has no Arabic name and no sector. The domain model requires both, so
 *     the adapter supplies documented defaults (`""` and `"Other"`) rather
 *     than `undefined`. A `undefined` in a required field renders as
 *     "undefined" in the customer block.
 *
 *  3. **The nullable contact fields.** `contact_email` and `contact_phone`
 *     are `null` for source records that carried no valid address. They map
 *     to `""` for the required `email`/`phone` and stay `undefined` for the
 *     optional `contactPhone`/`contactPerson`.
 *
 *  4. **The client contact block.** The table grew six columns for the
 *     client information block (vat_no, building, area, city, postal_code,
 *     country). They map straight across — `vatNo` and `city` are required
 *     in the domain model, so a NULL becomes `""`; the four optional ones
 *     stay `undefined` when absent.
 *
 * The tests stub `fetch` and assert on the request the adapter actually made.
 * They run in a Node environment (no `window`), so they are immune to the
 * known jsdom `localStorage` failures.
 */

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { httpClientRepository } from "@/infrastructure/api/repositories/clientRepository";
import { jsonResponse } from "@/infrastructure/api/__tests__/helpers";

const repo = httpClientRepository;

/**
 * A customer-master row as the backend serves it.
 *
 * The seeded customer master comes from the legacy SDS/AOF export, so a
 * real row carries a legacy account code and account number.
 */
const WIRE_CLIENT = {
  id: "3f2a9c11-0000-4000-8000-000000000001",
  name: "Alkhuzama Medical Factory",
  contact_email: "mulhamasfar@alkuzama.com",
  contact_phone: "+966502765853",
  address: null,
  code: "GL/7001-106",
  financial_account: "1130135",
  contact_person: "Molham Asfar",
  vat_no: "300012345600003",
  building: "Exit 7",
  area: "Al Kharj Road",
  city: "Riyadh",
  postal_code: "11432",
  country: "Kingdom of Saudi Arabia",
  is_active: true,
  created_at: "2024-01-01T08:00:00Z",
  updated_at: "2024-01-02T09:30:00Z",
};

/** A source row with no usable contact details. */
const WIRE_CLIENT_BARE = {
  ...WIRE_CLIENT,
  id: "3f2a9c11-0000-4000-8000-000000000002",
  name: "Bio Compost",
  contact_email: null,
  contact_phone: null,
  address: null,
  code: null,
  financial_account: null,
  contact_person: null,
  vat_no: null,
  building: null,
  area: null,
  city: null,
  postal_code: null,
  country: null,
};

function stubFetch(
  handler: (url: string, init?: RequestInit) => Response,
): ReturnType<typeof vi.fn> {
  const fn = vi.fn(async (url: string, init?: RequestInit) => handler(url, init));
  vi.stubGlobal("fetch", fn);
  return fn;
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
    stubFetch(() => jsonResponse(pageEnvelope([WIRE_CLIENT], 177)));

    const result = await repo.list({ limit: 200, offset: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.total).toBe(177);
    expect(result.value.limit).toBe(50);
    expect(result.value.offset).toBe(0);
    expect(result.value.items).toHaveLength(1);

    const client = result.value.items[0];
    expect(client.id).toBe("3f2a9c11-0000-4000-8000-000000000001");
    expect(client.nameEn).toBe("Alkhuzama Medical Factory");
    expect(client.email).toBe("mulhamasfar@alkuzama.com");
    expect(client.phone).toBe("+966502765853");
    expect(client.contactPhone).toBe("+966502765853");
    expect(client.contactPerson).toBe("Molham Asfar");
  });

  it("carries the client's UUID through as the domain id", async () => {
    stubFetch(() => jsonResponse(pageEnvelope([WIRE_CLIENT], 1)));

    const result = await repo.list();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // The wire id IS the UUID. It is NOT the legacy account code, and it is
    // NOT the mock fixture's "C001" style.
    expect(result.value.items[0].id).toBe(WIRE_CLIENT.id);
    expect(result.value.items[0].id).not.toBe("C001");
    expect(result.value.items[0].id).not.toBe(WIRE_CLIENT.code);
  });

  it("maps the client contact block from the wire", async () => {
    stubFetch(() => jsonResponse(pageEnvelope([WIRE_CLIENT], 1)));

    const result = await repo.list();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const client = result.value.items[0];
    expect(client.vatNo).toBe("300012345600003");
    expect(client.building).toBe("Exit 7");
    expect(client.area).toBe("Al Kharj Road");
    expect(client.city).toBe("Riyadh");
    expect(client.postalCode).toBe("11432");
    expect(client.country).toBe("Kingdom of Saudi Arabia");
  });

  it("defaults only the columns the backend still does not have", async () => {
    stubFetch(() => jsonResponse(pageEnvelope([WIRE_CLIENT], 1)));

    const result = await repo.list();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const client = result.value.items[0];
    // No Arabic name column on the backend.
    expect(client.nameAr).toBe("");
    // No sector column — "Other" is the fallback for an unknown sector.
    expect(client.sector).toBe("Other");
  });

  it("maps a null contact block onto empty strings and undefined", async () => {
    stubFetch(() => jsonResponse(pageEnvelope([WIRE_CLIENT_BARE], 1)));

    const result = await repo.list();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const client = result.value.items[0];
    // Required in the domain model — a NULL becomes "", never undefined.
    expect(client.vatNo).toBe("");
    expect(client.city).toBe("");
    // Optional — absent when the backend has no value.
    expect(client.building).toBeUndefined();
    expect(client.area).toBeUndefined();
    expect(client.postalCode).toBeUndefined();
    expect(client.country).toBeUndefined();
  });

  it("maps null contact fields onto empty strings, never undefined", async () => {
    stubFetch(() => jsonResponse(pageEnvelope([WIRE_CLIENT_BARE], 1)));

    const result = await repo.list();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const client = result.value.items[0];
    // Required fields must never be undefined — they render as the string
    // "undefined" in the customer block.
    expect(client.email).toBe("");
    expect(client.phone).toBe("");
    expect(client.address).toBe("");
    // Optional fields stay absent when the backend has no value.
    expect(client.contactPhone).toBeUndefined();
    expect(client.contactPerson).toBeUndefined();
  });

  it("passes the search filter through to the backend", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse(pageEnvelope([WIRE_CLIENT], 1)),
    );

    await repo.list({ search: "Alkhuzama", limit: 200 });
    const call = fetchMock.mock.calls.at(-1);
    expect(String(call?.[0])).toContain("search=Alkhuzama");
  });

  it("targets GET /api/v1/clients", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse(pageEnvelope([WIRE_CLIENT], 1)),
    );

    await repo.list();
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain("/api/v1/clients");
  });
});

describe("get", () => {
  it("maps a single wire row onto the domain model", async () => {
    stubFetch(() =>
      jsonResponse({ data: WIRE_CLIENT, meta: {} }),
    );

    const result = await repo.get("3f2a9c11-0000-4000-8000-000000000001");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.nameEn).toBe("Alkhuzama Medical Factory");
    expect(result.value.sector).toBe("Other");
  });

  it("targets GET /api/v1/clients/{id}", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({ data: WIRE_CLIENT, meta: {} }),
    );

    await repo.get("3f2a9c11-0000-4000-8000-000000000001");
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain(
      "/api/v1/clients/3f2a9c11-0000-4000-8000-000000000001",
    );
  });

  it("maps a 404 onto the domain's not_found code", async () => {
    stubFetch(() =>
      jsonResponse(
        { error: { code: "not_found", message: "Client not found" } },
        404,
      ),
    );

    const result = await repo.get("nope");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });

  it("maps a 401 onto the domain's unauthorized code", async () => {
    stubFetch(() =>
      jsonResponse({ error: { code: "unauthorized", message: "nope" } }, 401),
    );

    const result = await repo.get("3f2a9c11-0000-4000-8000-000000000001");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("unauthorized");
  });

  it("maps a network failure onto the domain's network code", async () => {
    stubFetch(() => {
      throw new Error("connection refused");
    });

    const result = await repo.list();
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("network");
  });
});

describe("create", () => {
  it("POSTs the draft to /api/v1/clients and maps the response back", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({ data: WIRE_CLIENT, meta: {} }, 201),
    );

    const result = await repo.create({
      name: "Alkhuzama Medical Factory",
      contactEmail: "mulhamasfar@alkuzama.com",
      contactPhone: "+966502765853",
      contactPerson: "Molham Asfar",
      address: "Riyadh, KSA",
      vatNo: "300012345600003",
      building: "Exit 7",
      area: "Al Kharj Road",
      city: "Riyadh",
      postalCode: "11432",
      country: "Kingdom of Saudi Arabia",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.nameEn).toBe("Alkhuzama Medical Factory");

    const [url, init] = fetchMock.mock.calls.at(-1) ?? [];
    expect(String(url)).toContain("/api/v1/clients");
    expect((init as RequestInit).method).toBe("POST");
    const body = JSON.parse(String((init as RequestInit).body));
    expect(body.name).toBe("Alkhuzama Medical Factory");
    expect(body.contact_email).toBe("mulhamasfar@alkuzama.com");
    expect(body.contact_phone).toBe("+966502765853");
    expect(body.contact_person).toBe("Molham Asfar");
    expect(body.address).toBe("Riyadh, KSA");
    // The client contact block.
    expect(body.vat_no).toBe("300012345600003");
    expect(body.building).toBe("Exit 7");
    expect(body.area).toBe("Al Kharj Road");
    expect(body.city).toBe("Riyadh");
    expect(body.postal_code).toBe("11432");
    expect(body.country).toBe("Kingdom of Saudi Arabia");
  });

  it("omits optional fields the draft did not supply", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({ data: WIRE_CLIENT_BARE, meta: {} }, 201),
    );

    await repo.create({ name: "Bio Compost" });

    const body = JSON.parse(
      String((fetchMock.mock.calls.at(-1)?.[1] as RequestInit).body),
    );
    expect(body.name).toBe("Bio Compost");
    expect(body.contact_email).toBeUndefined();
    expect(body.contact_phone).toBeUndefined();
    expect(body.contact_person).toBeUndefined();
    expect(body.address).toBeUndefined();
    // The client contact block — omitted too, so the backend stores NULL
    // rather than an empty string.
    expect(body.vat_no).toBeUndefined();
    expect(body.building).toBeUndefined();
    expect(body.area).toBeUndefined();
    expect(body.city).toBeUndefined();
    expect(body.postal_code).toBeUndefined();
    expect(body.country).toBeUndefined();
  });

  it("maps a 422 onto the domain's validation_failed code", async () => {
    stubFetch(() =>
      jsonResponse(
        {
          error: {
            code: "validation_error",
            message: "name is required",
            details: [{ loc: ["body", "name"], msg: "field required" }],
          },
        },
        422,
      ),
    );

    const result = await repo.create({ name: "" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("validation_failed");
  });
});

describe("update", () => {
  it("PATCHes the supplied fields to /api/v1/clients/{id}", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({ data: WIRE_CLIENT, meta: {} }),
    );

    const result = await repo.update("3f2a9c11-0000-4000-8000-000000000001", {
      name: "Alkhuzama Medical Factory",
      city: "Jeddah",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const [url, init] = fetchMock.mock.calls.at(-1) ?? [];
    expect(String(url)).toContain(
      "/api/v1/clients/3f2a9c11-0000-4000-8000-000000000001",
    );
    expect((init as RequestInit).method).toBe("PATCH");

    const body = JSON.parse(String((init as RequestInit).body));
    expect(body.name).toBe("Alkhuzama Medical Factory");
    expect(body.city).toBe("Jeddah");
  });

  it("OMITS a field the patch does not mention", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({ data: WIRE_CLIENT, meta: {} }),
    );

    await repo.update("3f2a9c11-0000-4000-8000-000000000001", { city: "Jeddah" });

    const body = JSON.parse(
      String((fetchMock.mock.calls.at(-1)?.[1] as RequestInit).body),
    );
    // A PATCH is partial — a key the caller did not send must NOT appear,
    // because the backend writes only the keys it receives.
    expect(body.city).toBe("Jeddah");
    expect(body.name).toBeUndefined();
    expect(body.vat_no).toBeUndefined();
    expect(body.building).toBeUndefined();
    expect(body.area).toBeUndefined();
    expect(body.postal_code).toBeUndefined();
    expect(body.country).toBeUndefined();
    expect(body.contact_email).toBeUndefined();
    expect(body.contact_phone).toBeUndefined();
    expect(body.contact_person).toBeUndefined();
    expect(body.address).toBeUndefined();
  });

  it("sends an empty string when the user CLEARS a field", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({ data: WIRE_CLIENT_BARE, meta: {} }),
    );

    await repo.update("3f2a9c11-0000-4000-8000-000000000001", {
      building: "",
    });

    const body = JSON.parse(
      String((fetchMock.mock.calls.at(-1)?.[1] as RequestInit).body),
    );
    // Clearing a field IS a change — the key must be present, and empty.
    // Omitting it would leave the old value in place.
    expect(body.building).toBe("");
    expect(body.city).toBeUndefined();
  });

  it("maps the response back onto the domain model", async () => {
    stubFetch(() =>
      jsonResponse({
        data: { ...WIRE_CLIENT, city: "Jeddah", building: "Exit 9" },
        meta: {},
      }),
    );

    const result = await repo.update(
      "3f2a9c11-0000-4000-8000-000000000001",
      { city: "Jeddah", building: "Exit 9" },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.city).toBe("Jeddah");
    expect(result.value.building).toBe("Exit 9");
    expect(result.value.vatNo).toBe("300012345600003");
  });

  it("maps a 404 onto the domain's not_found code", async () => {
    stubFetch(() =>
      jsonResponse(
        { error: { code: "not_found", message: "Client not found" } },
        404,
      ),
    );

    const result = await repo.update("nope", { city: "Jeddah" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });

  it("maps a 403 onto the domain's forbidden code", async () => {
    stubFetch(() =>
      jsonResponse({ error: { code: "forbidden", message: "nope" } }, 403),
    );

    const result = await repo.update(
      "3f2a9c11-0000-4000-8000-000000000001",
      { city: "Jeddah" },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("forbidden");
  });

  it("maps a network failure onto the domain's network code", async () => {
    stubFetch(() => {
      throw new Error("connection refused");
    });

    const result = await repo.update(
      "3f2a9c11-0000-4000-8000-000000000001",
      { city: "Jeddah" },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("network");
  });
});
