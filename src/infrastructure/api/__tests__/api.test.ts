import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  ApiError,
  apiFetch,
  getBaseUrl,
  getSuperadminBaseUrl,
  setTokenRefresher,
} from "@/infrastructure/api/api";
import {
  clearSuperadminToken,
  clearToken,
  getSuperadminToken,
  setSuperadminToken,
  setToken,
} from "@/infrastructure/api/auth";
import { authHeader, installLocalStorage } from "@/infrastructure/api/__tests__/helpers";

/**
 * Regression tests for the `apiFetch` primitive.
 *
 * These pin the behaviour the Task 4 audit found to be load-bearing:
 *  - base-URL resolution (the `/api/v1` prefix normalisation, F1)
 *  - the two-prefix model (tenant `/api/v1` vs superadmin `/api/superadmin`, F2)
 *  - the `enveloped` contract header
 *  - the 204 path
 *  - the error-envelope matrix
 */

const ORIGINAL_ENV = { ...import.meta.env };

/**
 * Set (or clear) an env var for the duration of a test.
 *
 * `vi.stubEnv` is the supported way to do this under Vitest — mutating
 * `import.meta.env` directly does not work reliably, because an assigned
 * `undefined` is coerced to the string `"undefined"`.
 */
function setEnv(value: string | undefined) {
  vi.stubEnv("VITE_API_BASE_URL", value);
}

beforeEach(() => {
  setEnv(undefined);
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mockResponse(init: {
  status?: number;
  body?: unknown;
  contentType?: string;
  headers?: Record<string, string>;
  blob?: Blob;
}) {
  const status = init.status ?? 200;
  const contentType = init.contentType ?? "application/json";
  const json = vi.fn(async () => init.body);
  const text = vi.fn(async () =>
    typeof init.body === "string" ? init.body : JSON.stringify(init.body ?? ""),
  );
  const blob = vi.fn(async () => init.blob ?? new Blob());
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) => {
        const lower = name.toLowerCase();
        if (lower === "content-type") return contentType;
        const headers = init.headers ?? {};
        return headers[lower] ?? headers[name] ?? null;
      },
    },
    json,
    text,
    blob,
  } as unknown as Response;
}

describe("getBaseUrl", () => {
  it("defaults to the tenant prefix when the env var is unset", () => {
    expect(getBaseUrl()).toBe("/api/v1");
  });

  it("defaults to the tenant prefix when the env var is empty", () => {
    setEnv("");
    expect(getBaseUrl()).toBe("/api/v1");
  });

  it("appends the tenant prefix to a bare origin", () => {
    setEnv("http://localhost:8000");
    expect(getBaseUrl()).toBe("http://localhost:8000/api/v1");
  });

  it("does not double-append the prefix when it is already present", () => {
    setEnv("http://localhost:8000/api/v1");
    expect(getBaseUrl()).toBe("http://localhost:8000/api/v1");
  });

  it("strips a trailing slash", () => {
    setEnv("http://localhost:8000/");
    expect(getBaseUrl()).toBe("http://localhost:8000/api/v1");
  });

  it("trims surrounding whitespace", () => {
    setEnv("  http://localhost:8000  ");
    expect(getBaseUrl()).toBe("http://localhost:8000/api/v1");
  });
});

describe("getSuperadminBaseUrl", () => {
  it("defaults to the superadmin prefix when the env var is unset", () => {
    expect(getSuperadminBaseUrl()).toBe("/api/superadmin");
  });

  it("derives the superadmin prefix from a bare origin", () => {
    setEnv("http://localhost:8000");
    expect(getSuperadminBaseUrl()).toBe("http://localhost:8000/api/superadmin");
  });

  it("swaps the tenant prefix for the superadmin one", () => {
    setEnv("http://localhost:8000/api/v1");
    expect(getSuperadminBaseUrl()).toBe("http://localhost:8000/api/superadmin");
  });
});

