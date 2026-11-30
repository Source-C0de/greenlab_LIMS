/**
 * @vitest-environment jsdom
 *
 * The Test Parameter Catalogue — who may WRITE to it.
 *
 * ── What is pinned ─────────────────────────────────────────────────────────
 *
 *   - the ADMIN sees the "Add Parameter" button;
 *   - the LAB MANAGER sees it too — the catalogue is a LAB-OWNED resource,
 *     and the Lab Manager maintains the test parameters exactly as they
 *     maintain the specifications themselves (the backend's specification
 *     routes already allow `admin` and `lab_manager` to write);
 *   - every other role does NOT, and is told who may.
 *
 * The bug this pins: the button was gated on `currentRole === "admin"`
 * alone, so a Lab Manager who could REACH the page — the role menu matrix
 * grants `lab_manager` the `specifications_test_parameters` key — never
 * saw the button at all.
 *
 * NOTE ON STORAGE: this test never reads or writes `window.localStorage`.
 * The pre-existing DOM-suite failures come from `localStorage` being
 * `undefined` under this Node/jsdom combination, so the role is driven
 * through the STUBBED SESSION instead — `AuthProvider`'s bootstrap copies
 * `session.user.role` into the app context, which is where the page reads
 * it from.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import TestParameterCatalogue from "@/presentation/pages/specifications/test-parameters";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import type { Role } from "@/shared/lib/types";

// ── Fixtures ───────────────────────────────────────────────────────────────

function userFor(role: Role): AuthUser {
  return {
    id: "U-1",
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

/** The catalogue's "Add Parameter" button. */
function addButton(): HTMLElement | undefined {
  return Array.from(document.querySelectorAll("button")).find((b) =>
    (b.textContent ?? "").includes("Add Parameter"),
  );
}

async function renderAs(role: Role) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  // The ROLE COMES FROM THE SESSION. `AuthProvider`'s bootstrap calls
  // `setCurrentRole(session.user.role)`, so the session is the only place
  // the role can be set from — pushing it through the context afterwards
  // would be overwritten by that bootstrap.
  (container as { auth: AuthSession }).auth = stubSession(userFor(role));

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router>
            <TestParameterCatalogue />
          </Router>
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );

  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await Promise.resolve();
  });

  return result;
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("the Test Parameter Catalogue's write affordances", () => {
  let originalAuth: AuthSession;
  let originalSuperadminAuth: AuthSession;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalSuperadminAuth = container.superadminAuth;
    (container as { auth: AuthSession }).auth = stubSession(userFor("admin"));
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { superadminAuth: AuthSession }).superadminAuth =
      originalSuperadminAuth;
    cleanup();
    vi.unstubAllEnvs();
  });

  it("offers the add button to an admin", async () => {
    await renderAs("admin");
    expect(addButton()).toBeTruthy();
  });

  it("offers the add button to a lab manager", async () => {
    // THE BUG: the button was gated on `currentRole === "admin"` alone, so
    // a Lab Manager never saw it — even though the role menu matrix lets
    // them reach the page in the first place.
    await renderAs("lab_manager");
    expect(addButton()).toBeTruthy();
  });

  it("offers no add button to an analyst", async () => {
    await renderAs("analyst");
    expect(addButton()).toBeFalsy();
  });

  it("tells a read-only role who may add", async () => {
    await renderAs("analyst");
    await waitFor(() => {
      expect(document.body.textContent).toContain(
        "Add, edit, and delete are available to the admin and the lab manager.",
      );
    });
  });
});
