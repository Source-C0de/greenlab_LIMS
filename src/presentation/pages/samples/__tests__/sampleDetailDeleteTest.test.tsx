/**
 * @vitest-environment jsdom
 *
 * The sample detail page — DELETE a test from the test list.
 *
 * ── What this pins ─────────────────────────────────────────────────────────
 *
 * The trash button used to go through the MOCK-ONLY wide sample port:
 * `if (!sample) → toast.error("This test cannot be deleted from this
 * sample")`. A REAL backend sample has no wide mock row, so the click
 * ALWAYS landed in that error branch — the button was dead for every
 * server-backed sample.
 *
 * Now the page writes through the TEST-LIST port (`container.sampleTests
 * .remove(testId)`), re-reads the list, and only then fires the success
 * toast. This file pins that:
 *
 *   1. A user holding `tests.write` clicking Delete calls `remove(test.id)`
 *      — even for a REAL backend sample (the case that used to error).
 *   2. A failed remove reports the error toast and NO success toast.
 *   3. A user WITHOUT `tests.write` is not offered the Delete action.
 *
 * ── Harness notes (same as sampleDetailEditTest) ───────────────────────────
 *
 * - `usePermissions` is stubbed at the hook boundary (it resolves through a
 *   TanStack query gated on `isApiEnabled()`).
 * - `toast.dismiss()` in `afterEach` — the sonner portal survives RTL
 *   `cleanup()`, so a previous test's toast would otherwise count as this
 *   test's.
 * - Nothing here touches `localStorage`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { toast } from "sonner";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";

import SampleDetail from "@/presentation/pages/samples/[id]";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { NotificationProvider } from "@/presentation/providers/NotificationContext";
import { TooltipProvider } from "@/shared/ui/tooltip";
import { Toaster } from "@/shared/ui/sonner";
import { container } from "@/infrastructure/di/container";
import type {
  ReceivingSample,
  SampleReceivingRepository,
  SampleRepository,
  SampleTestRepository,
} from "@/domain/sample/ports";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import type { Test } from "@/domain/sample/model";
import { Err, Ok, notFound } from "@/domain/shared/result";

const { mockUsePermissions } = vi.hoisted(() => ({
  mockUsePermissions: vi.fn(),
}));

vi.mock("@/presentation/hooks/usePermissions", async () => {
  const actual = await vi.importActual<
    typeof import("@/presentation/hooks/usePermissions")
  >("@/presentation/hooks/usePermissions");
  return {
    ...actual,
    usePermissions: mockUsePermissions,
  };
});

const ANALYST: AuthUser = {
  id: "U-8",
  username: "analyst",
  email: "analyst@greenlab.com",
  fullName: "Analyst",
  fullNameAr: null,
  role: "analyst",
  isActive: true,
  clientId: null,
  lastLoginAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function session(): AuthSession {
  const s: Session = {
    user: ANALYST,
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

function makeTest(): Test {
  return {
    id: "T-1",
    sampleId: "FD-2026-0001",
    name: "Microbiological analysis",
    category: "From Quotation",
    method: "ISO 10523",
    assignedTo: null,
    assignedAnalysts: [],
    reviewStatus: "draft",
    parameters: [
      {
        id: "P-1",
        name: "E.coli",
        value: "",
        unit: "CFU/g",
        min: null,
        max: 0,
        status: "pending",
      },
    ],
    reviewHistory: [],
    approvals: { lab_supervisor: null, tech_manager: null, qa: null },
    createdAt: "2026-01-05T00:00:00.000Z",
    updatedAt: "2026-01-05T00:00:00.000Z",
  };
}

describe("the sample detail page — deleting a test", () => {
  let originalAuth: AuthSession;
  let originalSamples: SampleRepository;
  let originalReceiving: SampleReceivingRepository;
  let originalSampleTests: SampleTestRepository;

  const wideGet = vi.fn();
  const narrowGet = vi.fn();
  const testList = vi.fn();
  const testRemove = vi.fn();

  function grant(keys: string[]) {
    const held = new Set(keys);
    mockUsePermissions.mockReturnValue({
      permissions: held,
      has: (key: string) => held.has(key),
      hasAny: (...asked: string[]) => asked.some((k) => held.has(k)),
      isResolved: true,
      isSuperadmin: false,
    });
  }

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
    (container as { sampleTests: SampleTestRepository }).sampleTests = {
      list: testList,
      remove: testRemove,
    } as unknown as SampleTestRepository;

    wideGet.mockReset();
    narrowGet.mockReset();
    testList.mockReset();
    testRemove.mockReset();

    // A REAL backend sample: the wide mock port does not know it. This is
    // exactly the case that used to hit "cannot be deleted".
    wideGet.mockResolvedValue(Err(notFound("no such sample")));
    narrowGet.mockResolvedValue(Ok(RECEPTION));
    testList.mockResolvedValue(Ok([makeTest()]));
    testRemove.mockResolvedValue(Ok(undefined));

    mockUsePermissions.mockReset();
    grant(["tests.read", "tests.write"]);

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
    if (!window.matchMedia) {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: (query: string) => ({
          matches: false,
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }),
      });
    }
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { samples: SampleRepository }).samples = originalSamples;
    (container as { sampleReceiving: SampleReceivingRepository }).sampleReceiving =
      originalReceiving;
    (container as { sampleTests: SampleTestRepository }).sampleTests =
      originalSampleTests;
    toast.dismiss();
    cleanup();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  function renderPage() {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const loc = memoryLocation({ path: "/samples/FD-2026-0001" });
    return render(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider defaultTheme="light" attribute="class">
          <AppProvider>
            <NotificationProvider>
              <TooltipProvider>
                <AuthProvider>
                  <Router hook={loc.hook}>
                    <Route path="/samples/*">
                      <SampleDetail />
                    </Route>
                  </Router>
                </AuthProvider>
              </TooltipProvider>
            </NotificationProvider>
          </AppProvider>
          <Toaster />
        </ThemeProvider>
      </QueryClientProvider>,
    );
  }

  async function renderAndWait() {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("FD-2026-0001")).toBeTruthy();
    });
    await waitFor(() => {
      expect(screen.getAllByText("E.coli").length).toBeGreaterThan(0);
    });
  }

  function firstDeleteButton(): HTMLElement {
    const buttons = screen.getAllByTitle("Delete");
    expect(buttons.length).toBeGreaterThan(0);
    return buttons[0];
  }

  it("deletes a test through the test-list port — for a REAL backend sample", async () => {
    await renderAndWait();

    fireEvent.click(firstDeleteButton());

    await waitFor(() => {
      expect(testRemove).toHaveBeenCalledWith("T-1");
    });

    // The old mock-only path — the toast that meant the button was dead.
    expect(
      screen.queryByText("This test cannot be deleted from this sample"),
    ).toBeNull();

    await waitFor(() => {
      expect(screen.getByText("Test deleted")).toBeTruthy();
    });
  });

  it("reports a FAILED delete honestly — an error, and no success message", async () => {
    testRemove.mockResolvedValue(
      Err({ code: "forbidden" as const, message: "Not allowed." }),
    );

    await renderAndWait();

    fireEvent.click(firstDeleteButton());

    await waitFor(() => {
      expect(
        screen.getByText("These changes could not be saved on this sample"),
      ).toBeTruthy();
    });

    expect(screen.queryByText("Test deleted")).toBeNull();
  });

  it("hides the Delete action from a user WITHOUT tests.write", async () => {
    grant(["tests.read", "tests.specification.write"]);

    await renderAndWait();

    // The spec capability edits the specification — it does not delete.
    expect(screen.queryAllByTitle("Delete")).toHaveLength(0);
  });
});
