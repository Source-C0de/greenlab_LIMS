/**
 * @vitest-environment jsdom
 *
 * Regression test: the quotation wizard must NOT burn a draft number when
 * it is opened with a STALE `?draft=` URL.
 *
 * ── The bug ───────────────────────────────────────────────────────────────
 *
 * The `?draft=` resume path set `draftRefRef.current` only AFTER the async
 * GET resolved. On a 404 it left the ref `null`.
 *
 * The debounced autosave called `ensureDraft(q)`, and `ensureDraft`
 * **CREATES a draft when the ref is null**. So the sequence was:
 *
 *   1. the page opens with `?draft=QUO-2026-D0007`,
 *   2. the resume GET 404s — the draft was deleted, or issued and
 *      re-numbered,
 *   3. the wizard stays on the client step, and the user picks a client,
 *   4. `pickClient` → `ensureDraft` → **CREATE** — a brand-new draft,
 *      which mints a fresh draft number and leaves an orphan row behind.
 *
 * Every visit to the same stale URL minted another number. The draft
 * counter only moves forward, so the gaps in the `QUO-YYYY-DNNNN`
 * sequence are permanent and the numbering becomes untrustworthy.
 *
 * The backend logs showed `PATCH /api/v1/quotations/QUO-2026-D0007 → 404`
 * alongside a `quotation_number_counters` row that read `draft=7` while
 * only ONE quotation row existed.
 *
 * ── The fix ───────────────────────────────────────────────────────────────
 *
 * The autosave is **PATCH-only** — it never creates. Creation stays with
 * the two paths that genuinely mean "the user started a quotation":
 * picking a client (`pickClient`) and seeding from `?fromTe=`.
 *
 * A failed resume is TERMINAL: `draftMissingRef` marks the draft as gone,
 * so neither the autosave nor `ensureDraft` creates a replacement.
 *
 * NOTE ON STORAGE: this test never touches `window.localStorage`. The
 * pre-existing DOM-suite failures come from `window.localStorage` being
 * `undefined` under this Node/jsdom combination, so a new DOM test that
 * reads or writes storage would fail for an unrelated reason.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import NewQuotation from "@/presentation/pages/quotations/new";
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

/** The single mock client the wizard's picker offers. */
const ONE_CLIENT = {
  id: "C001",
  nameEn: "Al-Marai Company",
  nameAr: "شركة المراعي",
  type: "Food & Beverage",
  vatNo: "300001234500003",
  email: "lab@almarai.com",
  phone: "+966-11-470-0000",
  contactPhone: "+966 53 502 2301",
  contactPerson: "Eng. Abdullah Al-Otaibi",
  building: "Exit 7",
  area: "Al Kharj Road",
  address: "Exit 7, Al Kharj Road, Riyadh 11432, Saudi Arabia",
  city: "Riyadh",
  postalCode: "11432",
  country: "Kingdom of Saudi Arabia",
};

/** A quotation record, as the repository hands one back. */
function quotation(overrides: Record<string, unknown> = {}) {
  return {
    draftNumber: "QUO-2026-D0001",
    clientId: "C001",
    clientSnapshot: { nameEn: "Al-Marai Company", nameAr: "شركة المراعي" },
    lineItems: [
      {
        id: "L1",
        source: "catalog",
        specificationId: null,
        name: "pH",
        quantity: 1,
        unitPrice: 100,
        lineTotal: 100,
      },
    ],
    subtotal: 100,
    discountType: "percent",
    discountValue: 0,
    discountAmount: 0,
    vatRate: 0.15,
    vatAmount: 15,
    total: 115,
    notes: "",
    terms: "",
    paymentTerms: "",
    subject: "",
    status: "draft",
    issueDate: "2026-01-01",
    validUntil: "2026-12-31",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    createdBy: "test",
    ...overrides,
  };
}

/**
 * A quotation repository that records every call.
 *
 * `get` is the only method that decides the resume outcome, so it is
 * parameterised; the rest always succeed.
 */
function makeRepository(
  getImpl?: () => Promise<{ ok: boolean; value?: unknown; error?: unknown }>,
) {
  const created: unknown[] = [];
  const updated: { id: string; patch: unknown }[] = [];

  const repo: QuotationRepository = {
    async list() {
      return {
        ok: true,
        value: { items: [], total: 0, limit: 50, offset: 0 },
      };
    },
    async get() {
      if (getImpl) return getImpl() as never;
      return { ok: false, error: { code: "not_found", message: "gone" } };
    },
    async create(input) {
      created.push(input);
      return { ok: true, value: quotation({ draftNumber: "QUO-2026-D9999" }) as never };
    },
    async update(id, patch) {
      updated.push({ id, patch });
      return { ok: true, value: quotation({ draftNumber: id }) as never };
    },
    async issue() {
      return { ok: true, value: quotation() as never };
    },
    async remove() {
      return { ok: true, value: undefined };
    },
    async approve() {
      return { ok: true, value: quotation() as never };
    },
    async reject() {
      return { ok: true, value: quotation() as never };
    },
    async reissue() {
      return { ok: true, value: quotation() as never };
    },
  };

  return { repo, created, updated };
}

