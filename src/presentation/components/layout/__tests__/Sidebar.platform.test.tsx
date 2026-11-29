/**
 * @vitest-environment jsdom
 *
 * Regression tests for the sidebar's PLATFORM nav.
 *
 * ── The bug ───────────────────────────────────────────────────────────────
 *
 * The sidebar decided "is this the platform console?" from
 * `AppContext.currentRole`:
 *
 *     const effectiveRole = currentRole === "superadmin" ? … : …
 *
 * But `currentRole` is a VIEW slot that only the TENANT auth paths write.
 * A superadmin who signed in at `/superadmin` never touches it — it stays at
 * the `"admin"` fallback — so the sidebar rendered the TENANT nav list
 * (Dashboard, Samples, Accounting, …). Every one of those routes is guarded
 * by the tenant session the superadmin does not have, so every one bounced
 * to `/login`. That is the "clicking any other page goes to the login page"
 * symptom.
 *
 * The fix: the SESSION is the authoritative source for an access decision.
 * `superadminUser` is non-null exactly when the platform session is
 * authenticated, and the platform nav branch is taken from that.
 *
 * NOTE ON STORAGE: this test never touches `window.localStorage`. The
 * pre-existing DOM-suite failures come from `window.localStorage` being
 * `undefined` under this Node/jsdom combination, so a new DOM test that
 * reads or writes storage would fail for an unrelated reason. The sidebar's
 * identity comes from the session ports, not from storage.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { Sidebar } from "@/presentation/components/layout/Sidebar";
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

const TENANT_ADMIN = userFor("admin", "U-1");
const PLATFORM_ADMIN = userFor("superadmin", "SA-1");

/** Render the sidebar and wait for both bootstraps to settle. */
async function renderSidebar() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router>
            <Sidebar isOpen={true} />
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

  return result;
}

/** The visible nav labels, in order. */
function navLabels(): string[] {
  return Array.from(document.querySelectorAll("aside nav a")).map(
    (a) => a.textContent?.trim() ?? "",
  );
}

/** The `href` of every visible nav link, in order. */
function navHrefs(): string[] {
  return Array.from(document.querySelectorAll("aside nav a")).map((a) =>
    a.getAttribute("href") ?? "",
  );
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("Sidebar — platform nav", () => {
  let originalAuth: AuthSession;
  let originalSuperadminAuth: AuthSession;

  beforeEach(() => {
    // Force MOCK mode so the menu-matrix query does not reach for a backend.
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalSuperadminAuth = container.superadminAuth;
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { superadminAuth: AuthSession }).superadminAuth =
      originalSuperadminAuth;
    cleanup();
    vi.unstubAllEnvs();
  });

  it("shows the four PLATFORM items for a platform session", async () => {
    // THE HEADLINE REGRESSION. Before the fix the platform session got the
    // TENANT nav, whose every item bounced to `/login`.
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    await renderSidebar();

    const labels = navLabels();
    expect(labels).toContain("SaaS Admin");
    expect(labels).toContain("Users");
    expect(labels).toContain("Role Permissions");
    expect(labels).toContain("Settings");
  });

  it("shows NO tenant nav items for a platform session", async () => {
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    await renderSidebar();

    const labels = navLabels();
    expect(labels).not.toContain("Dashboard");
    expect(labels).not.toContain("Samples");
    expect(labels).not.toContain("Quotations");
    expect(labels).not.toContain("Accounting");
    expect(labels).toHaveLength(4);
  });

  it("points every platform item at a PLATFORM route", async () => {
    // The platform Settings route is `/admin/settings` — the tenant
    // `/settings` is guarded by the tenant session and would bounce the
    // superadmin to `/login`.
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    await renderSidebar();

    expect(navHrefs()).toEqual([
      "/admin",
      "/admin/users",
      "/admin/roles",
      "/admin/settings",
    ]);
  });

  it("still shows the TENANT nav for a tenant session alone", async () => {
    // The regression guard: the lab must be unaffected.
    //
    // NOTE: a tenant `admin` legitimately has the three administration
    // entries ("SaaS Admin", "Users", "Role Permissions") — that is
    // pre-existing behaviour (`Sidebar.tsx:194-196`) and is NOT part of this
    // fix. What distinguishes the two navs is the SET: the tenant nav has the
    // lab pages and the platform nav has exactly four items.
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    await renderSidebar();

    const labels = navLabels();
    expect(labels).toContain("Dashboard");
    expect(labels).toContain("Samples");
    expect(labels.length).toBeGreaterThan(4);
  });
});
