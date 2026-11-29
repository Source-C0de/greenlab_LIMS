/**
 * The Test List client's whole-catalogue fetch.
 *
 * `listAllTestListBySpec` exists because the backend caps `limit` at 200 and
 * the catalogue is ~660 rows, so one request can never return it all. It
 * walks one spec at a time, which also dodges the backend's numeric sort
 * (see the function's own doc comment).
 *
 * The walk must:
 *   - request the maximum page size the endpoint allows (200)
 *   - step the offset by what it actually got, not by what it asked for
 *   - stop when the catalogue is exhausted
 *   - stop on an empty page even if `total` disagrees, so a wrong `total`
 *     cannot loop forever
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { listAllTestListBySpec } from "@/infrastructure/api/clients/testListApi";
import { jsonResponse } from "@/infrastructure/api/__tests__/helpers";

/** A row with the fields the client reads. */
function item(n: number, spec = "FOOD") {
  return {
    id: `id-${n}`,
    code: `C-${n}`,
    spec,
    parameter: `Parameter ${n}`,
    mu: null,
    reference: `REF-${n}`,
    limit_value: null,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
}

/** The `spec` a request asked for, or `null` for the discovery request. */
function specOf(url: string): string | null {
  return new URL(url, "http://x").searchParams.get("spec");
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("listAllTestListBySpec", () => {
  it("pages through every spec of the catalogue", async () => {
    // Two specs; the FOOD one is big enough to need a second page.
    const specs = ["FOOD", "WATER"] as const;
    const perSpec = { FOOD: 450, WATER: 3 };

    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      const spec = specOf(url) as (typeof specs)[number] | null;
      const offset = Number(new URL(url, "http://x").searchParams.get("offset"));
      const limit = Number(new URL(url, "http://x").searchParams.get("limit"));

      // The discovery request — unfiltered by spec, but searched by "-".
      if (spec === null) {
        return jsonResponse({
          data: specs.map((s, i) => item(i, s)),
          meta: { pagination: { limit, offset, total: specs.length } },
        });
      }

      const total = perSpec[spec];
      const slice = Array.from(
        { length: Math.min(limit, total - offset) },
        (_, i) => item(offset + i, spec),
      );
      return jsonResponse({
        data: slice,
        meta: { pagination: { limit, offset, total } },
      });
    });

    const all = await listAllTestListBySpec();
    expect(all).toHaveLength(perSpec.FOOD + perSpec.WATER);
    expect(all.filter((r) => r.spec === "FOOD")).toHaveLength(perSpec.FOOD);
    expect(all.filter((r) => r.spec === "WATER")).toHaveLength(perSpec.WATER);
  });

  it("asks for the maximum page size the endpoint allows", async () => {
    // `limit > 200` is a 422 from the backend, so the page size is pinned.
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      const spec = specOf(url);
      const offset = Number(new URL(url, "http://x").searchParams.get("offset"));
      if (spec === null) {
        return jsonResponse({
          data: [item(0, "FOOD")],
          meta: { pagination: { limit: 200, offset, total: 1 } },
        });
      }
      return jsonResponse({
        data: offset === 0 ? [item(0, spec)] : [],
        meta: { pagination: { limit: 200, offset, total: 1 } },
      });
    });

    await listAllTestListBySpec();
    const first = new URL(
      String(vi.mocked(fetch).mock.calls[0][0]),
      "http://x",
    );
    expect(first.searchParams.get("limit")).toBe("200");
  });

  it("stops on an empty page even when the total disagrees", async () => {
    // A `total` larger than the real catalogue must not loop forever.
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      const spec = specOf(url);
      const offset = Number(new URL(url, "http://x").searchParams.get("offset"));
      if (spec === null) {
        return jsonResponse({
          data: [item(0, "FOOD")],
          meta: { pagination: { limit: 200, offset, total: 1 } },
        });
      }
      return jsonResponse({
        data: offset === 0 ? [item(0, spec)] : [],
        meta: { pagination: { limit: 200, offset, total: 999_999 } },
      });
    });

    const all = await listAllTestListBySpec();
    expect(all).toHaveLength(1);
  });

  it("returns an empty array when the catalogue is empty", async () => {
    vi.mocked(fetch).mockImplementation(async () =>
      jsonResponse({
        data: [],
        meta: { pagination: { limit: 200, offset: 0, total: 0 } },
      }),
    );

    expect(await listAllTestListBySpec()).toEqual([]);
  });
});
