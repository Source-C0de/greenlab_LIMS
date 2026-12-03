/**
 * @vitest-environment jsdom
 *
 * Tests for the Settings page's Profile tab — the "Personal Information"
 * section.
 *
 * ── The defect ────────────────────────────────────────────────────────────
 *
 * The Profile tab used to render three HARDCODED strings:
 *
 *     firstName  → "Demo"
 *     lastName   → "User"
 *     email      → "demo@greenlablims.sa"
 *
 * and a "Save Changes" button with no `onClick`. Every signed-in user saw
 * the same three values, and clicking Save did nothing. The backend's
 * self-service surface (`GET`/`PATCH /api/v1/auth/me`) existed and worked,
 * but the page never called it.
 *
 * These tests pin the fixed behaviour:
 *
 *   - the section renders the values the SERVER returns;
 *   - the old placeholder strings are gone;
 *   - Save is disabled until something actually changes;
 *   - Save sends ONLY the self-service fields (`full_name`,
 *     `full_name_ar`, `position_title`) — never `email` or `username`,
 *     which belong to an administrator;
 *   - the read-only identity fields are rendered, not hidden.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import SettingsPage from "@/presentation/pages/settings";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const SESSION_USER: AuthUser = {
  id: "U-001",
  username: "sarah.admin",
  email: "sarah.alotaibi@greenlablims.sa",
  fullName: "Sarah Al-Otaibi",
  fullNameAr: "سارة العتيبي",
  positionTitle: "Laboratory Director",
  role: "admin",
  isActive: true,
  status: "active",
  clientId: null,
  lastLoginAt: "2026-10-17T08:42:00.000Z",
  createdAt: "2023-03-01T09:00:00.000Z",
  updatedAt: "2026-10-17T08:42:00.000Z",
};

/**
 * The wire shape `/auth/me` returns — snake_case, exactly as FastAPI emits
 * it (`app/domains/auth/schemas.py::ProfileOut`). A camelCase stub would
 * silently produce an empty form, which is precisely the class of defect
 * these tests guard against.
 */
const PROFILE_WIRE = {
  id: "U-001",
  email: "sarah.alotaibi@greenlablims.sa",
  username: "sarah.admin",
  full_name: "Sarah Al-Otaibi",
  full_name_ar: "سارة العتيبي",
  position_title: "Laboratory Director",
  role: "admin",
  status: "active",
  is_active: true,
  last_login_at: "2026-10-17T08:42:00.000Z",
  created_at: "2023-03-01T09:00:00.000Z",
  updated_at: "2026-10-17T08:42:00.000Z",
};

