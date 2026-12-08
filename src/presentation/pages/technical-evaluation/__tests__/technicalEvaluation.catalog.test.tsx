/**
 * @vitest-environment jsdom
 *
 * Tests for the Technical Evaluation "Search tests" catalog panel.
 *
 * ── What is being pinned ─────────────────────────────────────────────────
 *
 * The panel used to filter a hardcoded 5-row mock array in the browser. It
 * now reads the REAL catalogue (`GET /api/v1/test-list`) when
 * `VITE_USE_API=true`, and keeps the mock seed rows when it is not — the app
 * is mock-first and must stay that way.
 *
 * Two things are easy to break here and hard to notice:
 *
 *  1. **Mock mode regressing.** The default (`VITE_USE_API=false`) must still
 *     list the 5 seeded tests, still filter them client-side, and still write
 *     the untouched mock payload to the work order.
 *  2. **The search silently becoming client-side.** The real catalogue is
 *     ~660 rows and the endpoint caps `limit` at 200, so filtering one
 *     fetched page in the browser would hide ~70 % of it. The panel must send
 *     `search` to the server instead.
 *
 * The Rules-of-Hooks regression (the historic white page) is pinned in the
 * sibling file `technicalEvaluation.render.test.tsx` and is not duplicated here.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import TechnicalEvaluationDetail from "@/presentation/pages/technical-evaluation/[id]";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { container } from "@/infrastructure/di/container";
import { DEFAULT_ROLE_PERMISSIONS } from "@/infrastructure/mock/data/rolePermissionCatalogue";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import { Ok } from "@/domain/shared/result";
import type { WorkOrder, WorkOrderTestRow } from "@/domain/workOrder/model";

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

function workOrder(testRows: WorkOrderTestRow[] = []): WorkOrder {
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
    testRows,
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

/** The mock seed row the panel must render first in mock mode. */
const MOCK_TITLE = "Salmonella Detection";

