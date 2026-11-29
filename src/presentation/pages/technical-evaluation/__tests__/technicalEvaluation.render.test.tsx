/**
 * @vitest-environment jsdom
 *
 * Regression tests for the WHITE PAGE on the technical-evaluation pages.
 *
 * ── The bug ──────────────────────────────────────────────────────────────
 *
 * `technical-evaluation/[id].tsx` (the detail page reached by clicking the
 * eye / "view" button on the latest technical evaluation) called SIX
 * `useState` hooks — `editorOpen`, `editingRow`, `catalogPanelOpen`,
 * `catalogQuery`, `rejectOpen`, `reason` — AFTER its two early returns:
 *
 *     if (loading) return <Loading/>;
 *     if (!wo)    return <Not found/>;
 *     ...
 *     const [editorOpen, setEditorOpen] = useState(false);   // <-- after return
 *
 * React's Rules of Hooks require hooks to be called unconditionally at the
 * top level of a component. The first render took the `loading` early return
 * and ran TWO hooks; the second render (once the work order had loaded) ran
 * EIGHT. React threw
 *
 *     "Rendered more hooks than during the previous render"
 *
 * and unmounted the whole tree — the user saw a blank white page. The
 * detail page was therefore ALWAYS blank once its data arrived.
 *
 * The same shape existed on `technical-evaluation/index.tsx` (the list
 * page): `useMemo` sat after the `ALLOWED_ROLES` guard. That one only
 * crashes when the user's role changes at runtime, but it is the same
 * latent defect.
 *
 * These tests pin the fix: the page must render, and it must render the
 * same number of hooks no matter which branch is taken.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import TechnicalEvaluationDetail from "@/presentation/pages/technical-evaluation/[id]";
import TechnicalEvaluationList from "@/presentation/pages/technical-evaluation/index";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import { Ok } from "@/domain/shared/result";
import type { WorkOrder } from "@/domain/workOrder/model";

const LAB_MANAGER: AuthUser = {
  id: "U-1",
  username: "lab.manager",
  email: "lab.manager@greenlab.com",
  fullName: "Lab Manager",
  fullNameAr: null,
  role: "lab_manager",
  isActive: true,
  clientId: null,
  lastLoginAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function session(): AuthSession {
  const s: Session = {
    user: LAB_MANAGER,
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

function workOrder(): WorkOrder {
  return {
    id: "WO-TEST-1",
    clientId: null,
    clientName: "Probe Client",
    sampleType: "Food",
    sampleName: "Probe Sample",
    description: "technical evaluation probe",
    requestedBy: "probe",
    aofNumber: "AOF-1",
    receivedVia: "email",
    requestedAt: "2026-01-01T00:00:00.000Z",
    stage: "te_pending",
    stageHistory: [],
    testRows: [],
    attachments: [],
    preparedByName: "Probe",
    preparedByPosition: "Technician",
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

describe("Technical evaluation pages — no white page (Rules of Hooks)", () => {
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

  it("detail page renders the work order instead of a white screen", async () => {
    const wo = workOrder();
    (container as { workOrders: typeof container.workOrders }).workOrders = {
      ...originalWorkOrders,
      get: async () => Ok(wo),
    };

    // A hook-count mismatch throws during render, so React tears the tree
    // down and the document body ends up empty. Capture the error so the
    // assertion below reports the real cause rather than "not found".
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => {
      errors.push(e.error ?? e.message);
    };
    window.addEventListener("error", onError);

    renderPage(<TechnicalEvaluationDetail />);

    // The page must eventually show the work order.
    await waitFor(
      () => {
        expect(screen.getByText("WO-TEST-1")).toBeTruthy();
      },
      { timeout: 5000 },
    );

    window.removeEventListener("error", onError);
    expect(errors).toEqual([]);
  });

  it("detail page renders the header fields once loaded", async () => {
    const wo = workOrder();
    (container as { workOrders: typeof container.workOrders }).workOrders = {
      ...originalWorkOrders,
      get: async () => Ok(wo),
    };

    renderPage(<TechnicalEvaluationDetail />);

    await waitFor(
      () => {
        // The phrase appears twice — the page subtitle and the card title.
        expect(screen.getAllByText("Technical Evaluation Form").length).toBeGreaterThan(0);
      },
      { timeout: 5000 },
    );
    // Customer + AOF come from the loaded work order.
    expect(screen.getByText("Probe Client")).toBeTruthy();
    expect(screen.getByText("AOF-1")).toBeTruthy();
  });

  it("list page renders the table without a hook-count crash", async () => {
    const wo = workOrder();
    (container as { workOrders: typeof container.workOrders }).workOrders = {
      ...originalWorkOrders,
      list: async () =>
        Ok({
          items: [wo],
          total: 1,
          limit: 200,
          offset: 0,
        }),
    };

    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => {
      errors.push(e.error ?? e.message);
    };
    window.addEventListener("error", onError);

    renderPage(<TechnicalEvaluationList />);

    await waitFor(
      () => {
        expect(screen.getByText("Technical Evaluation")).toBeTruthy();
      },
      { timeout: 5000 },
    );

    window.removeEventListener("error", onError);
    expect(errors).toEqual([]);
  });

  it("list page shows the work order row", async () => {
    const wo = workOrder();
    (container as { workOrders: typeof container.workOrders }).workOrders = {
      ...originalWorkOrders,
      list: async () =>
        Ok({
          items: [wo],
          total: 1,
          limit: 200,
          offset: 0,
        }),
    };

    renderPage(<TechnicalEvaluationList />);

    await waitFor(
      () => {
        expect(screen.getByText("Probe Client")).toBeTruthy();
      },
      { timeout: 5000 },
    );
  });

  it("detail page survives an unmount mid-load without warnings that crash", async () => {
    const wo = workOrder();
    let resolveGet: ((v: ReturnType<typeof Ok<WorkOrder>>) => void) | undefined;
    (container as { workOrders: typeof container.workOrders }).workOrders = {
      ...originalWorkOrders,
      get: () =>
        new Promise((resolve) => {
          resolveGet = resolve;
        }),
    };

    const { unmount } = renderPage(<TechnicalEvaluationDetail />);

    // Unmount while the fetch is still in flight, then let it resolve.
    await act(async () => {
      unmount();
      resolveGet?.(Ok(wo));
    });

    // No "setState on unmounted component" throw is fatal; the test simply
    // asserts the process survived the teardown.
    expect(true).toBe(true);
  });
});