function adminSession(): AuthSession {
  const session: Session = {
    user: SESSION_USER,
    token: "token",
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  };
  const listeners = new Set<(s: Session | null) => void>();
  return {
    async restore() {
      return session;
    },
    async signIn() {
      return session;
    },
    adoptSession(s) {
      listeners.forEach((fn) => fn(s));
    },
    async signOut() {},
    currentToken() {
      return session.token;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * The platform identity — a `SuperadminUser`, not a tenant `User`.
 *
 * The backend's `SuperadminUserOut` carries no `username` / `position_title`
 * and no `signature`, which is why those fields render empty on the platform
 * route (`backend/app/domains/superadmin/schemas_auth.py`).
 */
const SUPERADMIN_USER: AuthUser = {
  id: "SA-001",
  username: "",
  email: "ops@greenlab.com",
  fullName: "Initial Superadmin",
  fullNameAr: null,
  positionTitle: null,
  role: "superadmin",
  isActive: true,
  status: "active",
  clientId: null,
  lastLoginAt: "2026-12-02T07:44:36.088638Z",
  createdAt: "2026-11-18T09:25:42.302458Z",
  updatedAt: "2026-12-02T07:44:35.750555Z",
};

/**
 * A session for the SUPERADMIN surface.
 *
 * The two surfaces are separate ports (`container.auth` and
 * `container.superadminAuth`) because the backend mounts two sibling APIs
 * with separate token families and separate identity tables.
 */
function superadminSession(): AuthSession {
  const session: Session = {
    user: SUPERADMIN_USER,
    token: "superadmin-token",
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  };
  const listeners = new Set<(s: Session | null) => void>();
  return {
    async restore() {
      return session;
    },
    async signIn() {
      return session;
    },
    adoptSession(s) {
      listeners.forEach((fn) => fn(s));
    },
    async signOut() {},
    currentToken() {
      return session.token;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * Clear `localStorage`, if the environment has one.
 *
 * jsdom under Node v26 does not always provide `window.localStorage` — it
 * is `undefined`, so `window.localStorage.clear()` throws a TypeError and
 * takes every test in the file down with it. The tests here do not depend
 * on stored state (the session is injected through the DI container), so
 * skipping the clear when it is unavailable is safe.
 */
function clearStorage() {
  window.localStorage?.clear();
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** The envelope the backend's `enveloped` contract returns. */
function envelope(data: unknown) {
  return { data, meta: { request_id: "req-1" } };
}

interface FetchCall {
  url: string;
  method: string;
  body: unknown;
}

/**
 * Stub `fetch` with the endpoints the Profile tab reads:
 * `GET /auth/me` and `PATCH /auth/me`.
 */
function installFetchStub(calls: FetchCall[], profile: unknown = PROFILE_WIRE) {
  const stub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = (init?.method ?? "GET").toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });

    if (url.includes("/auth/me")) {
      if (method === "PATCH") {
        // The server echoes the stored row, merged with the patch.
        return jsonResponse(envelope({ ...(profile as object), ...(body ?? {}) }));
      }
      return jsonResponse(envelope(profile));
    }
    return jsonResponse(envelope({}), 404);
  });
  vi.stubGlobal("fetch", stub);
  return stub;
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const loc = memoryLocation({ path: "/settings" });
  return render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router hook={loc.hook}>
            <SettingsPage />
          </Router>
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );
}

let originalAuth: AuthSession;
let originalSuperadminAuth: AuthSession;

beforeEach(() => {
  // API MODE. The defect was an API-mode defect: the page never called
  // `/auth/me` at all, so the fix has to be proven against the real
  // endpoint.
  vi.stubEnv("VITE_USE_API", "true");
  clearStorage();
  // The session is injected through the DI container, so the page reads a
  // signed-in user without any token being stored.
  originalAuth = container.auth;
  originalSuperadminAuth = container.superadminAuth;
  (container as { auth: AuthSession }).auth = adminSession();
});

afterEach(() => {
  (container as { auth: AuthSession }).auth = originalAuth;
  (container as { superadminAuth: AuthSession }).superadminAuth =
    originalSuperadminAuth;
  cleanup();
  clearStorage();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Settings — Personal Information", () => {
  it("renders the server's values, not the old placeholders", async () => {
    const calls: FetchCall[] = [];
    installFetchStub(calls);
    renderPage();

    await waitFor(() => {
      expect(
        (screen.getByLabelText(/full name \(english\)/i) as HTMLInputElement).value,
      ).toBe("Sarah Al-Otaibi");
    });

    expect(
      (screen.getByLabelText(/full name \(arabic\)/i) as HTMLInputElement).value,
    ).toBe("سارة العتيبي");
    expect(
      (screen.getByLabelText(/position title/i) as HTMLInputElement).value,
    ).toBe("Laboratory Director");
    expect(
      (screen.getByLabelText(/^email/i) as HTMLInputElement).value,
    ).toBe("sarah.alotaibi@greenlablims.sa");
    expect(
      (screen.getByLabelText(/username/i) as HTMLInputElement).value,
    ).toBe("sarah.admin");

    // The old hard-coded strings must be gone.
    expect(screen.queryByDisplayValue("Demo")).toBeNull();
    expect(screen.queryByDisplayValue("User")).toBeNull();
    expect(screen.queryByDisplayValue("demo@greenlablims.sa")).toBeNull();
  });

  it("shows the read-only identity fields, not just the editable ones", async () => {
    const calls: FetchCall[] = [];
    installFetchStub(calls);
    renderPage();

    await waitFor(() => {
      expect(screen.getByLabelText(/^role/i)).toBeTruthy();
    });

    expect(screen.getByLabelText(/^role/i)).toBeTruthy();
    expect(screen.getByLabelText(/^status/i)).toBeTruthy();
    expect(screen.getByLabelText(/last login/i)).toBeTruthy();
  });

  it("disables Save until something changes", async () => {
    const calls: FetchCall[] = [];
    installFetchStub(calls);
    renderPage();

    const save = (await screen.findByRole("button", { name: /save changes/i })) as HTMLButtonElement;
    await waitFor(() => {
      expect(save.disabled).toBe(true);
    });

    const nameInput = screen.getByLabelText(/full name \(english\)/i);
    await act(async () => {
      fireEvent.change(nameInput, { target: { value: "Sarah A. Al-Otaibi" } });
    });

    expect(save.disabled).toBe(false);
  });

  it("sends only the self-service fields on Save", async () => {
    const calls: FetchCall[] = [];
    installFetchStub(calls);
    renderPage();

    const nameInput = await screen.findByLabelText(/full name \(english\)/i);
    await act(async () => {
      fireEvent.change(nameInput, { target: { value: "Sarah A. Al-Otaibi" } });
    });

    const save = screen.getByRole("button", { name: /save changes/i });
    await act(async () => {
      fireEvent.click(save);
    });

    await waitFor(() => {
      const patch = calls.find((c) => c.method === "PATCH");
      expect(patch).toBeTruthy();
    });

    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.url).toContain("/auth/me");
    expect(patch.body).toEqual({
      full_name: "Sarah A. Al-Otaibi",
      full_name_ar: "سارة العتيبي",
      position_title: "Laboratory Director",
    });

    // `email` is the login identity and `username` carries a unique index —
    // neither is self-service, so neither may be sent.
    expect(patch.body as Record<string, unknown>).not.toHaveProperty("email");
    expect(patch.body as Record<string, unknown>).not.toHaveProperty("username");
  });

  it("rejects an empty full name before calling the server", async () => {
    const calls: FetchCall[] = [];
    installFetchStub(calls);
    renderPage();

    const nameInput = await screen.findByLabelText(/full name \(english\)/i);
    await act(async () => {
      fireEvent.change(nameInput, { target: { value: "" } });
    });

    const save = screen.getByRole("button", { name: /save changes/i });
    await act(async () => {
      fireEvent.click(save);
    });

    await waitFor(() => {
      expect(screen.getByText(/full name is required/i)).toBeTruthy();
    });
    expect(calls.find((c) => c.method === "PATCH")).toBeUndefined();
  });
});

/**
 * ── The platform route ─────────────────────────────────────────────────────
 *
 * `/admin/settings` renders this same page behind `platformOnly`
 * (`src/App.tsx:197`). `GET /api/v1/auth/me` is guarded by
 * `get_current_user`, which accepts the TENANT token only
 * (`backend/app/core/deps.py:64`) — so a platform session could only ever
 * get a 401. These tests pin that the page makes NO tenant request on a
 * platform session, and still shows the operator's identity.
 */
describe("Settings — platform (superadmin) session", () => {
  beforeEach(() => {
    // A PLATFORM session only: no tenant session, so the tenant profile
    // query must not fire.
    (container as { auth: AuthSession }).auth = {
      ...adminSession(),
      async restore() {
        return null;
      },
    };
    (container as { superadminAuth: AuthSession }).superadminAuth =
      superadminSession();
  });

  it("never calls the tenant profile endpoint", async () => {
    const calls: FetchCall[] = [];
    installFetchStub(calls);
    renderPage();

    // Give the query every chance to fire.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    // The PROFILE endpoint exactly — not a prefix of it.
    //
    // `GET /api/v1/auth/me/permissions` is a DIFFERENT route with a
    // different guard, and the page legitimately reads it (the signature
    // block is gated on the `signature.hold` permission). A prefix match
    // would swallow that call and fail for the wrong reason. The trailing
    // `?`/`#` guard keeps `/auth/me` from matching `/auth/me/permissions`
    // while still matching a query string on the profile route itself.
    const isProfileCall = (url: string) =>
      /\/api\/v1\/auth\/me(?:[?#]|$)/.test(url);

    expect(
      calls.some((c) => isProfileCall(c.url) && c.method === "GET"),
    ).toBe(false);
  });

  it("shows the platform operator's name instead of an empty profile", async () => {
    const calls: FetchCall[] = [];
    installFetchStub(calls);
    renderPage();

    await waitFor(() => {
      expect(
        (screen.getByLabelText(/full name \(english\)/i) as HTMLInputElement).value,
      ).toBe("Initial Superadmin");
    });

    expect(screen.queryByText(/no profile is loaded/i)).toBeNull();
    expect(
      (screen.getByLabelText(/^email/i) as HTMLInputElement).value,
    ).toBe("ops@greenlab.com");
  });

  it("offers no Save button, because there is no tenant profile to save", async () => {
    const calls: FetchCall[] = [];
    installFetchStub(calls);
    renderPage();

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(screen.queryByRole("button", { name: /save changes/i })).toBeNull();
    expect(calls.find((c) => c.method === "PATCH")).toBeUndefined();
  });
});
