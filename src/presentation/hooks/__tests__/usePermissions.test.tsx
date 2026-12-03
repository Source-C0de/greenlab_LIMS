/**
 * @vitest-environment jsdom
 *
 * Regression tests for `usePermissions` — the hook that answers "what may
 * this user do?".
 *
 * ── The bug this pins ─────────────────────────────────────────────────────
 *
 * `usePermissions` used to read the role it resolves permissions for from
 * the SERVER RESPONSE:
 *
 *     const role = myPermissions.data?.role ?? "";
 *
 * In MOCK mode the `useMyPermissions` query is disabled (there is no
 * server), so `data` is `undefined`, the role became `""`, and
 * `mockPermissionsFor("")` fell through to `DEFAULT_CUSTOM_ROLE_PERMISSIONS`
 * — the CUSTOM-role set. Every signed-in role was therefore resolved with
 * the wrong capability set: a `lab_manager` lost `client_requests.te_decide`,
 * an `admin` lost `users.manage`, and so on.
 *
 * The role must come from the APP-LEVEL role (`AppContext.currentRole`),
 * which exists in both modes and is what the sidebar resolves menus against.
 *
 * ── How the role is established here ──────────────────────────────────────
 *
 * The session port is stubbed (the same pattern as
 * `Sidebar.tenant-admin.test.tsx`): `container.auth.restore()` returns a
 * session whose user carries the role under test, and `AuthContext` copies
 * it into `AppContext.currentRole`.
 *
 * NOTE ON STORAGE: this test never touches `window.localStorage` — Node
 * v26's experimental `localStorage` shadows jsdom's on this machine, so
 * reading it throws.
 */

import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { usePermissions } from "@/presentation/hooks/usePermissions";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { AppProvider } from "@/presentation/providers/AppContext";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import { DEFAULT_ROLE_PERMISSIONS } from "@/infrastructure/mock/data/rolePermissionCatalogue";

/** A user with the given role, shaped like `AuthUser`. */
function userFor(role: string): AuthUser {
  return {
    id: "U-1",
    username: String(role),
    email: `${role}@example.com`,
    fullName: `Test ${role}`,
    fullNameAr: null,
    role,
    isActive: true,
    clientId: null,
    lastLoginAt: "2026-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as AuthUser;
}

/** A session port that always restores `user`. */
function stubSession(user: AuthUser): AuthSession {
  const listeners = new Set<(s: Session | null) => void>();
  const built: Session = {
    user,
    token: "token",
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  };
  return {
    async restore() {
      return built;
    },
    async signIn() {
      return built;
    },
    adoptSession(s: Session | null) {
      listeners.forEach((fn) => fn(s));
    },
    async signOut() {},
    currentToken() {
      return built.token;
    },
    subscribe(listener: (s: Session | null) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  } as unknown as AuthSession;
}

function makeWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <AppProvider>
          <AuthProvider>{children}</AuthProvider>
        </AppProvider>
      </QueryClientProvider>
    );
  };
}

let originalAuth: AuthSession;

/** Render the hook with a session whose user carries `role`. */
async function renderWithRole(role: string) {
  (container as { auth: AuthSession }).auth = stubSession(userFor(role));

  const view = renderHook(() => usePermissions(), { wrapper: makeWrapper() });

  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

  await waitFor(() =>
    expect(view.result.current.permissions.size).toBeGreaterThan(0),
  );
  return view;
}

describe("usePermissions — the role the set is resolved FOR", () => {
  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
  });

  it("resolves an admin with the admin set, including the administrative capabilities", async () => {
    const { result } = await renderWithRole("admin");

    expect(result.current.permissions).toContain("users.manage");
    expect(result.current.permissions).toContain("users.directory.write");
    expect(result.current.permissions).toContain("clients.manage");
    expect(result.current.permissions).toContain("samples.reverse");
    expect(result.current.permissions).toContain("test_list.manage");
  });

  it("does NOT grant signature.hold to admin — it is the one deny-listed permission", async () => {
    const { result } = await renderWithRole("admin");

    expect(result.current.permissions).not.toContain("signature.hold");
  });

  it("resolves each built-in role to exactly its seeded set", async () => {
    for (const role of [
      "admin",
      "lab_manager",
      "analyst",
      "reviewer",
      "client",
      "accountant",
      "receptionist",
    ]) {
      const { result, unmount } = await renderWithRole(role);
      const expected = new Set(DEFAULT_ROLE_PERMISSIONS[role]);
      expect(new Set(result.current.permissions)).toEqual(expected);
      unmount();
    }
  });

  it("resolves a lab_manager with te_decide, which the custom-role set lacks", async () => {
    const { result } = await renderWithRole("lab_manager");

    expect(result.current.permissions).toContain("client_requests.te_decide");
    expect(result.current.permissions).toContain("quotations.write");
    expect(result.current.permissions).toContain("test_parameter.manage");

    // The custom-role set deliberately excludes these — if they are present
    // the role was mis-resolved.
    expect(result.current.permissions).not.toContain("users.manage");
    expect(result.current.permissions).not.toContain("clients.manage");
    expect(result.current.permissions).not.toContain("samples.reverse");
  });

  it("resolves a client with the client set", async () => {
    const { result } = await renderWithRole("client");

    expect(result.current.permissions).toContain("portal.access");
    expect(result.current.permissions).not.toContain("dashboard.access");
    expect(result.current.permissions).not.toContain("users.manage");
  });
});

// Capture the pristine adapter before any test swaps it.
originalAuth = container.auth;
