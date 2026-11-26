/**
 * @vitest-environment jsdom
 *
 * Regression tests for the LABORATORY admin's sidebar.
 *
 * ── The bug ───────────────────────────────────────────────────────────────
 *
 * A laboratory `admin` was shown three administration entries:
 *
 *   - "SaaS Admin"        → `/admin`       (platform-only)
 *   - "Users"             → `/admin/users` (was platform-only too)
 *   - "Role Permissions"  → `/admin/roles` (platform-only)
 *
 * All three were `platformOnly` routes, so clicking any of them redirected
 * to `/superadmin` — a login screen a laboratory admin has no credentials
 * for. The "Users" entry in particular was the one the lab admin actually
 * needed, and it was the one that bounced.
 *
 * ── The fix ───────────────────────────────────────────────────────────────
 *
 * `/admin/users` becomes a dual-family route (served by both token
 * families), so the lab admin can open it. The other two stay
 * `platformOnly` — their writes are superadmin-only server-side — so they
 * are removed from the laboratory nav entirely.
 *
 * The result: no dead links for anyone, in either family.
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

describe("Sidebar — laboratory admin nav", () => {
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

  it("shows 'Users' for a laboratory admin", async () => {
    // The link the lab admin actually needs.
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    await renderSidebar();

    expect(navLabels()).toContain("Users");
    expect(navHrefs()).toContain("/admin/users");
  });

  it("does NOT show 'SaaS Admin' for a laboratory admin", async () => {
    // `/admin` is the platform console — it renders `mockTenants` (every
    // platform's tenant row with MRR) and the global menu/role permission
    // stores. It stays `platformOnly`.
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    await renderSidebar();

    expect(navLabels()).not.toContain("SaaS Admin");
    expect(navHrefs()).not.toContain("/admin");
  });

  it("does NOT show 'Role Permissions' for a laboratory admin", async () => {
    // `/admin/roles` writes are superadmin-only server-side, so it stays
    // `platformOnly`. The lab admin still gets the role registry they need
    // through the Users page's role dropdown.
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    await renderSidebar();

    expect(navLabels()).not.toContain("Role Permissions");
    expect(navHrefs()).not.toContain("/admin/roles");
  });

  it("leaves NO dead links for a laboratory admin", async () => {
    // Every href the lab admin sees must be a route they can actually open.
    // The platform-only ones are gone, and `/admin/users` is now dual-family.
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    await renderSidebar();

    const hrefs = navHrefs();
    expect(hrefs).not.toContain("/admin");
    expect(hrefs).not.toContain("/admin/roles");
    expect(hrefs).toContain("/admin/users");
  });

  it("keeps the laboratory nav intact for a laboratory admin", async () => {
    // The regression guard: the lab is unaffected by the admin-section trim.
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    await renderSidebar();

    const labels = navLabels();
    expect(labels).toContain("Dashboard");
    expect(labels).toContain("Samples");
    expect(labels).toContain("Quotations");
    expect(labels).toContain("Clients");
    expect(labels).toContain("Settings");
  });

  it("leaves the PLATFORM nav unchanged for a superadmin", async () => {
    // The platform sidebar is a separate branch that returns before any
    // tenant filter runs — all four items survive.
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
});
