/**
 * @vitest-environment jsdom
 *
 * The sample detail page — the "test page" the samples list drills into.
 *
 * THE PROBLEM THIS PINS: the detail page used to read ONLY the wide
 * `SampleRepository` port, which is mock-only. The backend's `samples` table
 * carries no test list, so a real sample number (`FD-2026-0001`) resolved to
 * "Sample not found" — the list's View button had to point at the reception
 * desk as a stopgap.
 *
 * The page now loads BOTH ports and merges them:
 *   - `container.sampleReceiving` (narrow, HTTP-backed) — the real fields.
 *   - `container.samples` (wide, mock-only) — `tests[]`, the analyst.
 *
 * These tests stub the two ports independently so both the "real sample" and
 * the "mock sample" paths are covered, and so the not-found state is proven
 * to wait for BOTH ports to answer.
 *
 * NOTE ON `localStorage`: these tests do NOT touch it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import SampleDetail from "@/presentation/pages/samples/[id]";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { NotificationProvider } from "@/presentation/providers/NotificationContext";
import { TooltipProvider } from "@/shared/ui/tooltip";
import { container } from "@/infrastructure/di/container";
import type {
  ReceivingSample,
  SampleReceivingRepository,
  SampleRepository,
  SampleTestRepository,
} from "@/domain/sample/ports";
import type { Sample } from "@/domain/sample/model";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import { Err, Ok, notFound } from "@/domain/shared/result";

const ADMIN: AuthUser = {
  id: "U-1",
  username: "admin",
  email: "admin@greenlab.com",
  fullName: "Admin",
  fullNameAr: null,
  role: "admin",
  isActive: true,
  clientId: null,
  lastLoginAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function session(): AuthSession {
  const s: Session = {
    user: ADMIN,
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

/** A real backend sample, as the receiving port serves it. */
const RECEPTION: ReceivingSample = {
  id: "FD-2026-0001",
  clientId: "C001",
  clientName: "Al-Marai Company",
  sampleTypeId: "type-food",
  sampleTypeName: "Food",
  referenceNo: "REF-2026-77",
  productName: "Orange juice",
  productQty: "12",
  storageCondition: "Chilled",
  batchNo: "B-2026-01",
  mfgDate: "2026-01-01",
  expiryDate: "2026-06-01",
  priority: "High",
  description: "Two crates, chilled on arrival.",
  receivedDate: "2026-01-05",
  status: "approved",
};

/** A mock lab-workflow sample — the wide shape, with tests. */
const WIDE: Sample = {
  id: "FD-2024-0001",
  clientId: "C001",
  clientName: "Al-Marai Company",
  sampleType: "Food",
  description: "Full Cream Milk Batch #FM-2024-089",
  status: "Approved",
  assignedAnalyst: "Shahjahan",
  receivedDate: "2024-01-15",
  completedDate: "2024-01-18",
  priority: "Normal",
  tests: [
    {
      id: "T-001",
      sampleId: "FD-2024-0001",
      name: "Chemical Analysis",
      category: "Chemical",
      method: "AOAC 989.05",
      assignedTo: "A001",
      assignedAnalysts: [
        {
          id: "A001",
          name: "Shahjahan",
          nameAr: "شاهجهان",
          email: "shahjahan@greenlablims.sa",
        },
        {
          id: "A003",
          name: "Khaled",
          nameAr: "خالد",
          email: "khaled@greenlablims.sa",
        },
      ],
      reviewStatus: "qa_approved",
      parameters: [],
      reviewHistory: [],
      approvals: {
        lab_supervisor: null,
        tech_manager: null,
        qa: null,
      },
      createdAt: "2024-01-16T09:00:00Z",
      updatedAt: "2024-01-18T10:00:00Z",
    },
  ],
};

function renderPage(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  // `memoryLocation` sets the location hermetically. `<Router initialPath=…>`
  // is NOT a wouter v3 prop — it is silently ignored and the location stays
  // at jsdom's "/". `ssrPath` only applies during server rendering.
  const loc = memoryLocation({ path });
  return render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <NotificationProvider>
          <TooltipProvider>
            <AuthProvider>
              {/* The route is a SPLAT, because sample ids can contain slashes
                  and a `-R1` / `-S1` lineage suffix. The page reads the id
                  from `useParams()["*"]`, so the route must be declared. */}
              <Router hook={loc.hook}>
                <Route path="/samples/*">
                  <SampleDetail />
                </Route>
              </Router>
            </AuthProvider>
          </TooltipProvider>
        </NotificationProvider>
      </AppProvider>
    </QueryClientProvider>,
  );
}

