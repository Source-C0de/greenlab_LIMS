/**
 * @vitest-environment jsdom
 *
 * Regression tests for the DUAL-FAMILY route guard (`allowPlatform`).
 *
 * ── The bug ───────────────────────────────────────────────────────────────
 *
 * The backend issues TWO mutually exclusive token families (ADR 0007) and the
 * laboratory user directory is served from `/api/v1/admin/users` by guards
 * that accept EITHER of them:
 *
 *   - `require_admin_or_superadmin`   (writes) — a tenant `admin` OR a superadmin
 *   - `require_authenticated_or_superadmin` (reads)
 *
 * The backend's own docstring says the router "is reachable from TWO
 * surfaces: the SPA's platform console … and the tenant admin area".
 *
 * But the SPA declared the route as `platformOnly`, and `ProtectedRoute`'s
 * `platformOnly` branch consults ONLY the superadmin session. A laboratory
 * `admin` was therefore redirected to `/superadmin` — a login screen they
 * have no credentials for. That is the "admin cannot go to the users page"
 * symptom.
 *
 * ── The fix ───────────────────────────────────────────────────────────────
 *
 * A third guard mode, `allowPlatform`, admits EITHER family. `roles` is
 * checked against the TENANT role; `allowPlatform` against the PLATFORM role.
 * The two families have disjoint role vocabularies, so they need two lists.
 *
 * ── Why `platformOnly` is left strict ─────────────────────────────────────
 *
 * The last test pins that a `platformOnly` route still bounces a tenant
 * admin. Without it, someone could "fix" the bug by loosening `platformOnly`
 * and quietly expose the platform console (whose every write is
 * superadmin-only server-side).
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
import { PLATFORM_ROLES } from "@/shared/lib/types";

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

const TENANT_ADMIN = userFor("admin", "U-1");
const TENANT_ANALYST = userFor("analyst", "U-2");
const PLATFORM_ADMIN = userFor("superadmin", "SA-1");
const PLATFORM_READONLY = userFor("platform_readonly", "SA-2");
const PLATFORM_SUPPORT = userFor("platform_support", "SA-3");

/** The guard shape `App.tsx` uses for the laboratory user directory. */
function dualGuard(allowPlatform: boolean | readonly string[] = PLATFORM_ROLES) {
  return (
    <ProtectedRoute
      roles={["admin"]}
      allowPlatform={allowPlatform as never}
    >
      <div>users page</div>
    </ProtectedRoute>
  );
}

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

// ── Tests ──────────────────────────────────────────────────────────────────

