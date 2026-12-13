/**
 * @vitest-environment jsdom
 *
 * Tests for `useAnalysts` — the hook that replaces the hardcoded
 * `mockAnalysts` fixture with the REAL staff directory.
 *
 * WHAT THIS PINS
 * --------------
 *
 * 1. **ONE request, to `/lab-staff`.** The hook used to read the user
 *    DIRECTORY three times — once per role — because `GET /admin/users`
 *    takes a SINGLE `role` slug and the service does an exact
 *    `User.role == slug` match, so repeating the parameter silently
 *    filtered on the LAST value.
 *
 *    That directory is guarded by `users.directory.write`, which only
 *    `admin` holds — deliberately, because it exposes PERSONAL DATA
 *    (emails, usernames, names, position titles, last logins). So a
 *    `lab_manager` got **403 on all three queries**, and the "Assign
 *    technician" picker rendered EMPTY — for exactly the role that
 *    assigns the work.
 *
 *    `/lab-staff` is the narrow replacement: the same people, a THIN
 *    projection, guarded by `tests.write`. One request, because it
 *    filters on a SET of lab roles rather than one exact slug.
 *
 * 2. **THE EMAIL IS EMPTY.** The projection omits the email (personal
 *    data), so the picker disambiguates same-named staff by position
 *    title and role instead. A test that let a real email through would
 *    re-open the disclosure the directory guard exists to prevent.
 *
 * 3. **A failure yields an empty list, not a throw.** The picker must still
 *    render so the user can see that nobody is available.
 *
 * 4. **Mock mode falls back to `mockAnalysts`**, NOT `mockUsers` — the
 *    latter holds only ONE analyst and would shrink the picker from six
 *    rows to one.
 *
 * NOTE ON `localStorage`: these tests do NOT touch it.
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

  it("issues ONE request, to the lab-staff route", async () => {
    vi.stubEnv("VITE_USE_API", "true");

    const listLabStaff = vi
      .spyOn(
        await import("@/infrastructure/api/clients/usersApi"),
        "listLabStaff",
      )
      .mockResolvedValue([]);

    await resolveAnalysts();

    // ONE request — not three. The lab-staff route filters on a SET of
    // roles, so the per-role fan-out that the directory endpoint forced
    // is gone.
    expect(listLabStaff).toHaveBeenCalledTimes(1);
  });

  it("does NOT read the admin user directory", async () => {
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

    vi.spyOn(
      await import("@/infrastructure/api/clients/usersApi"),
      "listLabStaff",
    ).mockResolvedValue([]);

    await resolveAnalysts();

    // The directory is admin-only (it exposes personal data), so reading it
    // from the picker is exactly the bug that left the list empty.
    expect(listUsers).not.toHaveBeenCalled();
  });

  it("maps the lab-staff rows into sorted Analyst entries", async () => {
    vi.stubEnv("VITE_USE_API", "true");

    vi.spyOn(
      await import("@/infrastructure/api/clients/usersApi"),
      "listLabStaff",
    ).mockResolvedValue([
      {
        id: "u2",
        fullName: "Zainab",
        fullNameAr: "زينب",
        positionTitle: "Senior Analyst",
        role: "analyst",
      },
      {
        id: "u1",
        fullName: "Ahmed",
        fullNameAr: null,
        positionTitle: null,
        role: "lab_manager",
      },
      {
        id: "u3",
        fullName: "Maryam",
        fullNameAr: null,
        positionTitle: "QA Reviewer",
        role: "reviewer",
      },
    ]);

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

  it("carries NO email — the projection omits it", async () => {
    vi.stubEnv("VITE_USE_API", "true");

    vi.spyOn(
      await import("@/infrastructure/api/clients/usersApi"),
      "listLabStaff",
    ).mockResolvedValue([
      {
        id: "u1",
        fullName: "Ahmed",
        fullNameAr: null,
        positionTitle: "Lab Manager",
        role: "lab_manager",
      },
    ]);

    const { analysts } = await resolveAnalysts();

    // The email is personal data; the lab-staff route does not carry it,
    // and the picker disambiguates same-named staff by position title and
    // role instead.
    expect(analysts[0].email).toBe("");
  });

  it("de-duplicates rows that share an id", async () => {
    vi.stubEnv("VITE_USE_API", "true");

    vi.spyOn(
      await import("@/infrastructure/api/clients/usersApi"),
      "listLabStaff",
    ).mockResolvedValue([
      {
        id: "u1",
        fullName: "Ahmed",
        fullNameAr: null,
        positionTitle: "Lab Manager",
        role: "lab_manager",
      },
      {
        id: "u1",
        fullName: "Ahmed",
        fullNameAr: null,
        positionTitle: "Lab Manager",
        role: "lab_manager",
      },
    ]);

    const { analysts } = await resolveAnalysts();

    expect(analysts).toHaveLength(1);
  });

  it("returns an EMPTY list when the directory request fails", async () => {
    vi.stubEnv("VITE_USE_API", "true");

    vi.spyOn(
      await import("@/infrastructure/api/clients/usersApi"),
      "listLabStaff",
    ).mockRejectedValue(new Error("boom"));

    const { analysts, error } = await resolveAnalysts();

    // No throw — the picker still renders, empty.
    expect(analysts).toEqual([]);
    expect(error).toBeTruthy();
  });
});