/** Run `apiFetch` and return the `ApiError` it threw. */
async function captureApiError(fn: () => Promise<unknown>): Promise<ApiError> {
  try {
    await fn();
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error("expected apiFetch to throw an ApiError");
}

describe("apiFetch", () => {
  it("requests the enveloped contract by default", async () => {
    vi.mocked(fetch).mockResolvedValue(mockResponse({ body: { data: 1, meta: {} } }));

    await apiFetch("/auth/login", { method: "POST", body: {} });

    const init = vi.mocked(fetch).mock.calls[0][1] as RequestInit;
    const headers = new Headers(init.headers);
    expect(headers.get("X-LIMS-API-Version")).toBe("enveloped");
  });

  it("lets a caller override the contract header", async () => {
    vi.mocked(fetch).mockResolvedValue(mockResponse({ body: {} }));

    await apiFetch("/x", { headers: { "X-LIMS-API-Version": "modern" } });

    const init = vi.mocked(fetch).mock.calls[0][1] as RequestInit;
    const headers = new Headers(init.headers);
    expect(headers.get("X-LIMS-API-Version")).toBe("modern");
  });

  it("uses the tenant base by default", async () => {
    setEnv("http://localhost:8000");
    vi.mocked(fetch).mockResolvedValue(mockResponse({ body: { data: 1, meta: {} } }));

    await apiFetch("/auth/login", { method: "POST", body: {} });

    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(
      "http://localhost:8000/api/v1/auth/login",
    );
  });

  it("honours an explicit baseUrl override", async () => {
    setEnv("http://localhost:8000");
    vi.mocked(fetch).mockResolvedValue(mockResponse({ body: { data: 1, meta: {} } }));

    await apiFetch("/auth/login", {
      method: "POST",
      body: {},
      baseUrl: getSuperadminBaseUrl(),
    });

    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(
      "http://localhost:8000/api/superadmin/auth/login",
    );
  });

  it("serialises a JSON body and sets Content-Type", async () => {
    vi.mocked(fetch).mockResolvedValue(mockResponse({ body: { data: 1, meta: {} } }));

    await apiFetch("/x", { method: "POST", body: { email: "a@b.c" } });

    const init = vi.mocked(fetch).mock.calls[0][1] as RequestInit;
    expect(init.body).toBe(JSON.stringify({ email: "a@b.c" }));
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
  });

  it("omits Content-Type when there is no body", async () => {
    vi.mocked(fetch).mockResolvedValue(mockResponse({ body: { data: 1, meta: {} } }));

    await apiFetch("/x");

    const init = vi.mocked(fetch).mock.calls[0][1] as RequestInit;
    expect(init.body).toBeUndefined();
    expect(new Headers(init.headers).get("Content-Type")).toBeNull();
  });

  it("returns undefined for 204 without parsing", async () => {
    const res = mockResponse({ status: 204, body: undefined });
    vi.mocked(fetch).mockResolvedValue(res);

    const result = await apiFetch("/x");

    expect(result).toBeUndefined();
    expect(res.json).not.toHaveBeenCalled();
  });

  it("returns the parsed body on success", async () => {
    vi.mocked(fetch).mockResolvedValue(
      mockResponse({ body: { data: { id: "1" }, meta: { request_id: "r" } } }),
    );

    const result = await apiFetch<{ data: { id: string } }>("/x");

    expect(result).toEqual({ data: { id: "1" }, meta: { request_id: "r" } });
  });

  it("throws an ApiError carrying the status and body", async () => {
    vi.mocked(fetch).mockResolvedValue(
      mockResponse({
        status: 404,
        body: { error: { code: "not_found", message: "Gone" }, meta: {} },
      }),
    );

    await expect(apiFetch("/x")).rejects.toBeInstanceOf(ApiError);
  });

  it("reads the message from error.message", async () => {
    vi.mocked(fetch).mockResolvedValue(
      mockResponse({
        status: 400,
        body: { error: { code: "bad_request", message: "Bad thing" }, meta: {} },
      }),
    );

    await expect(apiFetch("/x")).rejects.toThrow("Bad thing");
  });

  it("prefers the X-Request-ID header over the body", async () => {
    vi.mocked(fetch).mockResolvedValue(
      mockResponse({
        status: 500,
        body: { error: { code: "internal_error", message: "x" }, meta: { request_id: "body-id" } },
        headers: { "X-Request-ID": "header-id" },
      }),
    );

    const err = await captureApiError(() => apiFetch("/x"));
    expect(err.requestId).toBe("header-id");
  });

  it("falls back to meta.request_id when the header is absent", async () => {
    vi.mocked(fetch).mockResolvedValue(
      mockResponse({
        status: 500,
        body: { error: { code: "internal_error", message: "x" }, meta: { request_id: "body-id" } },
      }),
    );

    const err = await captureApiError(() => apiFetch("/x"));
    expect(err.requestId).toBe("body-id");
  });

  it("falls back to error.request_id under the modern contract", async () => {
    vi.mocked(fetch).mockResolvedValue(
      mockResponse({
        status: 500,
        body: { error: { code: "internal_error", message: "x", request_id: "modern-id" } },
      }),
    );

    const err = await captureApiError(() => apiFetch("/x"));
    expect(err.requestId).toBe("modern-id");
  });

  it("falls back to a generic HTTP message when no body message exists", async () => {
    vi.mocked(fetch).mockResolvedValue(mockResponse({ status: 503, body: {} }));

    await expect(apiFetch("/x")).rejects.toThrow("HTTP 503");
  });
});

describe("apiFetch — blob responses", () => {
  it("parses a text/* response as text by default", async () => {
    vi.mocked(fetch).mockResolvedValue(
      mockResponse({ body: "hello", contentType: "text/plain" }),
    );

    const result = await apiFetch<string>("/x");

    expect(result).toBe("hello");
  });

  it("parses a text/* response as a Blob when responseType is blob", async () => {
    // The regression: the backend stores the browser-supplied MIME type
    // verbatim, so a `.txt` or `.csv` attachment comes back as
    // `text/plain`. The default heuristic hands back a string, and
    // `URL.createObjectURL(string)` throws.
    const bytes = new Blob(["hello"], { type: "text/plain" });
    vi.mocked(fetch).mockResolvedValue(
      mockResponse({ blob: bytes, contentType: "text/plain" }),
    );

    const result = await apiFetch<Blob>("/x", { responseType: "blob" });

    expect(result).toBeInstanceOf(Blob);
    expect(await result.text()).toBe("hello");
  });

  it("parses an application/json response as JSON even when responseType is blob", async () => {
    // A JSON response is never binary — the opt-in must not corrupt it.
    vi.mocked(fetch).mockResolvedValue(
      mockResponse({ body: { data: 1, meta: {} } }),
    );

    const result = await apiFetch<{ data: number }>("/x", {
      responseType: "blob",
    });

    expect(result).toEqual({ data: 1, meta: {} });
  });

  it("keeps the error message readable when responseType is blob", async () => {
    // The error body is read as JSON regardless of the requested response
    // type — parsing it as a blob would reduce the message to "HTTP 401".
    vi.mocked(fetch).mockResolvedValue(
      mockResponse({
        status: 401,
        body: { error: { code: "unauthorized", message: "Token expired" } },
      }),
    );

    const err = await captureApiError(() =>
      apiFetch("/x", { responseType: "blob" }),
    );

    expect(err.status).toBe(401);
    expect(err.message).toBe("Token expired");
  });

  it("does not pass responseType through to fetch", async () => {
    vi.mocked(fetch).mockResolvedValue(
      mockResponse({ blob: new Blob(), contentType: "application/pdf" }),
    );

    await apiFetch("/x", { responseType: "blob" });

    const init = vi.mocked(fetch).mock.calls[0][1] as RequestInit;
    expect("responseType" in init).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Reactive 401 recovery — per token family
// ---------------------------------------------------------------------------
//
// The backend mints TWO mutually exclusive token families (`access` vs
// `superadmin_access`, `app/core/security.py:54-58`) and rejects the wrong
// one with 401 "Wrong token type" (`app/core/deps.py:53,142-149`).
//
// A single global refresher slot could not serve both: a 401 on a superadmin
// request fired the TENANT refresher, which could not renew anything (there
// is no tenant refresh token in a pure superadmin session) and returned
// `null` — so the 401 stood, the superadmin adapter's catch cleared the
// superadmin token and published `null`, and the superadmin was silently
// signed out. That is the "the session goes out after a few clicks" symptom.
//
// These tests pin that the refresher is chosen by the family of the token the
// request ACTUALLY SENT — not by the base URL, because `/api/v1/admin/roles`
// is a tenant-prefixed route that a superadmin legitimately calls with a
// superadmin token.

describe("apiFetch — 401 recovery is per token family", () => {
  it("refreshes with the SUPERADMIN refresher for a superadmin token", async () => {
    installLocalStorage();
    setSuperadminToken("sa-access");

    // ONLY the superadmin family is registered. Registering both families
    // here would make the test pass on the OLD single-slot implementation
    // too — the second registration overwrote the first, so whichever
    // refresher was registered last would win regardless of the token
    // family. With one registration per test, the family argument is the
    // only thing that decides which refresher runs.
    const superadminRefresher = vi.fn(async () => "sa-refreshed");
    const unregisterSuperadmin = setTokenRefresher(superadminRefresher, "superadmin");

    try {
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockResponse({ status: 401, body: { error: {} } }))
        .mockResolvedValueOnce(mockResponse({ body: { data: 1, meta: {} } }));

      await apiFetch("/auth/me", {
        baseUrl: getSuperadminBaseUrl(),
        token: getSuperadminToken(),
      });

      expect(superadminRefresher).toHaveBeenCalledTimes(1);
      // The replay carries the refreshed SUPERADMIN token.
      expect(authHeader()).toBe("Bearer sa-refreshed");
    } finally {
      unregisterSuperadmin();
      clearSuperadminToken();
    }
  });

  it("does NOT refresh with the tenant refresher for a superadmin token", async () => {
    // The regression: on the old single-slot implementation the TENANT
    // refresher fired for a superadmin 401. It cannot renew anything (there
    // is no tenant refresh token in a pure superadmin session), so it
    // returned `null` — the 401 stood, the superadmin adapter's catch
    // cleared the superadmin token and published `null`, and the superadmin
    // was silently signed out. That is the "the session goes out after a
    // few clicks" symptom.
    installLocalStorage();
    setSuperadminToken("sa-access");

    const tenantRefresher = vi.fn(async () => "tenant-refreshed");
    const unregisterTenant = setTokenRefresher(tenantRefresher, "tenant");

    try {
      vi.mocked(fetch).mockResolvedValue(
        mockResponse({ status: 401, body: { error: {} } }),
      );

      await captureApiError(() =>
        apiFetch("/auth/me", {
          baseUrl: getSuperadminBaseUrl(),
          token: getSuperadminToken(),
        }),
      );

      expect(tenantRefresher).not.toHaveBeenCalled();
    } finally {
      unregisterTenant();
      clearSuperadminToken();
    }
  });

  it("refreshes with the TENANT refresher for a tenant token", async () => {
    installLocalStorage();
    setToken("tenant-access");

    const tenantRefresher = vi.fn(async () => "tenant-refreshed");
    const unregisterTenant = setTokenRefresher(tenantRefresher, "tenant");

    try {
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockResponse({ status: 401, body: { error: {} } }))
        .mockResolvedValueOnce(mockResponse({ body: { data: 1, meta: {} } }));

      await apiFetch("/samples");

      expect(tenantRefresher).toHaveBeenCalledTimes(1);
      expect(authHeader()).toBe("Bearer tenant-refreshed");
    } finally {
      unregisterTenant();
      clearToken();
    }
  });

  it("does NOT refresh with the superadmin refresher for a tenant token", async () => {
    // The mirror regression: a tenant 401 must never renew the PLATFORM
    // token. Doing so would put a superadmin token into the tenant slot and
    // break every tenant route with 401 "Wrong token type".
    installLocalStorage();
    setToken("tenant-access");

    const superadminRefresher = vi.fn(async () => "sa-refreshed");
    const unregisterSuperadmin = setTokenRefresher(superadminRefresher, "superadmin");

    try {
      vi.mocked(fetch).mockResolvedValue(
        mockResponse({ status: 401, body: { error: {} } }),
      );

      await captureApiError(() => apiFetch("/samples"));

      expect(superadminRefresher).not.toHaveBeenCalled();
    } finally {
      unregisterSuperadmin();
      clearToken();
    }
  });

  it("keeps the original baseUrl on the replay", async () => {
    installLocalStorage();
    setSuperadminToken("sa-access");

    const unregister = setTokenRefresher(async () => "sa-refreshed", "superadmin");
    try {
      vi.mocked(fetch)
        .mockResolvedValueOnce(mockResponse({ status: 401, body: { error: {} } }))
        .mockResolvedValueOnce(mockResponse({ body: { data: 1, meta: {} } }));

      await apiFetch("/auth/me", {
        baseUrl: getSuperadminBaseUrl(),
        token: getSuperadminToken(),
      });

      expect(vi.mocked(fetch).mock.calls[1][0]).toBe("/api/superadmin/auth/me");
    } finally {
      unregister();
      clearSuperadminToken();
    }
  });

  it("does not replay at all when the refresher cannot renew", async () => {
    installLocalStorage();
    setSuperadminToken("sa-access");

    const unregister = setTokenRefresher(async () => null, "superadmin");
    try {
      vi.mocked(fetch).mockResolvedValue(
        mockResponse({ status: 401, body: { error: {} } }),
      );

      const err = await captureApiError(() =>
        apiFetch("/auth/me", {
          baseUrl: getSuperadminBaseUrl(),
          token: getSuperadminToken(),
        }),
      );

      expect(err.status).toBe(401);
      // Exactly ONE fetch — a failed renewal must not trigger another
      // refresh-and-replay cycle.
      expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    } finally {
      unregister();
      clearSuperadminToken();
    }
  });

  it("does not retry a request that opted out of the refresh", async () => {
    installLocalStorage();
    setSuperadminToken("sa-access");

    const refresher = vi.fn(async () => "sa-refreshed");
    const unregister = setTokenRefresher(refresher, "superadmin");
    try {
      vi.mocked(fetch).mockResolvedValue(
        mockResponse({ status: 401, body: { error: {} } }),
      );

      await captureApiError(() =>
        apiFetch("/auth/refresh", {
          method: "POST",
          baseUrl: getSuperadminBaseUrl(),
          skipAuth: true,
          skipAuthRetry: true,
        }),
      );

      expect(refresher).not.toHaveBeenCalled();
      expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    } finally {
      unregister();
      clearSuperadminToken();
    }
  });
});