describe("ProtectedRoute — dual-family (allowPlatform)", () => {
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

  it("renders the page for a TENANT admin — the headline regression", async () => {
    // Before the fix the route was `platformOnly`, so this landed on
    // `/superadmin` — a login screen the lab admin cannot use.
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    await renderGuard(dualGuard());

    expect(screen.getByText("users page")).toBeTruthy();
  });

  it("does NOT redirect a TENANT admin away from a dual-family route", async () => {
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    const landed = await guardLandsOn(dualGuard(), "/admin/users");

    // The route was entered where it was asked for.
    expect(landed).toBe("/admin/users");
    expect(landed).not.toBe("/login");
    expect(landed).not.toBe("/superadmin");
    expect(landed).not.toBe("/dashboard");
  });

  it("rejects a TENANT analyst to /dashboard", async () => {
    // The backend's READ guard admits ANY authenticated tenant user, so the
    // frontend `roles` check is what keeps an analyst out of the UI.
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ANALYST);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    const landed = await guardLandsOn(dualGuard(), "/admin/users");

    expect(landed).toBe("/dashboard");
  });

  it("does NOT render the page for a TENANT analyst", async () => {
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ANALYST);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    await renderGuard(dualGuard());

    expect(screen.queryByText("users page")).toBeNull();
  });

  it("renders the page for a PLATFORM-ONLY session", async () => {
    // The platform console keeps working — it is one of the reasons the
    // route is dual-family in the first place.
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    await renderGuard(dualGuard());

    expect(screen.getByText("users page")).toBeTruthy();
  });

  it("does NOT send a PLATFORM-ONLY session to /superadmin", async () => {
    // Before the fix the `platformOnly` branch did exactly this — a
    // superadmin could not open the page they were already able to manage.
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    const landed = await guardLandsOn(dualGuard(), "/admin/users");

    expect(landed).not.toBe("/superadmin");
    expect(landed).toBe("/admin/users");
  });

  it("sends an ANONYMOUS visitor to /login, never /superadmin", async () => {
    // A dual-family route has no platform console to fall back to, and
    // `/superadmin` would be a dead end for someone signing in as a lab user.
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    const landed = await guardLandsOn(dualGuard(), "/admin/users");

    expect(landed).toBe("/login");
    expect(landed).not.toBe("/superadmin");
  });

  it("renders the page when BOTH sessions exist — the tenant one governs", async () => {
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    await renderGuard(dualGuard());

    expect(screen.getByText("users page")).toBeTruthy();
  });

  it("rejects a TENANT analyst EVEN WHEN a superadmin session is live", async () => {
    // The tenant session governs a dual-family route — so a live platform
    // session must NOT rescue a tenant analyst. If the platform branch were
    // reached first, the analyst would be admitted on the strength of
    // somebody ELSE's session — the platform branch would be answering for
    // an identity that is not the visitor's.
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ANALYST);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    const landed = await guardLandsOn(dualGuard(), "/admin/users");

    expect(landed).toBe("/dashboard");
  });

  it("does NOT render the page for a TENANT analyst even with a live superadmin session", async () => {
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ANALYST);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    await renderGuard(dualGuard());

    expect(screen.queryByText("users page")).toBeNull();
  });

  it("throws when `platformOnly` and `allowPlatform` are declared together", async () => {
    // The two props describe OPPOSITE admission policies. The dual branch
    // runs first, so declaring both would silently serve the route as
    // dual-family and lose the `platformOnly` intent with no warning. In
    // development that is a hard failure; in production it degrades to the
    // dual branch rather than throwing inside a render.
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    // The guard throws during render. React logs the error and re-throws it
    // from `render`, so silence it for the duration of the assertion.
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() =>
        render(
          <QueryClientProvider client={new QueryClient()}>
            <AppProvider>
              <AuthProvider>
                <ProtectedRoute platformOnly allowPlatform={PLATFORM_ROLES}>
                  <div>users page</div>
                </ProtectedRoute>
              </AuthProvider>
            </AppProvider>
          </QueryClientProvider>,
        ),
      ).toThrow(/mutually exclusive/i);
    } finally {
      spy.mockRestore();
    }
  });

  it("rejects a platform role OUTSIDE the allowPlatform list", async () => {
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_READONLY);

    const landed = await guardLandsOn(
      dualGuard(["superadmin", "platform_support"]),
      "/admin/users",
    );

    expect(landed).toBe("/dashboard");
  });

  it("admits a platform role INSIDE the allowPlatform list", async () => {
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_SUPPORT);

    await renderGuard(
      dualGuard(["superadmin", "platform_support"]),
    );

    expect(screen.getByText("users page")).toBeTruthy();
  });

  it("admits any platform role when allowPlatform is `true`", async () => {
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_READONLY);

    await renderGuard(dualGuard(true));

    expect(screen.getByText("users page")).toBeTruthy();
  });

  it("still bounces a TENANT admin off a platformOnly route", async () => {
    // THE OVER-FIX GUARD. `platformOnly` must keep its exact meaning —
    // "consult the superadmin session only". If it were loosened to admit a
    // tenant session, a lab admin would land on the platform console, whose
    // every WRITE is superadmin-only server-side
    // (`backend/app/domains/roles/router.py:133,160,183,212,233,259`).
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    const landed = await guardLandsOn(
      <ProtectedRoute platformOnly roles={PLATFORM_ROLES}>
        <div>platform console</div>
      </ProtectedRoute>,
      "/admin/roles",
    );

    expect(landed).toBe("/superadmin");
  });
});
