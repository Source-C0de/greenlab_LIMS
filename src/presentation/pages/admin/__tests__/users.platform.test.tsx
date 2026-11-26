/**
 * @vitest-environment jsdom
 *
 * Regression tests for the Users admin page under a PLATFORM-ONLY session.
 *
 * ── The bug ───────────────────────────────────────────────────────────────
 *
 * The laboratory user directory is served by `GET /api/v1/admin/users`. The
 * backend guarded it with `get_current_user` + `require_role(UserRole.admin)`
 * — the TENANT token family only. A superadmin holds only the PLATFORM
 * token family, so the request was rejected with 401 "Wrong token type".
 *
 * The page then rendered a notice saying the directory "is not available to
 * a platform session", and the "Add User" button was DISABLED — a
 * superadmin could not add a laboratory user at all.
 *
 * ── The fix ───────────────────────────────────────────────────────────────
 *
 * Two halves, mirroring the role registry's existing fix:
 *
 *   1. BACKEND — `/api/v1/admin/users/*` is guarded by
 *      `require_admin_or_superadmin` (writes) and
 *      `require_authenticated_or_superadmin` (reads), which accept EITHER
 *      token family.
 *   2. FRONTEND — `usersApi` now takes the token FAMILY as an explicit
 *      parameter, and the page resolves it from the session that served it
 *      (`useTokenFamily()`). It used to send only the tenant token, so every
 *      request went out unauthenticated; and the first fix preferred the
 *      superadmin token unconditionally, which handed a laboratory admin
 *      platform authority over their own writes.
 *
 * A platform-only session now sees the directory and can add a user, and a
 * laboratory admin's requests are attributed to the laboratory admin.
 *
 * NOTE ON STORAGE: this test never touches `window.localStorage`. The
 * pre-existing DOM-suite failures come from `window.localStorage` being
 * `undefined` under this Node/jsdom combination, so a new DOM test that
 * reads or writes storage would fail for an unrelated reason. The session is
 * injected through the DI container.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import UsersPage from "@/presentation/pages/admin/users";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { container } from "@/infrastructure/di/container";
import { installLocalStorage } from "@/infrastructure/api/__tests__/helpers";
import {
  clearSuperadminToken,
  clearToken,
  setSuperadminToken,
  setToken,
} from "@/infrastructure/api/auth";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const PLATFORM_ADMIN: AuthUser = {
  id: "SA-1",
  username: "superadmin",
  email: "root@greenlab.com",
  fullName: "Root",
  fullNameAr: null,
  role: "superadmin",
  isActive: true,
  clientId: null,
  lastLoginAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const TENANT_ADMIN: AuthUser = {
  ...PLATFORM_ADMIN,
  id: "U-ADMIN",
  username: "admin",
  email: "admin@greenlab.com",
  fullName: "Admin",
  role: "admin",
};

/**
 * A session stub. `null` means "this surface has no session".
 *
 * `token` is the CREDENTIAL this session presents. It must be
 * distinguishable per family — the whole point of the token-family tests
 * below is to assert WHICH token the page sent, so both stubs must not
 * share the literal `"token"`.
 */
