/**
 * @vitest-environment jsdom
 *
 * The Quotation LIST page — deleting a draft must not navigate away.
 *
 * ── What is pinned ─────────────────────────────────────────────────────────
 *
 * The whole `<tr>` is clickable (`DataTable` puts `onRowClick` on the row),
 * and a draft row navigates to `/quotations/new?draft=<id>`. The Delete
 * button sits inside that row, so its click used to bubble to the row
 * handler: the draft was deleted AND the browser landed on the wizard,
 * instead of staying on the list.
 *
 * So:
 *
 *   - Delete removes the draft and leaves the URL on /quotations;
 *   - Delete does NOT navigate to /quotations/new?draft=...;
 *   - clicking the ROW still navigates (the row click is not broken).
 *
 * NOTE ON STORAGE: this test never touches `window.localStorage`. The
 * pre-existing DOM-suite failures come from `window.localStorage` being
 * `undefined` under this Node/jsdom combination, so a new DOM test that
 * reads or writes storage would fail for an unrelated reason.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import QuotationsList from "@/presentation/pages/quotations";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import type { QuotationRepository } from "@/domain/quotation/ports";

// ── Fixtures ───────────────────────────────────────────────────────────────

function userFor(role: AuthUser["role"]): AuthUser {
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

/** A DRAFT quotation, as the repository hands one back. */
function draft(overrides: Record<string, unknown> = {}) {
  return {
    id: "QUO-2026-D0007",
    draftNumber: "QUO-2026-D0007",
    clientId: "C001",
    clientSnapshot: { nameEn: "Al-Marai Company", nameAr: "شركة المراعي" },
    lineItems: [],
    subtotal: 0,
    discountType: "percent",
    discountValue: 0,
    discountAmount: 0,
    vatRate: 0.15,
    vatAmount: 0,
    total: 0,
    subject: "Water testing",
    status: "draft",
    issueDate: "2026-01-01",
    validUntil: "2026-12-31",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    createdBy: "test",
    ...overrides,
  };
}

/** A repository that serves one draft and records the delete calls. */
function makeRepository(row: Record<string, unknown>) {
  const removed: string[] = [];

  const repo: QuotationRepository = {
    async list() {
      return {
        ok: true,
        value: { items: [row as never], total: 1, limit: 50, offset: 0 },
      };
    },
    async get() {
      return { ok: true, value: row as never };
    },
    async create() {
      return { ok: true, value: row as never };
    },
    async update() {
      return { ok: true, value: row as never };
    },
    async issue() {
      return { ok: true, value: row as never };
    },
    async remove(id) {
      removed.push(id);
      return { ok: true, value: undefined };
    },
    async approve() {
      return { ok: true, value: row as never };
    },
    async reject() {
      return { ok: true, value: row as never };
    },
    async reissue() {
      return { ok: true, value: row as never };
    },
  };

  return { repo, removed };
}

/** The button whose accessible name is `name`. */
function buttonNamed(name: string): HTMLButtonElement | undefined {
  return Array.from(document.querySelectorAll("button")).find(
    (b) => b.getAttribute("aria-label") === name,
  );
}

// ── Render ─────────────────────────────────────────────────────────────────

async function renderList(row: Record<string, unknown>) {
  const { repo, removed } = makeRepository(row);
  (container as { quotations: QuotationRepository }).quotations = repo;

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  // `record: true` keeps the visited paths, so a test can assert where a
  // navigation landed — or did NOT land.
  const loc = memoryLocation({ path: "/quotations", record: true });

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router hook={loc.hook}>
            <Route path="/quotations">
              <QuotationsList />
            </Route>
            <Route path="/quotations/new">
              <div>WIZARD</div>
            </Route>
            <Route path="/quotations/:id">
              <div>DETAIL</div>
            </Route>
          </Router>
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );

  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await Promise.resolve();
  });

  return { ...result, removed, loc };
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("the Quotation list page — deleting a draft", () => {
  let originalAuth: AuthSession;
  let originalSuperadminAuth: AuthSession;
  let originalQuotations: QuotationRepository;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalSuperadminAuth = container.superadminAuth;
    originalQuotations = container.quotations;

    (container as { auth: AuthSession }).auth = stubSession(
      userFor("lab_manager"),
    );
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { superadminAuth: AuthSession }).superadminAuth =
      originalSuperadminAuth;
    (container as { quotations: QuotationRepository }).quotations =
      originalQuotations;
    cleanup();
    vi.unstubAllEnvs();
  });

  it("removes the draft without navigating away", async () => {
    const { removed, loc } = await renderList(draft());

    const del = buttonNamed("Delete");
    expect(del).toBeTruthy();

    await act(async () => {
      fireEvent.click(del!);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(removed).toEqual(["QUO-2026-D0007"]);
    // The URL must still be the list.
    expect(loc.history[loc.history.length - 1]).toBe("/quotations");
  });

  it("does not open the wizard for the deleted draft", async () => {
    const { loc } = await renderList(draft());

    const del = buttonNamed("Delete");
    expect(del).toBeTruthy();

    await act(async () => {
      fireEvent.click(del!);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(loc.history[loc.history.length - 1]).not.toContain("/quotations/new");
    expect(screen.queryByText("WIZARD")).toBeFalsy();
  });

  it("still navigates when the ROW itself is clicked", async () => {
    // The fix must not break the row click — that is how a draft is opened.
    const { loc } = await renderList(draft());

    const idCell = screen.getByText("QUO-2026-D0007");
    await act(async () => {
      fireEvent.click(idCell.closest("tr")!);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(loc.history[loc.history.length - 1]).toContain(
      "/quotations/new?draft=",
    );
  });
});
