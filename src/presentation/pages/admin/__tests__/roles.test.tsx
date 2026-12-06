/**
 * @vitest-environment jsdom
 *
 * Tests for the "Assign Menus" modal on the Roles admin page.
 *
 * ── The bug ──────────────────────────────────────────────────────────────
 *
 * The modal rendered the backend's 10-key ADMIN catalogue
 * (`SEED_ADMIN_MENU_KEYS`) while the sidebar reads the SPA's own 32
 * `MenuKey`s (`MENU_REGISTRY`). Only 5 keys overlapped, so assigning
 * "Accounting" wrote `accounting` while the sidebar checked
 * `accounting_dashboard` — the assignment was inert and the user's menu
 * never changed.
 *
 * These tests pin the fixed behaviour:
 *
 *   - the modal lists the SAME 32 keys the sidebar reads;
 *   - un-ticking a key and saving actually removes it from the role's
 *     matrix — the user's exact reported scenario.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import RolesPage from "@/presentation/pages/admin/roles";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { useRoleMenuMatrix } from "@/presentation/hooks/useRoleMenuMatrix";
import { MENU_KEY_LIST } from "@/infrastructure/mock/data/menuPermissions";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";

const MATRIX_KEY = "glims_role_menu_matrix_v2";

const SUPERADMIN_USER: AuthUser = {
  id: "SA-1",
  username: "ops",
  email: "ops@greenlab.com",
  fullName: "Ops",
  fullNameAr: null,
  role: "superadmin",
  isActive: true,
  clientId: null,
  lastLoginAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function superadminSession(): AuthSession {
  const session: Session = {
    user: SUPERADMIN_USER,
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

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router>
            <RolesPage />
          </Router>
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );
}

/** Open the "Assign Menus" modal for a role. */
async function openModal(role: string) {
  const trigger = await screen.findByTestId(`role-assign-menus-${role}`);
  await act(async () => {
    fireEvent.click(trigger);
  });
}

/** Click a menu row's checkbox in the modal. */
async function toggleRow(key: string) {
  const row = await screen.findByTestId(`assign-menus-row-${key}`);
  const checkbox = row.querySelector('button[role="checkbox"]');
  if (!checkbox) throw new Error(`no checkbox in row ${key}`);
  await act(async () => {
    fireEvent.click(checkbox);
  });
}

/** Click "Save" in the modal. */
async function save() {
  const button = await screen.findByRole("button", { name: /save|حفظ/i });
  await act(async () => {
    fireEvent.click(button);
  });
}

/** The matrix as the sidebar would read it. */
function matrixSnapshot(): Record<string, string[]> {
  const raw = window.localStorage.getItem(MATRIX_KEY);
  return raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
}