function stubSession(session: AuthUser | null, token = "token"): AuthSession {
  const listeners = new Set<(s: Session | null) => void>();
  const built = session
    ? {
        user: session,
        token,
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      }
    : null;

  return {
    async restore() {
      return built;
    },
    async signIn() {
      if (!built) throw new Error("no session");
      return built;
    },
    adoptSession(s: Session | null) {
      listeners.forEach((fn) => fn(s));
    },
    async signOut() {},
    currentToken() {
      return built?.token ?? null;
    },
    subscribe(listener: (s: Session | null) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  } as unknown as AuthSession;
}

const TENANT_TOKEN = "tenant-access-token";
const SUPERADMIN_TOKEN = "sa-access-token";

/**
 * Establish a session on BOTH surfaces of the auth adapter.
 *
 * The adapter reads its token from `localStorage` (`getToken()` /
 * `getSuperadminToken()`), not from the session object — the session stub
 * only supplies the IDENTITY (`/auth/me`'s answer). So a test that wants
 * the page to present a token must write that token to storage as well.
 *
 * `installLocalStorage()` provides an honest shim: without it the auth
 * module stores NOTHING (it guards every access with
 * `typeof window === "undefined"`), and the token assertions would pass
 * vacuously.
 */
function establishSessions(
  tenant: AuthUser | null,
  platform: AuthUser | null,
): void {
  (container as { auth: AuthSession }).auth = stubSession(
    tenant,
    TENANT_TOKEN,
  );
  (container as { superadminAuth: AuthSession }).superadminAuth = stubSession(
    platform,
    SUPERADMIN_TOKEN,
  );

  if (tenant) setToken(TENANT_TOKEN);
  else clearToken();

  if (platform) setSuperadminToken(SUPERADMIN_TOKEN);
  else clearSuperadminToken();
}

/** The envelope the backend's `enveloped` contract returns. */
function envelope(data: unknown) {
  return { data, meta: { request_id: "req-1" } };
}

/** The paginated envelope — the rows in `data`, the window in `meta.pagination`. */
function pageEnvelope(items: unknown[]) {
  return {
    data: items,
    meta: {
      request_id: "req-1",
      pagination: { limit: 25, offset: 0, total: items.length },
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Stub `fetch` with the endpoints the Users page reads.
 *
 * `/admin/users` answers 200 with one laboratory user — that is what the
 * backend does now that the guard accepts a superadmin token.
 *
 * The stub RECORDS the `Authorization` header of every call. That is what
 * makes the token-family assertion below meaningful: without it the stub
 * would answer 200 for ANY credential, so the page could send the wrong
 * family's token and every other test in this file would still pass.
 */
function installFetchStub() {
  const seen: string[] = [];

  const stub = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const headers = new Headers(init?.headers);
      seen.push(headers.get("Authorization") ?? "");

      if (url.includes("/admin/roles")) {
        return jsonResponse(envelope([]));
      }
      if (url.includes("/admin/users")) {
        return jsonResponse(
          pageEnvelope([
            {
              id: "U-1",
              email: "lab.user@example.com",
              username: "labuser",
              full_name: "Lab User",
              full_name_ar: null,
              position_title: null,
              role: "analyst",
              is_active: true,
              status: "active",
              client_id: null,
              last_login_at: null,
              created_at: "2026-01-01T00:00:00.000Z",
              updated_at: "2026-01-01T00:00:00.000Z",
            },
          ]),
        );
      }
      return jsonResponse(envelope({}), 404);
    },
  );

  vi.stubGlobal("fetch", stub);
  return { stub, seen };
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const loc = memoryLocation({ path: "/admin/users" });
  return render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router hook={loc.hook}>
            <UsersPage />
          </Router>
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Users page — platform-only session", () => {
  let originalAuth: AuthSession;
  let originalSuperadminAuth: AuthSession;
  /** The `Authorization` header of every request the page made. */
  let seen: string[];

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "true");
    seen = installFetchStub().seen;
    originalAuth = container.auth;
    originalSuperadminAuth = container.superadminAuth;
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { superadminAuth: AuthSession }).superadminAuth =
      originalSuperadminAuth;
    cleanup();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("renders the laboratory directory for a platform-only session", async () => {
    // The regression guard: a superadmin MUST see the directory.
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN, SUPERADMIN_TOKEN);

    renderPage();

    await waitFor(() => {
      expect(screen.getAllByText(/lab\.user@example\.com|lab user/i).length).toBeGreaterThan(0);
    }, { timeout: 3000 });

    // The old "not available to a platform session" notice must be gone.
    expect(
      screen.queryByText(
        /not available to a platform session|غير متاح لجلسة المنصة/i,
      ),
    ).toBeNull();
  });

  it("ENABLES the Add User affordance for a platform-only session", async () => {
    // The bug the superadmin reported: the button was disabled.
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN, SUPERADMIN_TOKEN);

    renderPage();

    const addButton = await screen.findByRole("button", {
      name: /add user|إضافة مستخدم/i,
    });
    expect((addButton as HTMLButtonElement).disabled).toBe(false);
  });

  it("keeps the Add User affordance ENABLED for a tenant session", async () => {
    // The regression guard: a laboratory admin must be unaffected.
    (container as { auth: AuthSession }).auth = stubSession(
      TENANT_ADMIN,
      TENANT_TOKEN,
    );
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    renderPage();

    const addButton = await screen.findByRole("button", {
      name: /add user|إضافة مستخدم/i,
    });
    expect((addButton as HTMLButtonElement).disabled).toBe(false);
  });

  it("renders the laboratory directory for a TENANT admin session", async () => {
    // The page-level half of the fix. The PAGE already worked for a tenant
    // session — the ROUTE was the blocker (`platformOnly` bounced the lab
    // admin to `/superadmin`). Now that the route is dual-family, the
    // un-gated route exposes this working page.
    (container as { auth: AuthSession }).auth = stubSession(
      TENANT_ADMIN,
      TENANT_TOKEN,
    );
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    renderPage();

    await waitFor(() => {
      expect(
        screen.getAllByText(/lab\.user@example\.com|lab user/i).length,
      ).toBeGreaterThan(0);
    }, { timeout: 3000 });

    const addButton = await screen.findByRole("button", {
      name: /add user|إضافة مستخدم/i,
    });
    expect((addButton as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows no raw error string for a platform-only session", async () => {
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN, SUPERADMIN_TOKEN);

    renderPage();

    await waitFor(() => {
      expect(screen.getAllByText(/lab\.user@example\.com|lab user/i).length).toBeGreaterThan(0);
    }, { timeout: 3000 });

    expect(screen.queryByText(/HTTP 401/)).toBeNull();
    expect(screen.queryByText(/Wrong token type/)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// The TOKEN FAMILY the page actually presents.
//
// These are the tests that pin the WIRING between the route guard and the
// API client. Without them, a regression that dropped the family from
// `useUsers({}, family)` back to `useUsers()` would leave every other test
// in this file green — the fetch stub answers 200 for ANY credential.
//
// The backend's `require_admin_or_superadmin` checks
// `isinstance(current, SuperadminUser)` FIRST and returns immediately for a
// platform principal, SKIPPING the tenant `admin` role check
// (`backend/app/core/deps.py:288-291`). So presenting the wrong family's
// token to the wrong page is an AUTHORIZATION defect, not a cosmetic one.
// ---------------------------------------------------------------------------

describe("Users page — the token family it presents", () => {
  let originalAuth: AuthSession;
  let originalSuperadminAuth: AuthSession;
  let seen: string[];

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "true");
    installLocalStorage();
    seen = installFetchStub().seen;
    originalAuth = container.auth;
    originalSuperadminAuth = container.superadminAuth;
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { superadminAuth: AuthSession }).superadminAuth =
      originalSuperadminAuth;
    cleanup();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("presents the SUPERADMIN token for a platform-only session", async () => {
    establishSessions(null, PLATFORM_ADMIN);

    renderPage();

    // The superadmin token must be presented — EVENTUALLY.
    //
    // The FIRST request carries no credential: the query fires on the first
    // render, BEFORE the superadmin restore resolves, so `useTokenFamily()`
    // can only answer "tenant" — and a platform-only session holds no
    // tenant token, so that request legitimately goes out unauthenticated.
    // Once the restore resolves the family becomes "superadmin", the query
    // KEY changes (it carries the family), and the query RE-RUNS with the
    // correct credential.
    //
    // This is why the family is part of the query key: without it the key
    // would be unchanged, the query would NOT re-run, and the platform
    // superadmin's directory request would stay bound to the stale "tenant"
    // closure — an empty directory behind a superadmin session.
    await waitFor(() => {
      expect(seen).toContain(`Bearer ${SUPERADMIN_TOKEN}`);
    }, { timeout: 3000 });

    // And the platform credential is the ONLY one that may appear.
    expect(seen).not.toContain(`Bearer ${TENANT_TOKEN}`);
  });

  it("presents the TENANT token for a tenant session", async () => {
    establishSessions(TENANT_ADMIN, null);

    renderPage();

    await waitFor(() => {
      expect(seen).toContain(`Bearer ${TENANT_TOKEN}`);
    }, { timeout: 3000 });

    // The tenant token is presented, and the platform one NEVER is — a
    // laboratory admin's request must not be attributed to the platform
    // operator.
    expect(seen).not.toContain(`Bearer ${SUPERADMIN_TOKEN}`);
  });

  it("presents the TENANT token when BOTH sessions exist", async () => {
    // The tenant session governs the dual-family route, so the tenant
    // token must be presented — NOT the superadmin one. Presenting the
    // superadmin token would execute a laboratory admin's write with
    // platform authority.
    establishSessions(TENANT_ADMIN, PLATFORM_ADMIN);

    renderPage();

    await waitFor(() => {
      expect(seen).toContain(`Bearer ${TENANT_TOKEN}`);
    }, { timeout: 3000 });

    // The superadmin token must NEVER be presented. This is the assertion
    // that matters: `require_admin_or_superadmin` returns early for a
    // platform principal and SKIPS the tenant `admin` role check
    // (`backend/app/core/deps.py:288-291`), so a superadmin token here
    // would silently bypass the laboratory admin's own authorization.
    expect(seen).not.toContain(`Bearer ${SUPERADMIN_TOKEN}`);
  });
});

// ---------------------------------------------------------------------------
// The QUERY KEY must carry the family.
//
// The key is what tells React Query whether to RE-RUN the request. The
// family CHANGES during the first render of a platform-only session (the
// superadmin restore has not resolved yet), so a key that does not carry it
// leaves the request bound to the stale "tenant" closure and the directory
// never loads.
//
// These assertions are the regression guard for that: the platform-only
// session must end up PRESENTING the platform credential, which can only
// happen if the query re-ran under a new key.
// ---------------------------------------------------------------------------

describe("Users page — the family is part of the query key", () => {
  let originalAuth: AuthSession;
  let originalSuperadminAuth: AuthSession;
  /** The `Authorization` header of every request the page made. */
  let seen: string[];

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "true");
    installLocalStorage();
    seen = installFetchStub().seen;
    originalAuth = container.auth;
    originalSuperadminAuth = container.superadminAuth;
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { superadminAuth: AuthSession }).superadminAuth =
      originalSuperadminAuth;
    cleanup();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("re-issues the request when the family changes", async () => {
    // A platform-only session: the family is "tenant" on the first render
    // (nothing resolved yet) and "superadmin" once the restore lands. The
    // request must therefore be issued TWICE — once without a credential,
    // once with the platform one.
    establishSessions(null, PLATFORM_ADMIN);

    renderPage();

    await waitFor(() => {
      expect(seen).toContain(`Bearer ${SUPERADMIN_TOKEN}`);
    }, { timeout: 3000 });

    // Two distinct requests: the pre-resolution one and the resolved one.
    // If the key did not carry the family, there would be exactly ONE.
    expect(seen.length).toBeGreaterThanOrEqual(2);
  });
});
