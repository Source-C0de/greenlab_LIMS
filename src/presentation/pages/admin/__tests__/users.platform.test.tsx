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
 *   2. FRONTEND — `usersApi.authToken()` prefers the superadmin token
 *      (`getSuperadminToken() ?? getToken()`), the same way `rolesApi.ts`
 *      does. It used to send only the tenant token, so every request went
 *      out unauthenticated.
 *
 * A platform-only session now sees the directory and can add a user.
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

/** A session stub. `null` means "this surface has no session". */
function stubSession(session: AuthUser | null): AuthSession {
  const listeners = new Set<(s: Session | null) => void>();
  const built = session
    ? {
        user: session,
        token: "token",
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
 */
function installFetchStub() {
  const stub = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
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
  });
  vi.stubGlobal("fetch", stub);
  return stub;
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

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "true");
    installFetchStub();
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
      stubSession(PLATFORM_ADMIN);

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
      stubSession(PLATFORM_ADMIN);

    renderPage();

    const addButton = await screen.findByRole("button", {
      name: /add user|إضافة مستخدم/i,
    });
    expect((addButton as HTMLButtonElement).disabled).toBe(false);
  });

  it("keeps the Add User affordance ENABLED for a tenant session", async () => {
    // The regression guard: a laboratory admin must be unaffected.
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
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
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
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
      stubSession(PLATFORM_ADMIN);

    renderPage();

    await waitFor(() => {
      expect(screen.getAllByText(/lab\.user@example\.com|lab user/i).length).toBeGreaterThan(0);
    }, { timeout: 3000 });

    expect(screen.queryByText(/HTTP 401/)).toBeNull();
    expect(screen.queryByText(/Wrong token type/)).toBeNull();
  });
});