/** One real catalogue row, shaped like the backend's `TestListOut`. */
const API_ROW = {
  id: "11111111-1111-1111-1111-111111111111",
  code: "GL-TM-2967",
  spec: "FOOD",
  parameter: "Analysis of Ascorbic acid in Juices",
  mu: null,
  reference: "IH/FDA",
  limit_value: "10-19%",
  is_active: true,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

function envelope(items: unknown[]) {
  return {
    data: items,
    meta: { pagination: { limit: 200, offset: 0, total: items.length } },
  };
}

/**
 * The API-mode `fetch` stub, routed BY URL.
 *
 * Two endpoints are live in API mode, and they answer with different
 * shapes:
 *
 *   - `GET /auth/me/permissions` → `{ data: { role, permissions } }`
 *   - `GET /test-list/…`         → `{ data: [TestListOut], meta }`
 *
 * A single stub that answers every URL with the test-list envelope would
 * resolve the user's PERMISSION SET to the test-list rows' keys — none of
 * which are permission keys — and every permission-gated action would be
 * silently denied. Routing by URL keeps the two contracts apart.
 */
function apiFetchStub() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);

    if (url.includes("/auth/me/permissions")) {
      return new Response(
        JSON.stringify({
          data: {
            role: LAB_MANAGER.role,
            permissions: DEFAULT_ROLE_PERMISSIONS[LAB_MANAGER.role] ?? [],
          },
          meta: {},
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    return new Response(JSON.stringify(envelope([API_ROW])), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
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
            <TechnicalEvaluationDetail />
          </Router>
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );
}

/** Open the catalog panel and wait for it to settle. */
async function openCatalog() {
  const toggle = await screen.findByText("Search tests");
  fireEvent.click(toggle);
  await waitFor(() => {
    expect(screen.queryByText("Search tests")).toBeNull();
  });
}

describe("Technical evaluation — catalog panel reads the real test list", () => {
  let originalAuth: AuthSession;
  let originalWorkOrders: typeof container.workOrders;
  let addTestRow: ReturnType<typeof vi.fn>;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalWorkOrders = container.workOrders;
    (container as { auth: AuthSession }).auth = session();

    addTestRow = vi.fn(async () =>
      Ok({ id: "ROW-1" } as WorkOrderTestRow),
    );
    (container as { workOrders: typeof container.workOrders }).workOrders = {
      ...originalWorkOrders,
      get: async () => Ok(workOrder()),
      listTestRows: async () => Ok([]),
      addTestRow: addTestRow as unknown as typeof addTestRow,
    };

    fetchMock = apiFetchStub();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { workOrders: typeof container.workOrders }).workOrders =
      originalWorkOrders;
    cleanup();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  // -------------------------------------------------------------------
  // Mock mode — the default. Must not regress.
  // -------------------------------------------------------------------

  it("mock mode lists the seeded tests", async () => {
    renderPage();
    await openCatalog();

    expect(screen.getByText(MOCK_TITLE)).toBeTruthy();
    expect(screen.getByText("Total Coliforms")).toBeTruthy();
    expect(screen.getByText("pH Measurement")).toBeTruthy();
    expect(screen.getByText("Total Dissolved Solids")).toBeTruthy();
    expect(screen.getByText("Chloride Analysis")).toBeTruthy();
  });

  it("mock mode filters client-side", async () => {
    renderPage();
    await openCatalog();

    const input = screen.getByPlaceholderText("Search by name, code, or spec...");
    fireEvent.change(input, { target: { value: "chlor" } });

    await waitFor(() => {
      expect(screen.queryByText(MOCK_TITLE)).toBeNull();
    });
    expect(screen.getByText("Chloride Analysis")).toBeTruthy();
  });

  it("mock mode shows no loading spinner", async () => {
    renderPage();
    await openCatalog();

    // The query is disabled in mock mode, so a spinner would hang forever.
    expect(screen.queryByText("Loading the test list…")).toBeNull();
  });

  it("mock mode shows the empty state when nothing matches", async () => {
    renderPage();
    await openCatalog();

    const input = screen.getByPlaceholderText("Search by name, code, or spec...");
    fireEvent.change(input, { target: { value: "zzzzz" } });

    await waitFor(() => {
      expect(screen.getByText("No matches.")).toBeTruthy();
    });
  });

  it("mock mode writes the untouched mock payload to the work order", async () => {
    renderPage();
    await openCatalog();

    const addButtons = screen.getAllByText("Add");
    await act(async () => {
      fireEvent.click(addButtons[0]);
    });

    await waitFor(() => {
      expect(addTestRow).toHaveBeenCalledTimes(1);
    });
    const [, row] = addTestRow.mock.calls[0] as unknown as [
      string,
      Record<string, unknown>,
    ];
    expect(row.testRequired).toBe(MOCK_TITLE);
    // The mock row's own `methodType` must still flow through.
    expect(row.techniqueInstrument).toBe("Membrane Filtration");
    expect(row.reference).toBe("ISO 6579-1");
  });

  // -------------------------------------------------------------------
  // API mode — the real catalogue.
  // -------------------------------------------------------------------

  it("api mode renders the real catalogue rows", async () => {
    vi.stubEnv("VITE_USE_API", "true");
    renderPage();
    await openCatalog();

    await waitFor(() => {
      expect(screen.getByText(API_ROW.parameter)).toBeTruthy();
    });
    expect(screen.getByText(API_ROW.code)).toBeTruthy();
    // The `spec` tag is rendered as a badge.
    expect(screen.getByText(API_ROW.spec)).toBeTruthy();
  });

  it("api mode sends the search term to the server", async () => {
    vi.stubEnv("VITE_USE_API", "true");
    renderPage();
    await openCatalog();

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });

    const input = screen.getByPlaceholderText("Search by name, code, or spec...");
    fireEvent.change(input, { target: { value: "ascorbic" } });

    // The search is debounced — the request fires after the settle window.
    await waitFor(
      () => {
        const urls = fetchMock.mock.calls.map((c) => String(c[0]));
        expect(
          urls.some((u) => u.includes("search=ascorbic")),
        ).toBe(true);
      },
      { timeout: 3000 },
    );
  });

  it("api mode writes the real row's fields to the work order", async () => {
    vi.stubEnv("VITE_USE_API", "true");
    renderPage();
    await openCatalog();

    await waitFor(() => {
      expect(screen.getByText(API_ROW.parameter)).toBeTruthy();
    });

    const addButtons = screen.getAllByText("Add");
    await act(async () => {
      fireEvent.click(addButtons[0]);
    });

    await waitFor(() => {
      expect(addTestRow).toHaveBeenCalledTimes(1);
    });
    const [, row] = addTestRow.mock.calls[0] as unknown as [
      string,
      Record<string, unknown>,
    ];
    expect(row.testRequired).toBe(API_ROW.parameter);
    expect(row.reference).toBe(API_ROW.reference);
    // The backend keeps the method/standard in `reference` and has no
    // instrument or reagent column — so `reference` fills the technique
    // cell and the reagent cell gets the codebase's "Not needed" literal.
    expect(row.techniqueInstrument).toBe(API_ROW.reference);
    expect(row.chemicalReagent).toBe("Not needed");
  });

  it("api mode shows an error instead of the empty state", async () => {
    vi.stubEnv("VITE_USE_API", "true");
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      // The permissions endpoint must still succeed — otherwise the
      // permission-gated panel would never mount and the test would pass
      // for the wrong reason.
      if (url.includes("/auth/me/permissions")) {
        return new Response(
          JSON.stringify({
            data: {
              role: LAB_MANAGER.role,
              permissions:
                DEFAULT_ROLE_PERMISSIONS[LAB_MANAGER.role] ?? [],
            },
            meta: {},
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ error: { message: "boom" }, meta: {} }),
        { status: 500, headers: { "Content-Type": "application/json" } },
      );
    });

    renderPage();
    await openCatalog();

    await waitFor(() => {
      expect(screen.getByText(/Failed to load the test list \(500\)/)).toBeTruthy();
    });
    // The error branch must precede the empty branch.
    expect(screen.queryByText("No matches.")).toBeNull();
  });

  it("api mode shows a spinner while the catalogue loads", async () => {
    vi.stubEnv("VITE_USE_API", "true");
    let resolveFetch: ((v: Response) => void) | undefined;
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      // The permissions endpoint answers immediately — only the CATALOGUE
      // hangs, and only the catalogue is under test here.
      if (url.includes("/auth/me/permissions")) {
        return new Response(
          JSON.stringify({
            data: {
              role: LAB_MANAGER.role,
              permissions:
                DEFAULT_ROLE_PERMISSIONS[LAB_MANAGER.role] ?? [],
            },
            meta: {},
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
    });

    renderPage();
    await openCatalog();

    await waitFor(() => {
      expect(screen.getByText("Loading the test list…")).toBeTruthy();
    });

    await act(async () => {
      resolveFetch?.(
        new Response(JSON.stringify(envelope([API_ROW])), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    });

    await waitFor(() => {
      expect(screen.queryByText("Loading the test list…")).toBeNull();
    });
  });
});