describe("the sample detail page", () => {
  let originalAuth: AuthSession;
  let originalSamples: SampleRepository;
  let originalReceiving: SampleReceivingRepository;
  let originalSampleTests: SampleTestRepository;

  const wideGet = vi.fn();
  const narrowGet = vi.fn();
  const testList = vi.fn();

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalSamples = container.samples;
    originalReceiving = container.sampleReceiving;
    originalSampleTests = container.sampleTests;

    (container as { auth: AuthSession }).auth = session();
    (container as { samples: SampleRepository }).samples = {
      get: wideGet,
    } as unknown as SampleRepository;
    (container as { sampleReceiving: SampleReceivingRepository }).sampleReceiving =
      {
        get: narrowGet,
      } as unknown as SampleReceivingRepository;
    // The test list has its OWN port. It is stubbed to an empty list, so
    // these tests keep asserting what they asserted before the port existed:
    // a real sample has no server-side test rows, and a mock sample's rows
    // come from the wide port.
    (container as { sampleTests: SampleTestRepository }).sampleTests = {
      list: testList,
    } as unknown as SampleTestRepository;

    wideGet.mockReset();
    narrowGet.mockReset();
    testList.mockReset();
    testList.mockResolvedValue(Ok([]));

    // Radix's `Tabs`/`Select` need `ResizeObserver`, which jsdom lacks.
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof globalThis.ResizeObserver;
    }
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = function scrollIntoView() {};
    }
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { samples: SampleRepository }).samples = originalSamples;
    (container as { sampleReceiving: SampleReceivingRepository }).sampleReceiving =
      originalReceiving;
    (container as { sampleTests: SampleTestRepository }).sampleTests =
      originalSampleTests;
    cleanup();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("renders a real reception-backed sample with its fields", async () => {
    // The mock port has NO row for a real sample; the receiving port has it.
    wideGet.mockResolvedValue(Err(notFound("no such sample")));
    narrowGet.mockResolvedValue(Ok(RECEPTION));

    renderPage("/samples/FD-2026-0001");

    await waitFor(() => {
      expect(screen.getByText("FD-2026-0001")).toBeTruthy();
    });

    // The header carries the real code, status, priority, client and date.
    expect(screen.getByText("Approved")).toBeTruthy();
    expect(screen.getByText(/High/)).toBeTruthy();
    expect(screen.getByText("Al-Marai Company")).toBeTruthy();
    expect(screen.getByText("Food")).toBeTruthy();
  });

  it("shows the real reception fields in the Sample Information tab", async () => {
    wideGet.mockResolvedValue(Err(notFound("no such sample")));
    narrowGet.mockResolvedValue(Ok(RECEPTION));

    renderPage("/samples/FD-2026-0001");
    await waitFor(() => {
      expect(screen.getByText("FD-2026-0001")).toBeTruthy();
    });

    // The tab is not the default one — open it. Radix's Tabs activate on
    // pointer-down, so a bare `click` does not switch the panel.
    const infoTab = screen.getByRole("tab", { name: /Sample Information/i });
    fireEvent.pointerDown(infoTab, { button: 0, ctrlKey: false });
    fireEvent.mouseDown(infoTab, { button: 0, ctrlKey: false });
    fireEvent.click(infoTab);

    await waitFor(() => {
      expect(screen.getByText("B-2026-01")).toBeTruthy();
    });

    expect(screen.getByText("Orange juice")).toBeTruthy();
    expect(screen.getByText("REF-2026-77")).toBeTruthy();
    expect(screen.getByText("Chilled")).toBeTruthy();
    expect(screen.getByText("12")).toBeTruthy();
    expect(screen.getByText("2026-01-01")).toBeTruthy();
    expect(screen.getByText("2026-06-01")).toBeTruthy();

    // The OLD hardcoded placeholders must be gone — they showed the same
    // fake values for every sample.
    expect(screen.queryByText("B-2024-X-99")).toBeNull();
    expect(screen.queryByText("Production Line 4")).toBeNull();
    expect(screen.queryByText("Refrigerated (2-8°C)")).toBeNull();
    expect(screen.queryByText("Mohammed Al-Ali")).toBeNull();
  });

  it("renders the Tests tab with no rows for a real sample", async () => {
    // The backend's `samples` table carries no test surface, so the Tests
    // tab is present but empty. It must NOT be mistaken for a load failure.
    wideGet.mockResolvedValue(Err(notFound("no such sample")));
    narrowGet.mockResolvedValue(Ok(RECEPTION));

    renderPage("/samples/FD-2026-0001");
    await waitFor(() => {
      expect(screen.getByText("FD-2026-0001")).toBeTruthy();
    });

    expect(screen.getByRole("tab", { name: /Tests/i })).toBeTruthy();
    expect(screen.getByText("Test List")).toBeTruthy();
    expect(screen.getByText("(0)")).toBeTruthy();
  });

  it("renders a mock-only sample with its tests", async () => {
    // The mock port knows it; the receiving port does not.
    wideGet.mockResolvedValue(Ok(WIDE));
    narrowGet.mockResolvedValue(Err(notFound("no such sample")));

    renderPage("/samples/FD-2024-0001");

    await waitFor(() => {
      expect(screen.getByText("FD-2024-0001")).toBeTruthy();
    });

    expect(screen.getByText("Chemical Analysis")).toBeTruthy();
    // The mock sample's own batch number, not the reception row's.
    expect(screen.queryByText("B-2026-01")).toBeNull();
  });

  it("lets the reception fields win when both ports know the sample", async () => {
    const merged: Sample = {
      ...WIDE,
      id: RECEPTION.id,
      status: "in_progress",
      priority: "Urgent",
      receivedDate: "2026-01-05",
      batchNumber: "B-2026-01",
    };
    wideGet.mockResolvedValue(Ok(merged));
    narrowGet.mockResolvedValue(Ok(RECEPTION));

    renderPage("/samples/FD-2026-0001");

    await waitFor(() => {
      expect(screen.getByText("FD-2026-0001")).toBeTruthy();
    });

    // The reception status ("approved") beats the mock's ("in_progress").
    expect(screen.getByText("Approved")).toBeTruthy();
    expect(screen.queryByText("In Progress")).toBeNull();
    // The reception priority ("High") beats the mock's ("Urgent").
    expect(screen.getByText(/High/)).toBeTruthy();
    expect(screen.queryByText(/Urgent/)).toBeNull();
    // The tests still come from the mock port.
    expect(screen.getByText("Chemical Analysis")).toBeTruthy();
  });

  it("shows 'Sample not found' when neither port knows the id", async () => {
    wideGet.mockResolvedValue(Err(notFound("no such sample")));
    narrowGet.mockResolvedValue(Err(notFound("no such sample")));

    renderPage("/samples/NOPE-0001");

    await waitFor(() => {
      expect(screen.getByText("Sample not found")).toBeTruthy();
    });
    expect(screen.getByText("NOPE-0001")).toBeTruthy();
  });

  it("shows the analyst's NAME on the test row, not the raw id", async () => {
    // `Test.assignedTo` is a user-ID. Rendering it raw showed "A001" — an
    // opaque id where a person's name belongs.
    wideGet.mockResolvedValue(Ok(WIDE));
    narrowGet.mockResolvedValue(Err(notFound("no such sample")));

    renderPage("/samples/FD-2024-0001");

    await waitFor(() => {
      expect(screen.getByText("FD-2024-0001")).toBeTruthy();
    });

    // The Tests tab is not the default one.
    const testsTab = screen.getByRole("tab", { name: /Tests/i });
    fireEvent.pointerDown(testsTab, { button: 0, ctrlKey: false });
    fireEvent.mouseDown(testsTab, { button: 0, ctrlKey: false });
    fireEvent.click(testsTab);

    await waitFor(() => {
      expect(screen.getByText("Chemical Analysis")).toBeTruthy();
    });

    // The primary analyst's NAME — not "A001".
    expect(screen.getByText("Shahjahan")).toBeTruthy();
    expect(screen.queryByText("A001")).toBeNull();
  });

  it("does not decide the sample is missing while a port is still answering", async () => {    // A slow mock port must not produce a premature "not found" — the
    // receiving port already knows the sample, and the page renders it.
    let releaseWide: (value: unknown) => void = () => {};
    wideGet.mockReturnValue(
      new Promise((resolve) => {
        releaseWide = resolve;
      }),
    );
    narrowGet.mockResolvedValue(Ok(RECEPTION));

    renderPage("/samples/FD-2026-0001");

    await waitFor(() => {
      expect(screen.getByText("FD-2026-0001")).toBeTruthy();
    });
    expect(screen.queryByText("Sample not found")).toBeNull();

    releaseWide(Err(notFound("no such sample")));
    await waitFor(() => {
      expect(screen.queryByText("Sample not found")).toBeNull();
    });
  });
});
