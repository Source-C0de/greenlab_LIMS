/**
 * @vitest-environment jsdom
 *
 * Regression tests for the account dropdown — the missing superadmin
 * LOGOUT BUTTON.
 *
 * ── The bug ───────────────────────────────────────────────────────────────
 *
 * The header rendered the account dropdown only when the TENANT `user` was
 * truthy:
 *
 *     {user ? <DropdownMenu>…</DropdownMenu> : <static circle />}
 *
 * A superadmin signed in at `/superadmin` has `user === null` and
 * `superadminUser !== null` — the tenant and platform identities are separate
 * (separate token families, separate identity tables; ADR 0007). So the
 * superadmin got a DEAD CIRCLE: no menu, and — the reported symptom — NO
 * LOGOUT BUTTON AT ALL.
 *
 * The fix: the dropdown renders for EITHER identity, and the single sign-out
 * item ends whichever session is active:
 *   - platform session → `superadminLogout()` → `/superadmin`
 *   - tenant session   → `logout()`          → `/login`
 *
 * It used to render TWO items — one per identity — which only showed up when
 * both sessions were live. That state was reachable and persistent (the tenant
 * bootstrap restores the lab session on every page load, and the platform
 * token lives 24 h against the tenant's 15 min), and the two items read
 * identically in Arabic ("تسجيل الخروج") despite ending different sessions.
 *
 * ── Why the dropdown menu is mocked ───────────────────────────────────────
 *
 * Radix's `DropdownMenuContent` renders into a PORTAL and only mounts when
 * the trigger is opened by a pointer event, which jsdom does not reproduce
 * reliably (no layout, no real focus handling). Rather than fight it, the
 * dropdown primitives are replaced with plain elements that render their
 * children eagerly and expose `onSelect` as an `onClick`. The test then
 * asserts on the ACTUAL sign-out handler — which is the thing that matters —
 * rather than on Radix's open/close choreography.
 *
 * NOTE ON STORAGE: these tests never touch `window.localStorage`. The
 * pre-existing DOM-suite failures come from `window.localStorage` being
 * `undefined` under this Node/jsdom combination, so a new DOM test that
 * reads or writes storage would fail for an unrelated reason. The header's
 * identity comes from the session ports, not from storage.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Router, useLocation } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

// ── The Radix replacement ─────────────────────────────────────────────────
//
// `onSelect` becomes `onClick`; the content always renders. Everything else
// about the shape is preserved so the header's JSX is unchanged.

vi.mock("@/shared/ui/dropdown-menu", () => ({
  // Each menu gets its OWN wrapper so the test can tell the account menu
  // apart from the notification bell's menu — both live in the header.
  DropdownMenu: ({ children }: { children: ReactNode }) => (
    <div data-testid="dropdown-root">{children}</div>
  ),
  DropdownMenuTrigger: ({
    children,
    asChild: _asChild,
    ...rest
  }: {
    children: ReactNode;
    asChild?: boolean;
  }) => <button type="button" {...rest}>{children}</button>,
  DropdownMenuContent: ({ children }: { children: ReactNode }) => (
    <div data-testid="dropdown-content">{children}</div>
  ),
  DropdownMenuItem: ({
    children,
    onSelect,
    ...rest
  }: {
    children: ReactNode;
    onSelect?: (e: { preventDefault: () => void }) => void;
    [key: string]: unknown;
  }) => (
    <button
      type="button"
      onClick={(e) => {
        // The real handler calls `e.preventDefault()` to stop Radix from
        // closing the menu. `preventDefault` exists on a React synthetic event,
        // so a real event satisfies both shapes.
        onSelect?.(e);
      }}
      {...rest}
    >
      {children}
    </button>
  ),
  DropdownMenuLabel: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuSeparator: () => <hr />,
}));

// The theme provider is not the subject of these tests.
vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "light", setTheme: () => {} }),
}));

// The health badge reaches for the network.
vi.mock("@/infrastructure/api/tanstack-queries", () => ({
  useHealth: () => ({ isLoading: false, isError: false, error: null, data: null }),
  // The account menu shows the user's role label, which is resolved from the
  // role registry. The registry is empty here — the assertions are about
  // WHICH session signs out, not about the label — and the resolver
  // degrades to the raw slug.
  useRoles: () => ({ data: [], isLoading: false, isError: false, error: null }),
}));

import { Header } from "@/presentation/components/layout/Header";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { NotificationProvider } from "@/presentation/providers/NotificationContext";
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

interface StubSession extends AuthSession {
  signOutCalls: () => number;
}

/** A session stub whose `signOut()` counts its calls. */
function stubSession(session: AuthUser | null): StubSession {
  const listeners = new Set<(s: Session | null) => void>();
  const built = session
    ? {
        user: session,
        token: "token",
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      }
    : null;
  let signOutCalls = 0;

  const stub = {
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
    async signOut() {
      signOutCalls += 1;
    },
    currentToken() {
      return built?.token ?? null;
    },
    subscribe(listener: (s: Session | null) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    signOutCalls: () => signOutCalls,
  };
  return stub as unknown as StubSession;
}

const TENANT_ADMIN = userFor("admin", "U-1");
const PLATFORM_ADMIN = userFor("superadmin", "SA-1");

/** Render the header and wait for both bootstraps to settle. */
async function renderHeader() {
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
  // initialPath=…>` is not a wouter v3 prop — it is silently ignored.)
  const loc = memoryLocation({ path: "/admin" });

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <NotificationProvider>
          <AuthProvider>
            <Router hook={loc.hook}>
              <Header toggleSidebar={() => {}} />
              <Probe />
            </Router>
          </AuthProvider>
        </NotificationProvider>
      </AppProvider>
    </QueryClientProvider>,
  );

  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

  return { result, landed: () => landed };
}

