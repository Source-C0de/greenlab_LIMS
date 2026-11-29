/**
 * Shared test helpers for the API-client suites.
 *
 * These were duplicated verbatim between `rolesApi.test.ts` and
 * `superadminAuth.test.ts`. They live here so a fix to the fetch shim (or to
 * the localStorage shim) lands in one place rather than in N copies that
 * quietly drift apart.
 */

import { vi } from "vitest";

/**
 * Install a minimal, honest `window.localStorage`.
 *
 * The Vitest environment is `node`, so there is no `window` and no
 * `localStorage`. The auth module guards every storage access with
 * `typeof window === "undefined"`, so without this shim it would store
 * NOTHING — and any assertion about a stored token would pass vacuously.
 *
 * The shim also provides `addEventListener`/`removeEventListener` because
 * the menu-permission stores register a `storage` listener to pick up
 * changes made in another tab.
 */
export function installLocalStorage(): void {
  const store = new Map<string, string>();
  const shim = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };

  // ── Preserve the REAL `window` when there is one ───────────────────────
  //
  // This helper was written for the `node` environment, where there is no
  // `window` at all — so it replaced the global wholesale. In a jsdom
  // environment that DESTROYS jsdom's window: React DOM reads
  // `window.document` during commit, and a window without it makes
  // `getActiveElementDeep` throw "Right-hand side of 'instanceof' is not an
  // object" — every render fails.
  //
  // So in jsdom we install the shim onto the EXISTING window, which keeps
  // `document`, `HTMLElement`, and everything else React depends on. Only
  // `localStorage` (and the event listeners) are replaced.
  const existing = (globalThis as unknown as { window?: Record<string, unknown> }).window;
  if (existing && typeof existing === "object") {
    try {
      Object.defineProperty(existing, "localStorage", {
        value: shim,
        configurable: true,
        writable: true,
      });
      return;
    } catch {
      // Fall through to the wholesale replacement below.
    }
  }

  vi.stubGlobal("window", {
    localStorage: shim,
    addEventListener: () => {},
    removeEventListener: () => {},
  });
}

/** The URL and init of the most recent `fetch` call. */
export function lastCall(): { url: string; init: RequestInit & { body?: unknown } } {
  const call = vi.mocked(fetch).mock.calls.at(-1);
  if (!call) throw new Error("fetch was not called");
  const init = (call[1] ?? {}) as RequestInit & { body?: unknown };
  let body: unknown = init.body;
  if (typeof init.body === "string") {
    try {
      body = JSON.parse(init.body);
    } catch {
      body = init.body;
    }
  }
  return {
    url: String(call[0]),
    init: { ...init, body } as RequestInit & { body?: unknown },
  };
}

/** The `Authorization` header value the last call actually sent. */
export function authHeader(): string | null {
  const headers = lastCall().init.headers;
  if (!headers) return null;
  const h = headers as Headers;
  if (typeof h.get === "function") return h.get("Authorization");
  return null;
}

/** A minimal `Response` stand-in with the given JSON body and status. */
export function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => (status === 204 ? null : "application/json") },
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

/** A minimal enveloped success body. */
export function envelope(data: unknown) {
  return { data, meta: {} };
}
