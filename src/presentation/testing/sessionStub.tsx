/**
 * A session stub for DOM tests that need an AUTHENTICATED identity.
 *
 * ── Why this exists ───────────────────────────────────────────────────────
 *
 * Several components read `usePermissions()`, and that hook calls
 * `useAuth()` — so rendering one of them requires an `AuthProvider` in the
 * tree. Without it React throws "useAuth must be used within an
 * AuthProvider" and the component never mounts.
 *
 * The mock auth adapter is not usable for this: its `restore()` boots
 * ANONYMOUS by design, and its `signIn()` mints a session for whatever
 * role the localStorage override names — and `window.localStorage` is
 * `undefined` under this Node/jsdom combination. So the adapter cannot
 * produce a session for a named role in a test.
 *
 * Swapping the DI container's `auth` port for a stub is the way through:
 * the port is the seam, and `AuthProvider` restores from it exactly as it
 * would in the app.
 *
 * NOTE ON STORAGE: nothing here touches `window.localStorage`. The
 * pre-existing DOM-suite failures come from `localStorage` being
 * `undefined` under this Node/jsdom combination, so a test that reads or
 * writes storage fails for an unrelated reason.
 *
 * See `Sidebar.tenant-admin.test.tsx` for the original use of this
 * pattern; this module is the shared form of it.
 */

import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { AuthProvider } from "@/presentation/providers/AuthContext";
import { AppProvider } from "@/presentation/providers/AppContext";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";

/**
 * A user with the given role, shaped like `AuthUser`.
 *
 * The role is what the permission set is resolved FOR — see
 * `usePermissions`, which reads the app-level role (`AppContext.currentRole`)
 * rather than the server's echo.
 */
export function userForRole(role: string, id = "U-1"): AuthUser {
  return {
    id,
    username: role,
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

/**
 * A session port that always restores `user`.
 *
 * Pass `null` to model a surface with NO session — that is how the
 * platform branch of a dual-family route is exercised.
 */
export function stubSession(user: AuthUser | null): AuthSession {
  const listeners = new Set<(s: Session | null) => void>();
  const built: Session | null = user
    ? {
        user,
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

/** Point the DI container's tenant session port at a stub. */
export function setTenantSession(user: AuthUser | null): void {
  (container as { auth: AuthSession }).auth = stubSession(user);
}

/** Point the DI container's platform session port at a stub. */
export function setPlatformSession(user: AuthUser | null): void {
  (container as { superadminAuth: AuthSession }).superadminAuth =
    stubSession(user);
}

/**
 * A provider tree for a component that reads `usePermissions()`.
 *
 * `QueryClientProvider` is required because `usePermissions` issues a
 * TanStack query in API mode, and `AuthProvider` because the hook reads
 * the session through `useAuth()`.
 */
export function AuthenticatedProviders({
  children,
}: {
  children: ReactNode;
}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return (
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>{children}</AuthProvider>
      </AppProvider>
    </QueryClientProvider>
  );
}