/**
 * The account dropdown's content element.
 *
 * Scoped by the "Account menu" TRIGGER rather than by the header: the
 * notification bell renders a dropdown of its own, and both live inside the
 * header, so a bare `getByTestId("dropdown-content")` matches two elements.
 * The trigger is found by its aria-label and the content is the one in the
 * same dropdown root.
 */
function accountMenu(): HTMLElement {
  const trigger = screen.queryByLabelText("Account menu");
  if (!trigger) throw new Error("the account menu trigger was not rendered");
  const root = trigger.closest('[data-testid="dropdown-root"]');
  const content = root?.querySelector('[data-testid="dropdown-content"]');
  if (!content) throw new Error("the account dropdown was not rendered");
  return content as HTMLElement;
}

/** The text of every sign-out item in the account menu. */
function signOutLabels(): string[] {
  return Array.from(accountMenu().querySelectorAll("button"))
    .map((b) => b.textContent?.trim() ?? "")
    .filter((label) => /logout|sign out/i.test(label));
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("Header account menu — platform session", () => {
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

  it("renders the account menu for a PLATFORM-ONLY session", async () => {
    // THE HEADLINE REGRESSION. Before the fix this rendered a dead circle:
    // no menu and NO LOGOUT BUTTON.
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    await renderHeader();

    expect(accountMenu()).toBeTruthy();
    expect(screen.getByLabelText("Account menu")).toBeTruthy();
  });

  it("offers a Logout item for a PLATFORM-ONLY session", async () => {
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(PLATFORM_ADMIN);

    await renderHeader();

    expect(signOutLabels()).toEqual(["Logout"]);
  });

  it("signs the PLATFORM session out and lands on /superadmin", async () => {
    const tenant = stubSession(null);
    const superadmin = stubSession(PLATFORM_ADMIN);
    (container as { auth: AuthSession }).auth = tenant;
    (container as { superadminAuth: AuthSession }).superadminAuth = superadmin;

    const { landed } = await renderHeader();

    const logout = accountMenu().querySelector("button");
    expect(logout).toBeTruthy();

    await act(async () => {
      fireEvent.click(logout!);
    });

    // The PLATFORM session was signed out…
    expect(superadmin.signOutCalls()).toBe(1);
    // …and NOT the tenant session (there is none, but the call must not
    // have been made against the tenant adapter either).
    expect(tenant.signOutCalls()).toBe(0);
    // …and the landing page is the PLATFORM login, not the tenant one.
    expect(landed()).toBe("/superadmin");
  });

  it("still signs the TENANT session out to /login", async () => {
    // The regression guard: the tenant path must be unchanged.
    const tenant = stubSession(TENANT_ADMIN);
    const superadmin = stubSession(null);
    (container as { auth: AuthSession }).auth = tenant;
    (container as { superadminAuth: AuthSession }).superadminAuth = superadmin;

    const { landed } = await renderHeader();

    const logout = accountMenu().querySelector("button");
    expect(logout).toBeTruthy();

    await act(async () => {
      fireEvent.click(logout!);
    });

    expect(tenant.signOutCalls()).toBe(1);
    expect(superadmin.signOutCalls()).toBe(0);
    expect(landed()).toBe("/login");
  });

  it("offers ONE sign-out item for a dual session", async () => {
    // A dual session used to render TWO items — "Sign out of platform" and
    // "Logout" — which in Arabic are the SAME string ("تسجيل الخروج") even
    // though they end different sessions. That is a trap: the operator
    // cannot tell which one signs them out of what.
    //
    // The account menu now offers a single item that ends whichever
    // identity is active.
    const tenant = stubSession(TENANT_ADMIN);
    const superadmin = stubSession(PLATFORM_ADMIN);
    (container as { auth: AuthSession }).auth = tenant;
    (container as { superadminAuth: AuthSession }).superadminAuth = superadmin;

    await renderHeader();

    expect(signOutLabels()).toHaveLength(1);
  });

  it("signs the PLATFORM session out for a dual session", async () => {
    // The single item ends the PLATFORM session — the platform identity is
    // the one the account menu describes (`accountUser = user ?? superadminUser`
    // … the platform session is what a superadmin signed in at `/superadmin`
    // came for).
    //
    // NOTE: a real dual session is now unreachable by signing in at
    // `/superadmin` — that sign-in ends the lab session (see
    // `AuthContext.superadminLogin`). It is still reachable by a tenant user
    // who signs into the console, so the path stays covered.
    const tenant = stubSession(TENANT_ADMIN);
    const superadmin = stubSession(PLATFORM_ADMIN);
    (container as { auth: AuthSession }).auth = tenant;
    (container as { superadminAuth: AuthSession }).superadminAuth = superadmin;

    const { landed } = await renderHeader();

    const item = Array.from(accountMenu().querySelectorAll("button")).find((b) =>
      /logout|sign out/i.test(b.textContent ?? ""),
    );
    expect(item).toBeTruthy();

    await act(async () => {
      fireEvent.click(item!);
    });

    expect(superadmin.signOutCalls()).toBe(1);
    expect(tenant.signOutCalls()).toBe(0);
    expect(landed()).toBe("/superadmin");
  });

  it("renders no account menu when there is no session at all", async () => {
    (container as { auth: AuthSession }).auth = stubSession(null);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    await renderHeader();

    expect(screen.queryByLabelText("Account menu")).toBeNull();
    // The notification bell's own dropdown is still there — the account
    // dropdown is the one that must be absent.
    expect(
      document.querySelectorAll('[data-testid="dropdown-root"]').length,
    ).toBeLessThan(2);
  });
});