/**
 * Render the quotation wizard at `path` with `search` in the URL.
 *
 * The page reads the query string with `new URLSearchParams(window.location.search)`
 * — it does not use the wouter location for it — so the URL is set on
 * `window.history` directly.
 */
async function renderWizardAt(path: string, search = "") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const loc = memoryLocation({ path });
  window.history.replaceState({}, "", `${path}${search}`);

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router hook={loc.hook}>
            <NewQuotation />
          </Router>
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );

  // The resume effect and the clients query are both async.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await Promise.resolve();
  });

  return result;
}

/** Click the client row in the picker — the wizard's "user started" gesture. */
async function pickTheClient() {
  const button = Array.from(document.querySelectorAll("button")).find((b) =>
    /Al-Marai/.test(b.textContent ?? ""),
  );
  expect(button, "the client picker should list the mock client").toBeTruthy();
  await act(async () => {
    (button as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("Quotation wizard — a stale ?draft= URL must not burn a draft number", () => {
  let originalAuth: AuthSession;
  let originalSuperadminAuth: AuthSession;
  let originalQuotations: QuotationRepository;
  let originalClients: unknown;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalSuperadminAuth = container.superadminAuth;
    originalQuotations = container.quotations;
    originalClients = container.clients;

    (container as { auth: AuthSession }).auth = stubSession(
      userFor("lab_manager"),
    );
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);

    // The picker needs at least one client, or the "user picked a client"
    // gesture cannot happen at all.
    (container as { clients: unknown }).clients = {
      async list() {
        return {
          ok: true,
          value: {
            items: [ONE_CLIENT],
            total: 1,
            limit: 200,
            offset: 0,
          },
        };
      },
      async get() {
        return { ok: false, error: { code: "not_found", message: "gone" } };
      },
      async create() {
        return { ok: false, error: { code: "bad_request", message: "no" } };
      },
    };
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { superadminAuth: AuthSession }).superadminAuth =
      originalSuperadminAuth;
    (container as { quotations: QuotationRepository }).quotations =
      originalQuotations;
    (container as { clients: unknown }).clients = originalClients;
    cleanup();
    vi.unstubAllEnvs();
  });

  it("does NOT create a replacement when the resumed draft is GONE", async () => {
    const { repo, created } = makeRepository();
    (container as { quotations: QuotationRepository }).quotations = repo;

    await renderWizardAt("/quotations/new", "?draft=QUO-2026-D0001");
    await pickTheClient();

    // The draft behind the URL no longer exists. Picking a client must NOT
    // mint a replacement draft number.
    expect(created).toHaveLength(0);
  });

  it("does NOT burn a draft number on a SECOND visit to the same stale URL", async () => {
    const { repo, created } = makeRepository();
    (container as { quotations: QuotationRepository }).quotations = repo;

    await renderWizardAt("/quotations/new", "?draft=QUO-2026-D0001");
    await pickTheClient();
    cleanup();

    await renderWizardAt("/quotations/new", "?draft=QUO-2026-D0001");
    await pickTheClient();

    // Two visits, ZERO draft numbers burned.
    expect(created).toHaveLength(0);
  });

  it("does NOT create a draft when the page is opened with NO draft at all", async () => {
    const { repo, created } = makeRepository();
    (container as { quotations: QuotationRepository }).quotations = repo;

    await renderWizardAt("/quotations/new");

    // Nothing was started, so there is nothing to persist.
    expect(created).toHaveLength(0);
  });

  it("STILL creates a draft when the user genuinely starts a quotation", async () => {
    // The guard must not be so broad that it breaks the legitimate path:
    // a fresh quotation (no `?draft=` in the URL) MUST still be created
    // when the user picks a client.
    const { repo, created } = makeRepository();
    (container as { quotations: QuotationRepository }).quotations = repo;

    await renderWizardAt("/quotations/new");
    await pickTheClient();

    expect(created).toHaveLength(1);
  });

  it("PATCHES an existing draft instead of creating one", async () => {
    const { repo, created, updated } = makeRepository(async () => ({
      ok: true,
      value: quotation(),
    }));
    (container as { quotations: QuotationRepository }).quotations = repo;

    await renderWizardAt("/quotations/new", "?draft=QUO-2026-D0001");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });

    // The draft that was resumed is PATCHED, never re-created.
    expect(created).toHaveLength(0);
    expect(updated.length).toBeGreaterThan(0);
    expect(updated[0].id).toBe("QUO-2026-D0001");
  });
});
