/**
 * @vitest-environment jsdom
 *
 * Regression tests for the PLATFORM-session route guard.
 *
 * ── The bug ───────────────────────────────────────────────────────────────
 *
 * The backend issues TWO mutually exclusive token families (ADR 0007):
 *
 *   | family     | access type         | refresh type         |
 *   |------------|---------------------|----------------------|
 *   | tenant     | `access`            | `refresh`            |
 *   | superadmin | `superadmin_access` | `superadmin_refresh` |
 *
 * A superadmin who signed in at `/superadmin` holds ONLY the platform family.
 * `ProtectedRoute`'s tenant branch used to test `isAuthenticated` alone and
 * redirect to `/login` when it was false — so a superadmin who clicked any
 * page other than Users/Roles was bounced to the TENANT login screen, which
 * they have no credentials for. That is the "clicking any other page goes to
 * the login page" symptom.
 *
 * The fix: a platform-session holder on a tenant route is sent to the PLATFORM
 * console (`/admin`), never `/login`.
 *
 * These tests drive the guard through the real `AuthProvider` with a stubbed
 * `container.auth` / `container.superadminAuth`, so they exercise the same
 * state machine the app uses.
 *
 * NOTE ON STORAGE: these tests never touch `window.localStorage`. The
 * pre-existing DOM-suite failures come from `window.localStorage` being
 * `undefined` under this Node/jsdom combination, so a new DOM test that
 * reads or writes storage would fail for an unrelated reason. The guard's
 * behaviour is driven entirely by the session ports, not by storage.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { Router, useLocation } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { ProtectedRoute } from "@/presentation/components/auth/ProtectedRoute";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";

// ── Fixtures ───────────────────────────────────────────────────────────────

function userFor(role: AuthUser["role"], id = "U-1"): AuthUser {
  return {
    id,
    username: role,
    email: `${role}@greenlab.com`,
    fullName: `Test ${role}`,
    fullNameAr: null,
    role,
    isActive: true,
    clientId: null,
    lastLoginAt: "2026-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

/**
 * A session stub.
 *
 * `session` is the identity the stub reports on `restore()`; `null` means
 * "this surface has no session".
 */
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

/** The tenant session is signed in as `admin`; the platform session is off. */
const TENANT_ADMIN = userFor("admin", "U-1");
/** The platform session is signed in as `superadmin`; the tenant session is off. */
const PLATFORM_ADMIN = userFor("superadmin", "SA-1");

/**
 * Render the guard and wait for both bootstraps to settle.
 *
 * The `AuthProvider` starts in the "loading" state on both surfaces, and the
 * guard renders NOTHING while loading — so the assertions can only run after
 * both `restore()` calls have resolved.
 */
async function renderGuard(children: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router>{children}</Router>
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );

  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

  return result;
}

/** Render the guard around a route and report the location it landed on. */
async function guardLandsOn(
  guard: ReactNode,
  initialPath = "/dashboard",
): Promise<string | null> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  let landed: string | null = null;

  function Probe() {
    const [location] = useLocation();
    landed = location;
    return null;
  }

  // `memoryLocation` sets the location hermetically. (`<Router
  // initialPath=…>` is not a wouter v3 prop — it is silently ignored,
  // and the location stays at jsdom's "/".)
  const loc = memoryLocation({ path: initialPath });

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router hook={loc.hook}>
            {guard}
            <Probe />
          </Router>
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );

  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

  result.unmount();
  return landed;
}

/**
 * A tiny `useLocation` binding.
 *
 * Wouter's `useLocation` must be called inside a `Router`, which it is — but
 * importing it directly at module scope would be fine too. It is wrapped here
 * so the intent (observe where the guard redirected) is obvious.
 */

// ── Tests ──────────────────────────────────────────────────────────────────

describe("ProtectedRoute — platform session", () => {
  let originalAuth: AuthSession;
  let originalSuperadminAuth: AuthSession;

  beforeEach(() => {
    originalAuth = container.auth;
    originalSuperadminAuth = container.superadminAuth;
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { superadminAuth: AuthSession }).superadminAuth =
      originalSuperadminAuth;
    cleanup();
    vi.restoreAllMocks();
  });

  it("sends a platform session on a TENANT route to /admin, never /login", async () => {
    // THE HEADLINE REGRESSION. Before the fix this landed on `/login` — a
    // screen the superadmin has no credentials for.
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    const landed = await guardLandsOn(
      <ProtectedRoute>
        <div>tenant page</div>
      </ProtectedRoute>,
    );

    expect(landed).toBe("/admin");
    expect(landed).not.toBe("/login");
  });

  it("does NOT render the tenant page for a platform-only session", async () => {
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    await renderGuard(
      <ProtectedRoute>
        <div>tenant page</div>
      </ProtectedRoute>,
    );

    expect(screen.queryByText("tenant page")).toBeNull();
  });

  it("renders a platformOnly route for a platform session", async () => {
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    await renderGuard(
      <ProtectedRoute platformOnly>
        <div>platform console</div>
      </ProtectedRoute>,
    );

    expect(screen.getByText("platform console")).toBeTruthy();
  });

  it("sends an anonymous visitor on a tenant route to /login", async () => {
    // The regression guard: the platform redirect must not swallow the
    // anonymous case.
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    const landed = await guardLandsOn(
      <ProtectedRoute>
        <div>tenant page</div>
      </ProtectedRoute>,
    );

    expect(landed).toBe("/login");
  });

  it("sends an anonymous visitor on a platformOnly route to /superadmin", async () => {
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    const landed = await guardLandsOn(
      <ProtectedRoute platformOnly>
        <div>platform console</div>
      </ProtectedRoute>,
    );

    expect(landed).toBe("/superadmin");
  });

  it("renders the tenant page when BOTH sessions exist", async () => {
    // A dual-session user (signed into the lab AND the platform console)
    // keeps working in the lab: the tenant session is the one that can
    // actually serve a tenant route.
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    await renderGuard(
      <ProtectedRoute>
        <div>tenant page</div>
      </ProtectedRoute>,
    );

    expect(screen.getByText("tenant page")).toBeTruthy();
  });

  it("renders the tenant page for a tenant session alone", async () => {
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    await renderGuard(
      <ProtectedRoute>
        <div>tenant page</div>
      </ProtectedRoute>,
    );

    expect(screen.getByText("tenant page")).toBeTruthy();
  });
});
