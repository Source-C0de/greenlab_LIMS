/**
 * @vitest-environment jsdom
 *
 * The Client Request DETAIL page — "Send to TE" must land on the Client
 * Request LIST.
 *
 * ── What is pinned ─────────────────────────────────────────────────────────
 *
 * A technical evaluation is not a separate entity: it is the SAME work order
 * sitting in the `te_pending` stage. The CSR still owns the request after
 * sending it — `te_pending` is in `CSR_VISIBLE_WORK_ORDER_STAGES`, so the
 * row is still on the Client Request list with the stage badge reading
 * "TE Pending Approval".
 *
 * The handler used to navigate to `/technical-evaluation` instead, which
 * handed the request off to the lab team and hid it from the person who
 * still owned it. It now returns to `/client-requests`.
 *
 * The page also used to carry a separate "Go to Technical Evaluation →" link
 * — a second path onto the TE list. That link is gone; the TE list is
 * reachable from the sidebar nav.
 *
 * NOTE ON STORAGE: this test never touches `window.localStorage`, which is
 * `undefined` under this Node/jsdom combination — a storage-touching DOM
 * test would fail for that unrelated reason.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import ClientRequestDetail from "@/presentation/pages/client-requests/[id]";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { container } from "@/infrastructure/di/container";
import { Ok } from "@/domain/shared/result";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import type { WorkOrder, WorkOrderStage } from "@/domain/workOrder/model";
import { CSR_VISIBLE_WORK_ORDER_STAGES } from "@/domain/workOrder/model";

// ── Fixtures ───────────────────────────────────────────────────────────────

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

function workOrder(stage: WorkOrderStage): WorkOrder {
  return {
    id: "WO-2026-0001",
    clientId: null,
    clientName: "Al-Marai Company",
    sampleType: "Food",
    sampleName: "Wheat flour",
    description: "probe",
    requestedBy: "probe",
    aofNumber: "AOF-1",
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

/**
 * Stub the work-order port.
 *
 * `transition` records the stage it was asked for and flips the stubbed
 * record to that stage, so the hook's read-back (`useAdvanceWorkOrder.ts`
 * re-reads the record after a successful transition) sees the new stage.
 */
function stubWorkOrders(startStage: WorkOrderStage) {
  const transitions: { id: string; toStage: WorkOrderStage }[] = [];
  let current = workOrder(startStage);

  (container as { workOrders: typeof container.workOrders }).workOrders = {
    ...container.workOrders,
    get: async () => Ok(current),
    transition: async (id, input) => {
      transitions.push({ id, toStage: input.toStage });
      current = workOrder(input.toStage);
      return Ok({
        id: "H-1",
        stage: input.toStage,
        at: "2026-01-01T00:00:00.000Z",
        byUserId: "U-1",
        byUserName: "CSR",
        byUserRole: "receptionist",
        note: input.note,
      });
    },
  };

  return { transitions };
}

// ── Render ─────────────────────────────────────────────────────────────────

async function renderDetail(startStage: WorkOrderStage = "csr_drafting") {
  const { transitions } = stubWorkOrders(startStage);

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  // `record: true` keeps the visited paths, so a test can assert where a
  // navigation landed — or did NOT land.
  const loc = memoryLocation({ path: "/client-requests/WO-2026-0001", record: true });

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router hook={loc.hook}>
            {/* The real route is a SPLAT (`/client-requests/*`) and the page
                reads its id from `useParams()["*"]` — a `:id` param would
                leave the id empty and the record would never load. */}
            <Route path="/client-requests/*">
              <ClientRequestDetail />
            </Route>
            <Route path="/client-requests">
              <div>CSR LIST</div>
            </Route>
            <Route path="/technical-evaluation">
              <div>TE LIST</div>
            </Route>
          </Router>
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );

  await waitFor(() => {
    expect(screen.getByText("Send to TE")).toBeTruthy();
  });

  return { ...result, transitions, loc };
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("the Client Request detail page — sending a request to TE", () => {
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

  it("returns to the Client Request list, not to Technical Evaluation", async () => {
    // The regression: this used to navigate to `/technical-evaluation`,
    // handing the request to the lab team and hiding it from the CSR who
    // still owns it.
    const { transitions, loc } = await renderDetail();

    fireEvent.click(screen.getByText("Send to TE"));

    await waitFor(() => {
      expect(transitions).toEqual([
        { id: "WO-2026-0001", toStage: "te_pending" },
      ]);
    });

    await waitFor(() => {
      expect(loc.history[loc.history.length - 1]).toBe("/client-requests");
    });

    expect(loc.history[loc.history.length - 1]).not.toContain(
      "/technical-evaluation",
    );
    expect(screen.queryByText("TE LIST")).toBeFalsy();
    expect(screen.getByText("CSR LIST")).toBeTruthy();
  });

  it("keeps the request on the CSR list after sending it", async () => {
    // The stage the request lands in must still be one the CSR list shows —
    // otherwise the request would vanish from the list the user was just
    // sent back to.
    expect(CSR_VISIBLE_WORK_ORDER_STAGES).toContain("te_pending");
  });

  it("no longer offers a link to the Technical Evaluation page", async () => {
    await renderDetail();

    expect(screen.queryByText("Go to Technical Evaluation →")).toBeNull();
    expect(
      document.querySelector('a[href="/technical-evaluation"]'),
    ).toBeNull();
  });
});
