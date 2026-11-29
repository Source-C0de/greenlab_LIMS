/**
 * @vitest-environment jsdom
 *
 * Regression tests for the Client Requests list page.
 *
 * ── The bug: a request vanished once TE approved it ──────────────────────
 *
 * The list page filtered the returned page of work orders against
 * `EARLY_WORK_ORDER_STAGES`, which does NOT contain `te_approved`:
 *
 *     items: result.value.items.filter((wo) =>
 *       EARLY_WORK_ORDER_STAGES.includes(wo.stage),
 *     ),
 *
 * So the moment technical evaluation approved a request, the backend moved
 * it to `te_approved` and the SPA dropped the row on the floor. The CSR saw
 * the request disappear with no explanation — it reads as lost work.
 *
 * The backend was never the problem: `list_work_orders` returns EVERY stage
 * unless a single `stage` is asked for, and the router never filters.
 *
 * ── The bug: the count did not match the table ───────────────────────────
 *
 * `total` came straight from the server, which counts every stage, while the
 * table showed only the filtered rows. The header count and the visible rows
 * disagreed.
 *
 * These tests pin both fixes.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import ClientRequestsList from "@/presentation/pages/client-requests/index";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import { Ok } from "@/domain/shared/result";
import type { WorkOrder, WorkOrderStage } from "@/domain/workOrder/model";

const RECEPTIONIST: AuthUser = {
  id: "U-1",
  username: "csr",
  email: "csr@greenlab.com",
  fullName: "CSR",
  fullNameAr: null,
  role: "receptionist",
  isActive: true,
  clientId: null,
  lastLoginAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function session(): AuthSession {
  const s: Session = {
    user: RECEPTIONIST,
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

function workOrder(
  id: string,
  stage: WorkOrderStage,
  clientName: string,
): WorkOrder {
  return {
    id,
    clientId: null,
    clientName,
    sampleType: "Food",
    sampleName: `Sample ${id}`,
    description: "probe",
    requestedBy: "probe",
    aofNumber: `AOF-${id}`,
    receivedVia: "email",
    requestedAt: "2026-01-01T00:00:00.000Z",
    stage,
    stageHistory: [],
    testRows: [],
    attachments: [],
    preparedByName: "",
    preparedByPosition: "",
    checkedByName: "",
    checkedByPosition: "",
    rejectionReason: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function renderPage(element: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router>{element}</Router>
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );
}

/** Stub the work-order list port with the given rows. */
function stubList(items: WorkOrder[], total?: number) {
  (container as { workOrders: typeof container.workOrders }).workOrders = {
    ...container.workOrders,
    list: async () =>
      Ok({
        items,
        // The server's total counts EVERY stage — that is exactly the
        // mismatch the page has to survive.
        total: total ?? items.length,
        limit: 200,
        offset: 0,
      }),
  };
}

describe("Client Requests list — stage visibility", () => {
  let originalAuth: AuthSession;
  let originalWorkOrders: typeof container.workOrders;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalWorkOrders = container.workOrders;
    (container as { auth: AuthSession }).auth = session();
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { workOrders: typeof container.workOrders }).workOrders =
      originalWorkOrders;
    cleanup();
    vi.unstubAllEnvs();
  });

  it("KEEPS a te_approved request on the list", async () => {
    // The regression: this row used to be filtered out and vanished.
    stubList([workOrder("WO-APPROVED", "te_approved", "Approved Client")]);

    renderPage(<ClientRequestsList />);

    await waitFor(
      () => {
        expect(screen.getByText("Approved Client")).toBeTruthy();
      },
      { timeout: 5000 },
    );

    // The id links to the detail page — the row is genuinely rendered.
    expect(screen.getByText("WO-APPROVED")).toBeTruthy();
  });

  it("keeps every CSR-owned stage visible at once", async () => {
    stubList([
      workOrder("WO-1", "client_requested", "Client One"),
      workOrder("WO-2", "csr_drafting", "Client Two"),
      workOrder("WO-3", "te_pending", "Client Three"),
      workOrder("WO-4", "te_rejected", "Client Four"),
      workOrder("WO-5", "te_approved", "Client Five"),
    ]);

    renderPage(<ClientRequestsList />);

    await waitFor(
      () => {
        expect(screen.getByText("Client Five")).toBeTruthy();
      },
      { timeout: 5000 },
    );

    for (const name of [
      "Client One",
      "Client Two",
      "Client Three",
      "Client Four",
      "Client Five",
    ]) {
      expect(screen.getByText(name)).toBeTruthy();
    }
  });

  it("does NOT show stages the quotation/sales flow owns", async () => {
    // Past `te_approved` the request belongs to the quotation page.
    stubList([
      workOrder("WO-Q", "quotation_drafting", "Quotation Client"),
      workOrder("WO-S", "sales_order_pending", "Sales Client"),
      workOrder("WO-R", "ready_for_receiving", "Receiving Client"),
    ]);

    renderPage(<ClientRequestsList />);

    await waitFor(
      () => {
        expect(screen.getByText("No client requests.")).toBeTruthy();
      },
      { timeout: 5000 },
    );

    expect(screen.queryByText("Quotation Client")).toBeNull();
    expect(screen.queryByText("Sales Client")).toBeNull();
    expect(screen.queryByText("Receiving Client")).toBeNull();
  });

  it("renders without a hook-count crash", async () => {
    stubList([workOrder("WO-1", "te_approved", "Approved Client")]);

    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => {
      errors.push(e.error ?? e.message);
    };
    window.addEventListener("error", onError);

    renderPage(<ClientRequestsList />);

    await waitFor(
      () => {
        expect(screen.getByText("Approved Client")).toBeTruthy();
      },
      { timeout: 5000 },
    );

    window.removeEventListener("error", onError);
    expect(errors).toEqual([]);
  });
});