describe("Roles page — Assign Menus modal", () => {
  let originalAuth: AuthSession;

  beforeEach(() => {
    // Force MOCK mode. The repo's `.env.local` sets `VITE_USE_API=true`,
    // which would make the page render the server's role list (empty here,
    // because there is no backend in the test run) instead of the mock
    // registry. The bug this file pins is a MOCK-mode bug.
    vi.stubEnv("VITE_USE_API", "false");
    window.localStorage.clear();
    originalAuth = container.auth;
    (container as { auth: AuthSession }).auth = superadminSession();
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    cleanup();
    window.localStorage.clear();
    vi.unstubAllEnvs();
  });

  it("lists the 32 menu keys the sidebar actually reads", async () => {
    renderPage();
    await openModal("analyst");

    for (const key of MENU_KEY_LIST) {
      expect(screen.getByTestId(`assign-menus-row-${key}`)).toBeTruthy();
    }
  });

  it("no longer lists the stale 10-key admin catalogue", async () => {
    renderPage();
    await openModal("analyst");

    // These were the old catalogue's keys. They are NOT part of the
    // sidebar's vocabulary, so they must not appear.
    for (const key of ["accounting", "invoices", "users", "roles", "test_parameters"]) {
      expect(screen.queryByTestId(`assign-menus-row-${key}`)).toBeNull();
    }
  });

  it("shows the real sidebar keys instead", async () => {
    renderPage();
    await openModal("analyst");

    // The keys the sidebar checks for the accountant and admin.
    expect(screen.getByTestId("assign-menus-row-accounting_dashboard")).toBeTruthy();
    expect(screen.getByTestId("assign-menus-row-saas_admin")).toBeTruthy();
    expect(screen.getByTestId("assign-menus-row-billing")).toBeTruthy();
  });

  it("REMOVES a menu from the role when it is un-ticked and saved", async () => {
    // ── The user's exact scenario ──────────────────────────────────────
    // "if i don't assign any menu ... it still remains same".
    renderPage();
    await openModal("analyst");

    // `samples` is enabled in the analyst seed.
    expect(
      screen.getByTestId("assign-menus-row-samples").getAttribute("data-state"),
    ).not.toBe("unchecked");

    await toggleRow("samples");
    await save();

    // The matrix must no longer contain `samples` for the analyst.
    const persisted = matrixSnapshot();
    expect(persisted.analyst ?? []).not.toContain("samples");
  });

  it("restores a menu when it is re-ticked and saved", async () => {
    renderPage();
    await openModal("analyst");

    await toggleRow("samples");
    await save();
    expect(matrixSnapshot().analyst ?? []).not.toContain("samples");

    await openModal("analyst");
    await toggleRow("samples");
    await save();

    expect(matrixSnapshot().analyst ?? []).toContain("samples");
  });

  it("empties the role when every menu is un-ticked", async () => {
    renderPage();
    await openModal("analyst");

    // Un-tick everything the modal lists.
    //
    // A parent whose children do not all agree reports "indeterminate", so
    // it counts as "on" here — the loop must switch those off too, or the
    // group would survive the sweep.
    for (const key of MENU_KEY_LIST) {
      const row = screen.getByTestId(`assign-menus-row-${key}`);
      const checkbox = row.querySelector('button[role="checkbox"]');
      const state = checkbox?.getAttribute("data-state");
      if (state === "checked" || state === "indeterminate") {
        await toggleRow(key);
      }
    }
    await save();

    expect(matrixSnapshot().analyst ?? []).toEqual([]);
  });

  it("writes keys the sidebar can actually match", async () => {
    renderPage();
    await openModal("lab_manager");

    // `accounting_dashboard` is NOT in the lab_manager seed — ticking it
    // is a GRANT. The old 10-key catalogue wrote `accounting` here, a key
    // no sidebar item uses, so the grant was silently inert.
    await toggleRow("accounting_dashboard");
    await save();

    const persisted = matrixSnapshot();
    expect(persisted.lab_manager ?? []).toContain("accounting_dashboard");
    // Every persisted key must be one the sidebar actually checks.
    for (const key of persisted.lab_manager ?? []) {
      expect(MENU_KEY_LIST).toContain(key);
    }
    // The stale vocabulary must not appear at all.
    expect(persisted.lab_manager ?? []).not.toContain("accounting");
  });

  it("keeps the store readable by the sidebar after saving", async () => {
    renderPage();
    await openModal("analyst");
    await toggleRow("workflow");
    await save();

    // The sidebar reads the same store through `useRoleMenuMatrix`.
    let enabled: boolean | null = null;
    function Probe() {
      const matrix = useRoleMenuMatrix();
      enabled = matrix.isRoleEnabled("analyst", "workflow");
      return null;
    }
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Probe />
      </QueryClientProvider>,
    );

    expect(enabled).toBe(false);
  });
});

// ── Independent access to a parent and its children ───────────────────────
//
// "Samples" is a parent menu; "Samples List" and "Sample Receiving" are its
// children. The user wants to grant those two INDEPENDENTLY — the grant
// must not be inherited from the parent, and the parent must not be granted
// implicitly when a child is.
//
// These tests pin the NESTED rendering, the tri-state parent, and — the
// important one — that a saved set can contain a child WITHOUT its parent.

