/**
 * @vitest-environment jsdom
 *
 * Tests for `useAnalysts` — the hook that replaces the hardcoded
 * `mockAnalysts` fixture with the REAL staff directory.
 *
 * WHAT THIS PINS
 * --------------
 *
 * 1. **Three requests, not one.** `GET /admin/users` takes a SINGLE `role`
 *    slug (`role: str | None`) and the service does an exact
 *    `User.role == slug` match
 *    (`backend/app/domains/users/service_admin.py:158-164`). Repeating the
 *    parameter silently filters on the LAST value — so asking for all three
 *    lab roles in one request would return only the reviewers. The hook
 *    therefore issues one request per role and merges them.
 *
 * 2. **`page_size` is capped at 100** (`le=100`), so the hook asks for 100
 *    rather than the default 25 — a lab is not truncated.
 *
 * 3. **A failure yields an empty list, not a throw.** The picker must still
 *    render so the user can see that nobody is available.
 *
 * 4. **Mock mode falls back to `mockAnalysts`**, NOT `mockUsers` — the
 *    latter holds only ONE analyst and would shrink the picker from six
 *    rows to one.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { useAnalysts, type Analyst } from "@/presentation/hooks/useAnalysts";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { mockAnalysts } from "@/infrastructure/mock/data";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";

// ── Fixtures ───────────────────────────────────────────────────────────────

const ADMIN: AuthUser = {
  id: "U-1",
  username: "admin",
  email: "admin@greenlab.com",
  fullName: "Admin",
  fullNameAr: null,
  role: "admin",
  isActive: true,
  clientId: null,
  lastLoginAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function session(): AuthSession {
  const s: Session = {
    user: ADMIN,
    token: "token",
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  };
  const listeners = new Set<(x: Session | null) => void>();
  return {
    async restore() {
      return s;
    },
    async signIn() {
      return s;
    },
    adoptSession(next) {
      listeners.forEach((fn) => fn(next));
    },
    async signOut() {},
    currentToken() {
      return s.token;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Render the hook and report what it resolved. */
async function resolveAnalysts(): Promise<{
  analysts: readonly Analyst[];
  isLoading: boolean;
  error: string | null;
}> {
  let resolved: {
    analysts: readonly Analyst[];
    isLoading: boolean;
    error: string | null;
  } = { analysts: [], isLoading: false, error: null };

  function Probe() {
    resolved = useAnalysts();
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

describe("useAnalysts", () => {
  let originalAuth: AuthSession;

  beforeEach(() => {
    originalAuth = container.auth;
    (container as { auth: AuthSession }).auth = session();
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    cleanup();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns the mock corpus in MOCK mode", async () => {
    vi.stubEnv("VITE_USE_API", "false");

    const { analysts, isLoading, error } = await resolveAnalysts();

    expect(error).toBeNull();
    expect(isLoading).toBe(false);
    // The mock corpus — NOT `mockUsers`, which holds only one analyst.
    expect(analysts).toHaveLength(mockAnalysts.length);
    expect(analysts.map((a) => a.id)).toEqual(mockAnalysts.map((a) => a.id));
    // The mock's `specialization` is carried on `positionTitle`, because the
    // mock corpus has no `positionTitle` field and this is the only place
    // that information lives.
    expect(analysts[0].positionTitle).toBe(mockAnalysts[0].specialization);
    expect(analysts[0].email).toBe(mockAnalysts[0].email);
  });

  it("issues ONE request per lab role, each with pageSize 100", async () => {
    vi.stubEnv("VITE_USE_API", "true");

    const listUsers = vi
      .spyOn(
        await import("@/infrastructure/api/clients/usersApi"),
        "listUsers",
      )
      .mockResolvedValue({
        items: [],
        pagination: { limit: 100, offset: 0, total: 0 },
      });

    await resolveAnalysts();

    expect(listUsers).toHaveBeenCalledTimes(3);

    const roles = listUsers.mock.calls.map((c) => c[0]?.role);
    expect(roles).toEqual(["analyst", "lab_manager", "reviewer"]);

    // `page_size` is capped at 100 on the backend (`le=100`), and the
    // default is 25 — asking for 25 would truncate a real lab.
    for (const call of listUsers.mock.calls) {
      expect(call[0]?.pageSize).toBe(100);
    }
  });

  it("merges the three role responses into one sorted list", async () => {
    vi.stubEnv("VITE_USE_API", "true");

    const user = (
      id: string,
      fullName: string,
      role: string,
      fullNameAr: string | null = null,
      positionTitle: string | null = null,
    ) => ({
      id,
      email: `${id}@greenlab.com`,
      username: id,
      fullName,
      fullNameAr,
      positionTitle,
      role,
      isActive: true,
      status: "active" as const,
      clientId: null,
      lastLoginAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    vi.spyOn(
      await import("@/infrastructure/api/clients/usersApi"),
      "listUsers",
    ).mockImplementation(async (filters) => {
      if (filters?.role === "analyst") {
        return {
          items: [user("u2", "Zainab", "analyst", "زينب", "Senior Analyst")],
          pagination: { limit: 100, offset: 0, total: 1 },
        };
      }
      if (filters?.role === "lab_manager") {
        return {
          items: [user("u1", "Ahmed", "lab_manager")],
          pagination: { limit: 100, offset: 0, total: 1 },
        };
      }
      return {
        items: [user("u3", "Maryam", "reviewer", null, "QA Reviewer")],
        pagination: { limit: 100, offset: 0, total: 1 },
      };
    });

    const { analysts } = await resolveAnalysts();

    // Sorted by name.
    expect(analysts.map((a) => a.name)).toEqual(["Ahmed", "Maryam", "Zainab"]);
    expect(analysts.map((a) => a.role)).toEqual([
      "lab_manager",
      "reviewer",
      "analyst",
    ]);
    // The Arabic name and the position title are carried through.
    expect(analysts[2].nameAr).toBe("زينب");
    expect(analysts[2].positionTitle).toBe("Senior Analyst");
    // A user with no Arabic name yields an empty string, not `null`.
    expect(analysts[0].nameAr).toBe("");
    // A user with no position title yields `null` — the component then
    // falls back to the role label.
    expect(analysts[0].positionTitle).toBeNull();
  });

  it("returns an EMPTY list when the directory request fails", async () => {
    vi.stubEnv("VITE_USE_API", "true");

    vi.spyOn(
      await import("@/infrastructure/api/clients/usersApi"),
      "listUsers",
    ).mockRejectedValue(new Error("boom"));

    const { analysts, error } = await resolveAnalysts();

    // No throw — the picker still renders, empty.
    expect(analysts).toEqual([]);
    expect(error).toBeTruthy();
  });
});
