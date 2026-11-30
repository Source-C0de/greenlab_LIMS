/**
 * @vitest-environment jsdom
 *
 * The issued quotation's detail page — the lifecycle actions.
 *
 * ── What is pinned ─────────────────────────────────────────────────────────
 *
 *   - an ISSUED quotation offers Reissue / Approve / Reject;
 *   - a REJECTED one does too — a rejection is a modifier on the current
 *     version, not a dead end;
 *   - a DRAFT does not (there is nothing to sign off, and nothing to
 *     reissue) and keeps Edit / Delete instead;
 *   - a SUPERSEDED quotation offers neither — it is history;
 *   - the reject dialog refuses an empty reason, because a rejection with
 *     no reason tells the reader nothing.
 *
 * NOTE ON STORAGE: this test never touches `window.localStorage`. The
 * pre-existing DOM-suite failures come from `window.localStorage` being
 * `undefined` under this Node/jsdom combination, so a new DOM test that
 * reads or writes storage would fail for an unrelated reason.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import QuotationDetail from "@/presentation/pages/quotations/[id]";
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

/** A quotation record, as the repository hands one back. */
function quotation(overrides: Record<string, unknown> = {}) {
  return {
    id: "QUO-2026-0001",
    draftNumber: undefined,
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
    subject: "Water testing",
    status: "issued",
    issueDate: "2026-01-01",
    validUntil: "2026-12-31",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    createdBy: "test",
    ...overrides,
  };
}