describe("Roles page — Assign Menus modal, parent and children", () => {
  let originalAuth: AuthSession;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    window.localStorage.clear();
    originalAuth = container.auth;
    (container as { auth: AuthSession }).auth = superadminSession();
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    cleanup();
    window.localStorage.clear();
    vi.unstubAllEnvs();
  });

  /** The checkbox state of a row: "checked" | "unchecked" | "indeterminate". */
  async function rowState(key: string): Promise<string | null> {
    const row = await screen.findByTestId(`assign-menus-row-${key}`);
    return (
      row.querySelector('button[role="checkbox"]')?.getAttribute("data-state") ??
      null
    );
  }

  it("nests the children under their parent", async () => {
    renderPage();
    await openModal("analyst");

    const parent = screen.getByTestId("assign-menus-row-samples");
    const child = screen.getByTestId("assign-menus-row-samples_receiving");

    // The child is rendered INSIDE the parent's wrapper, so the grouping is
    // visible — that is what makes the independence legible.
    //
    // (`toContainElement` needs jest-dom, which this suite does not load,
    // so the containment is checked against the raw DOM.)
    expect(parent.parentElement?.contains(child)).toBe(true);
  });

  it("ticking a parent ticks its children too", async () => {
    renderPage();
    await openModal("analyst");

    // The analyst seed already ticks `samples`. Un-tick it first — the
    // parent is a bulk control, so its children go off with it — then tick
    // it again and check the children came back with it.
    await toggleRow("samples");
    expect(await rowState("samples_receiving")).toBe("unchecked");
    expect(await rowState("samples_list")).toBe("unchecked");

    await toggleRow("samples");
    expect(await rowState("samples")).toBe("checked");
    expect(await rowState("samples_receiving")).toBe("checked");
    expect(await rowState("samples_list")).toBe("checked");
  });

  it("shows the parent as indeterminate when only some children are granted", async () => {
    renderPage();
    await openModal("analyst");

    // Un-tick the parent (which takes its children with it), then tick ONE
    // child. The parent must read as PARTLY granted.
    await toggleRow("samples");
    await toggleRow("samples_receiving");

    expect(await rowState("samples_receiving")).toBe("checked");
    expect(await rowState("samples")).toBe("indeterminate");
  });

  it("ticking a child does NOT tick the parent", async () => {
    renderPage();
    await openModal("analyst");

    await toggleRow("samples");
    expect(await rowState("samples")).toBe("unchecked");

    await toggleRow("samples_receiving");

    // The parent is NOT granted — only the child is.
    expect(await rowState("samples_receiving")).toBe("checked");
    expect(await rowState("samples")).not.toBe("checked");
  });

  it("SAVES a granted child without its parent", async () => {
    // ── The user's exact scenario ──────────────────────────────────────
    // Grant "Sample Receiving" to a role WITHOUT granting "Samples".
    renderPage();
    await openModal("analyst");

    await toggleRow("samples");
    await toggleRow("samples_receiving");
    await save();

    const persisted = matrixSnapshot();
    expect(persisted.analyst ?? []).toContain("samples_receiving");
    expect(persisted.analyst ?? []).not.toContain("samples");
    // The sibling was never granted either.
    expect(persisted.analyst ?? []).not.toContain("samples_list");
  });

  it("saves exactly the set the admin saw ticked", async () => {
    renderPage();
    await openModal("analyst");

    await toggleRow("samples");
    await toggleRow("samples_receiving");

    // Read the LEAF keys' states before saving — the modal closes on save.
    //
    // The PARENT's checkbox describes the GROUP (itself plus its
    // children), so "indeterminate" means the group is mixed — it does NOT
    // mean the parent's own key is granted. The per-key grant is what the
    // persisted set records, and for a LEAF the checkbox is exactly that.
    //
    // So the invariant to pin is:
    //
    //   - every leaf that reads "checked" is in the persisted set;
    //   - every leaf that reads "unchecked" is absent from it;
    //   - the parent whose group is mixed is NOT in the set, because the
    //     admin switched it off and only re-ticked the one child.
    const leafChecked: string[] = [];
    const leafUnchecked: string[] = [];
    for (const key of MENU_KEY_LIST) {
      const row = screen.getByTestId(`assign-menus-row-${key}`);
      const state = row.querySelector('button[role="checkbox"]')?.getAttribute("data-state");
      if (state === "checked") leafChecked.push(key);
      else if (state === "unchecked") leafUnchecked.push(key);
    }

    await save();

    const persisted = matrixSnapshot().analyst ?? [];

    for (const key of leafChecked) expect(persisted).toContain(key);
    for (const key of leafUnchecked) expect(persisted).not.toContain(key);

    // And the mixed group's parent itself was NOT granted.
    expect(persisted).not.toContain("samples");
  });
});
