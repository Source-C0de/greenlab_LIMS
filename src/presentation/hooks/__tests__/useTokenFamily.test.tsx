/**
 * @vitest-environment jsdom
 *
 * Regression tests for `useTokenFamily` — the hook that decides WHICH token
 * family a dual-family page presents.
 *
 * ── Why this matters ──────────────────────────────────────────────────────
 *
 * The backend serves `/api/v1/admin/users` and `/api/v1/admin/roles` to two
 * different identities, and it picks the authorization branch by looking at
 * the IDENTITY rather than the route (`backend/app/core/deps.py`):
 *
 *     async def _check(current = Depends(get_current_user_or_superadmin)):
 *         if isinstance(current, SuperadminUser):
 *             return current          # ← tenant role check SKIPPED
 *         if current.role != UserRole.admin:
 *             raise HTTPException(403, ...)
 *
 * The client used to choose the token by "whichever one happens to be in
 * `localStorage`" (`getSuperadminToken() ?? getToken()`). A laboratory
 * `admin` who ALSO had a superadmin token stored would therefore have
 * their writes executed as a PLATFORM principal — the tenant-side
 * authorization silently bypassed. That is exactly what the two-family
 * split (ADR 0007) exists to prevent.
 *
 * The fix makes the family follow the SESSION THAT AUTHENTICATED THE VIEW:
 *
 *   - a tenant session      → present the TENANT token
 *   - a platform-only session → present the SUPERADMIN token
 *   - both                 → the TENANT session governs (it is the one
 *                             that can serve a laboratory page)
 *
 * NOTE ON STORAGE: these tests never touch `window.localStorage`. The
 * pre-existing DOM-suite failures come from `window.localStorage` being
 * `undefined` under this Node/jsdom combination, so a new DOM test that
 * reads or writes storage would fail for an unrelated reason. The hook's
 * behaviour is driven entirely by the session ports, not by storage.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { useTokenFamily } from "@/presentation/hooks/useTokenFamily";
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

/** Render the hook and report the family it resolved. */
async function resolveFamily(): Promise<string> {
  let resolved = "<pending>";

  function Probe() {
    resolved = useTokenFamily();
    return null;
  }

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Probe />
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
  return resolved;
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("useTokenFamily", () => {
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

  it("returns 'tenant' for a TENANT session", async () => {
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    expect(await resolveFamily()).toBe("tenant");
  });

  it("returns 'superadmin' for a PLATFORM-ONLY session", async () => {
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    expect(await resolveFamily()).toBe("superadmin");
  });

  it("returns 'tenant' when BOTH sessions exist — the tenant session governs", async () => {
    // The tenant session is the one that can serve a laboratory page, so it
    // governs the family. Falling through to "superadmin" here would give a
    // laboratory admin platform authority over their own writes.
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    expect(await resolveFamily()).toBe("tenant");
  });

  it("falls back to 'tenant' when NO session is established", async () => {
    // The visitor will be redirected before any query fires. The tenant
    // family is the safer default — it cannot grant platform authority.
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    expect(await resolveFamily()).toBe("tenant");
  });
});