/** A repository that serves one quotation and records the lifecycle calls. */
function makeRepository(row: Record<string, unknown>, reissueFails = false) {
  const calls: { approve: string[]; reject: string[]; reissue: string[] } = {
    approve: [],
    reject: [],
    reissue: [],
  };

  const repo: QuotationRepository = {
    async list() {
      return {
        ok: true,
        value: { items: [], total: 0, limit: 50, offset: 0 },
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
    async remove() {
      return { ok: true, value: undefined };
    },
    async approve(id) {
      calls.approve.push(id);
      return {
        ok: true,
        value: quotation({ approvedBy: "approver", approvedAt: "2026-01-02T00:00:00.000Z" }) as never,
      };
    },
    async reject(id, reason) {
      calls.reject.push(`${id}:${reason}`);
      return {
        ok: true,
        value: quotation({ rejectedBy: "rejecter", rejectionReason: reason }) as never,
      };
    },
    async reissue(id) {
      calls.reissue.push(id);
      if (reissueFails) {
        return { ok: false, error: { code: "validation_failed", message: "no" } } as never;
      }
      // The reissue is now an editable DRAFT copy — it carries a DRAFT
      // number, not an issued one, and the original stays `issued`.
      return {
        ok: true,
        value: quotation({
          id: undefined,
          draftNumber: "QUO-2026-D0007",
          status: "draft",
          reissuedFrom: id,
        }) as never,
      };
    },
  };

  return { repo, calls };
}

/** A button whose label contains `text`. */
function buttonWith(text: string): HTMLButtonElement | undefined {
  return Array.from(document.querySelectorAll("button")).find((b) =>
    (b.textContent ?? "").includes(text),
  );
}

/**
 * The reject dialog's SUBMIT button.
 *
 * Scoped to the dialog because there are TWO buttons labelled "Reject" on
 * the page — the one that OPENS the dialog and the one inside it that
 * submits. An unscoped lookup finds the page's, which merely re-opens the
 * dialog.
 */
function submitButton(): HTMLButtonElement | undefined {
  const dialog = document.querySelector('[role="dialog"]');
  const scope = dialog ?? document;
  return Array.from(scope.querySelectorAll("button")).find(
    (b) => (b.textContent ?? "").trim() === "Reject",
  );
}

// ── Render ─────────────────────────────────────────────────────────────────

async function renderDetail(
  row: Record<string, unknown>,
  reissueFails = false,
) {
  const { repo, calls } = makeRepository(row, reissueFails);
  (container as { quotations: QuotationRepository }).quotations = repo;

  // `QuotationPreview` awaits `document.fonts.ready` before laying the
  // document out. jsdom does not implement the Font Loading API, so
  // `document.fonts` is undefined and the preview would crash on mount.
  // The promise is resolved immediately — the preview only wants to know
  // that the fonts have loaded.
  if (!document.fonts) {
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { ready: Promise.resolve() },
    });
  }

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  // The detail page reads `useParams().id`, and wouter only populates
  // params from a MATCHING `<Route>`. `record: true` makes the stub keep
  // the visited paths, so a test can assert where a navigation landed.
  const loc = memoryLocation({
    path: "/quotations/QUO-2026-0001",
    record: true,
  });

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router hook={loc.hook}>
            <Route path="/quotations/:id">
              <QuotationDetail />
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

  return { ...result, calls, loc };
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("the issued quotation's detail page", () => {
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

  it("offers reissue, approve and reject on an issued quotation", async () => {
    await renderDetail(quotation({ status: "issued" }));

    expect(buttonWith("Reissue")).toBeTruthy();
    expect(buttonWith("Approve")).toBeTruthy();
    expect(buttonWith("Reject")).toBeTruthy();
    // A draft's actions belong to a draft.
    expect(buttonWith("Edit Draft")).toBeFalsy();
    expect(buttonWith("Delete Draft")).toBeFalsy();
  });

  it("offers the same three actions on a reissued quotation", async () => {
    // A reissued quotation is a CURRENT version — it may itself be
    // reissued again.
    await renderDetail(quotation({ status: "reissued" }));

    expect(buttonWith("Reissue")).toBeTruthy();
    expect(buttonWith("Approve")).toBeTruthy();
    expect(buttonWith("Reject")).toBeTruthy();
  });

  it("offers the same three actions on a rejected quotation", async () => {
    // A rejection is a MODIFIER on the current version, not a dead end —
    // it may still be reissued, approved and re-rejected.
    await renderDetail(
      quotation({ status: "rejected", rejectedBy: "khaled.admin" }),
    );

    expect(buttonWith("Reissue")).toBeTruthy();
    expect(buttonWith("Approve")).toBeTruthy();
    expect(buttonWith("Reject")).toBeTruthy();
  });

  it("offers only print on a superseded quotation", async () => {
    // A superseded quotation is HISTORY — the version that replaced it is
    // the current one, and its content is frozen.
    await renderDetail(quotation({ status: "superseded" }));

    expect(buttonWith("Reissue")).toBeFalsy();
    expect(buttonWith("Approve")).toBeFalsy();
    expect(buttonWith("Reject")).toBeFalsy();
    expect(buttonWith("Print")).toBeTruthy();
  });

  it("keeps edit and delete on a draft, and offers no lifecycle actions", async () => {
    await renderDetail(
      quotation({ status: "draft", id: undefined, draftNumber: "QUO-2026-D0001" }),
    );

    expect(buttonWith("Edit Draft")).toBeTruthy();
    expect(buttonWith("Delete Draft")).toBeTruthy();
    expect(buttonWith("Reissue")).toBeFalsy();
    expect(buttonWith("Approve")).toBeFalsy();
    expect(buttonWith("Reject")).toBeFalsy();
  });

  it("disables approve once the quotation is already approved", async () => {
    await renderDetail(
      quotation({ status: "issued", approvedBy: "someone" }),
    );

    expect((buttonWith("Approve") as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows the approval banner once the quotation is approved", async () => {
    await renderDetail(
      quotation({
        status: "issued",
        approvedBy: "mona.lab",
        approvedAt: "2026-01-02T09:00:00.000Z",
      }),
    );

    expect(document.body.textContent).toContain("mona.lab");
  });

  it("shows the rejection banner with the reason", async () => {
    await renderDetail(
      quotation({
        status: "issued",
        rejectedBy: "khaled.admin",
        rejectionReason: "Prices too low",
      }),
    );

    const text = document.body.textContent ?? "";
    expect(text).toContain("khaled.admin");
    expect(text).toContain("Prices too low");
  });

  it("records the approval when approve is clicked", async () => {
    const { calls } = await renderDetail(quotation({ status: "issued" }));

    await act(async () => {
      (buttonWith("Approve") as HTMLButtonElement).click();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(calls.approve).toEqual(["QUO-2026-0001"]);
  });

  it("refuses an empty rejection reason", async () => {
    const { calls } = await renderDetail(quotation({ status: "issued" }));

    // Open the dialog.
    await act(async () => {
      (buttonWith("Reject") as HTMLButtonElement).click();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    // Submit with nothing typed.
    const submit = submitButton();
    expect(submit, "the reject dialog should be open").toBeTruthy();
    await act(async () => {
      (submit as HTMLButtonElement).click();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    // The request was never made — a rejection with no reason tells the
    // reader nothing.
    expect(calls.reject).toEqual([]);
    expect(document.body.textContent).toContain("A rejection reason is required.");
  });

  it("records the rejection with its reason", async () => {
    const { calls } = await renderDetail(quotation({ status: "issued" }));

    await act(async () => {
      (buttonWith("Reject") as HTMLButtonElement).click();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    const textarea = document.querySelector(
      "#reject-quotation-reason",
    ) as HTMLTextAreaElement;
    expect(textarea).toBeTruthy();

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )?.set;
      setter?.call(textarea, "Prices too low");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    const submit = submitButton();
    expect(submit, "the reject dialog should be open").toBeTruthy();
    await act(async () => {
      (submit as HTMLButtonElement).click();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(calls.reject).toEqual(["QUO-2026-0001:Prices too low"]);
  });

  it("opens the wizard on the reissue DRAFT", async () => {
    const { calls, loc } = await renderDetail(quotation({ status: "issued" }));

    await act(async () => {
      (buttonWith("Reissue") as HTMLButtonElement).click();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(calls.reissue).toEqual(["QUO-2026-0001"]);
    // The reissue is an editable DRAFT — the user lands in the wizard on
    // it, so they can change what needs changing and issue it again.
    expect(loc.history[loc.history.length - 1]).toBe(
      "/quotations/new?draft=QUO-2026-D0007",
    );
  });

  it("stays on the page when the reissue fails", async () => {
    const { loc } = await renderDetail(quotation({ status: "issued" }), true);

    await act(async () => {
      (buttonWith("Reissue") as HTMLButtonElement).click();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    // No navigation — the user is still looking at the quotation.
    expect(loc.history[loc.history.length - 1]).toBe("/quotations/QUO-2026-0001");
  });
});
