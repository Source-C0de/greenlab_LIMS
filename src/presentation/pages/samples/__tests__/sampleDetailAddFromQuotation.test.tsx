/**
 * @vitest-environment jsdom
 *
 * The sample detail page — "Add from Quotation" actually adds.
 *
 * ── The bug this pins ─────────────────────────────────────────────────────
 *
 * The page loaded two sample ports and merged them:
 *   - `container.samples` (WIDE, mock-only) — carries `tests[]`.
 *   - `container.sampleReceiving` (NARROW, HTTP-backed) — the real fields.
 *
 * The samples LIST page reads `sampleReceiving`, so in API mode the user
 * lands on a REAL sample (`FD-2026-0001`) — and the mock port has no row for
 * it. The add handler was:
 *
 *     const handleAddTest = (newTests: Test[]) => {
 *       if (!sample) return;   // ← the tests are DISCARDED, silently
 *
 * With `sample === null` the handler returned before writing anything, so
 * the Test List stayed empty and the user saw NO error at all. On top of
 * that the DIALOG fired its own success toast before the write was even
 * attempted, so the screen said "Added 1 test from QUO-…" while nothing had
 * been added.
 *
 * The fix routes the test list through its own port
 * (`container.sampleTests`), which serves the real sample's rows.
 *
 * NOTE ON `localStorage`: these tests do NOT touch it — it is broken under
 * this Node/jsdom combination.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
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
import type { Quotation, QuotationStatus } from "@/domain/quotation/model";
import type { Test } from "@/domain/sample/model";
import { Err, Ok, notFound } from "@/domain/shared/result";
import type { TestListItem } from "@/infrastructure/api/clients/testListApi";

/**
 * The catalogue and the permission read are stubbed at the HOOK boundary.
 *
 * The dialog reads the catalogue through `useTestListCatalogue()` — a
 * TanStack query gated on `isApiEnabled()` — and the permission set through
 * `useMyPermissions()`. Both would otherwise reach the real backend from a
 * test. `admin` is granted `tests.write`, so the dialog's gate opens.
 */
const { mockUseTestListCatalogue, mockUseMyPermissions } = vi.hoisted(() => ({
  mockUseTestListCatalogue: vi.fn(),
  mockUseMyPermissions: vi.fn(),
}));

vi.mock("@/infrastructure/api/tanstack-queries", async () => {
  const actual = await vi.importActual<
    typeof import("@/infrastructure/api/tanstack-queries")
  >("@/infrastructure/api/tanstack-queries");
  return {
    ...actual,
    useTestListCatalogue: mockUseTestListCatalogue,
    useMyPermissions: mockUseMyPermissions,
  };
});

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

/** The catalogue, in the API's flat shape. */
const CATALOGUE: TestListItem[] = [
  {
    id: "GL-TL-001",
    code: "TC-MB-002",
    spec: "SPEC-DW-001",
    parameter: "E.coli",
    mu: null,
    reference: "Standard Methods 9222B",
    limit_value: "0",
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

function namedLine(name: string) {
  return {
    id: `LI-${name}`,
    source: "catalog" as const,
    specificationId: null,
    name,
    quantity: 1,
    unitPrice: 0,
    lineTotal: 0,
  };
}

function quotation(
  id: string,
  status: QuotationStatus,
  clientId: string,
  lineNames: string[],
): Quotation {
  return {
    id,
    clientId,
    clientSnapshot: { nameEn: "Al-Marai" },
    lineItems: lineNames.map((n) => namedLine(n)),
    subtotal: 0,
    discountType: "percent",
    discountValue: 0,
    discountAmount: 0,
    vatRate: 0.15,
    vatAmount: 0,
    total: 0,
    status,
    issueDate: "2026-11-26",
    validUntil: "2026-12-26",
    createdAt: "2026-11-26",
    updatedAt: "2026-11-26",
    createdBy: "probe",
  };
}

describe("the sample detail page — Add from Quotation", () => {
  let originalAuth: AuthSession;
  let originalSamples: SampleRepository;
  let originalReceiving: SampleReceivingRepository;
  let originalSampleTests: SampleTestRepository;
  let originalQuotations: typeof container.quotations;

  const wideGet = vi.fn();
  const narrowGet = vi.fn();
  const testList = vi.fn();
  const testCreate = vi.fn();

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalSamples = container.samples;
    originalReceiving = container.sampleReceiving;
    originalSampleTests = container.sampleTests;
    originalQuotations = container.quotations;

    (container as { auth: AuthSession }).auth = session();
    // THE CRUX: the mock-only wide port has NO row for a real sample.
    (container as { samples: SampleRepository }).samples = {
      get: wideGet,
    } as unknown as SampleRepository;
    (container as { sampleReceiving: SampleReceivingRepository }).sampleReceiving =
      {
        get: narrowGet,
      } as unknown as SampleReceivingRepository;
    (container as { sampleTests: SampleTestRepository }).sampleTests = {
      list: testList,
      create: testCreate,
    } as unknown as SampleTestRepository;

    wideGet.mockReset();
    narrowGet.mockReset();
    testList.mockReset();
    testCreate.mockReset();

    wideGet.mockResolvedValue(Err(notFound("no such sample")));
    narrowGet.mockResolvedValue(Ok(RECEPTION));
    testList.mockResolvedValue(Ok([]));
    testCreate.mockImplementation(async (_sampleId: string, test: Test) =>
      Ok(test),
    );

    (container as { quotations: typeof container.quotations }).quotations = {
      ...originalQuotations,
      list: async () =>
        Ok({
          items: [quotation("QUO-2026-0001", "issued", "C001", ["E.coli"])],
          total: 1,
          limit: 200,
          offset: 0,
        }),
    };

    mockUseTestListCatalogue.mockReset();
    mockUseTestListCatalogue.mockReturnValue({
      data: CATALOGUE,
      isLoading: false,
      error: null,
    });
    mockUseMyPermissions.mockReset();
    mockUseMyPermissions.mockReturnValue({
      data: { role: "admin", permissions: ["tests.read", "tests.write"] },
      isLoading: false,
      isError: false,
      error: null,
    });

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
    (container as { quotations: typeof container.quotations }).quotations =
      originalQuotations;
    cleanup();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  function renderPage(path: string) {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const loc = memoryLocation({ path });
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

  /** Drive the page to a confirmed add of the quotation's test list. */
  async function addFromQuotation() {
    renderPage("/samples/FD-2026-0001");
    await waitFor(() => {
      expect(screen.getByText("FD-2026-0001")).toBeTruthy();
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Add from Quotation/i }),
    );

    fireEvent.click(await screen.findByText("QUO-2026-0001"));

    await waitFor(() => {
      expect(screen.getByText("Tests to add (1)")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Confirm Add/i }));
  }

  it("writes the quotation's test onto a REAL sample — the regression", async () => {
    await addFromQuotation();

    // The write went to the TEST-LIST port, addressed by the sample's
    // ORGANISED NUMBER (what the SPA displays), not a UUID.
    await waitFor(() => {
      expect(testCreate).toHaveBeenCalledTimes(1);
    });
    const [sampleId, test] = testCreate.mock.calls[0] as [string, Test];
    expect(sampleId).toBe("FD-2026-0001");
    // The resolved limits travelled with the row.
    expect(test.parameters).not.toHaveLength(0);
    expect(test.parameters[0]).toMatchObject({
      name: "E.coli",
      max: 0,
      min: null,
    });
  });

  it("shows the added test in the Test List, with the count updated", async () => {
    // The list is read back from the port after the write, so the row the
    // SERVER holds is what the page shows.
    const stored: Test[] = [];
    testList.mockImplementation(async () => Ok([...stored]));
    testCreate.mockImplementation(async (_sampleId: string, test: Test) => {
      stored.push(test);
      return Ok(test);
    });

    renderPage("/samples/FD-2026-0001");
    await waitFor(() => {
      expect(screen.getByText("FD-2026-0001")).toBeTruthy();
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Add from Quotation/i }),
    );
    fireEvent.click(await screen.findByText("QUO-2026-0001"));
    await waitFor(() => {
      expect(screen.getByText("Tests to add (1)")).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /Confirm Add/i }));

    // The row is on the page, and the count badge agrees with it.
    // ("E.coli" appears twice — as the test's name and as its parameter's
    // name — so the assertion is on the count, not on a single match.)
    await waitFor(() => {
      expect(screen.getAllByText("E.coli").length).toBeGreaterThan(0);
    });
    expect(screen.getByText("(1)")).toBeTruthy();
  });

  it("RE-READS the list after the write — the read-back that survives a reload", async () => {
    await addFromQuotation();

    await waitFor(() => {
      expect(testCreate).toHaveBeenCalledTimes(1);
    });

    // The page re-reads the list rather than trusting its local copy: that
    // is what makes the rows come back after F5.
    await waitFor(() => {
      expect(testList.mock.calls.length).toBeGreaterThan(1);
    });
  });

  it("reports a FAILED write honestly — an error, and no success message", async () => {
    testCreate.mockResolvedValue(Err(notFound("no such sample")));

    await addFromQuotation();

    await waitFor(() => {
      expect(
        screen.getByText(
          "These changes could not be saved on this sample",
        ),
      ).toBeTruthy();
    });

    // The dialog's premature success message is GONE — the page owns the
    // message now, and it did not lie.
    expect(screen.queryByText(/Added 1 test from QUO-/)).toBeNull();
  });

  it("shows ONE success message, from the page — not from the dialog", async () => {
    await addFromQuotation();

    await waitFor(() => {
      expect(
        screen.getByText(/Added 1 test from QUO-2026-0001/),
      ).toBeTruthy();
    });

    // The DIALOG's own copy of the message must not appear a second time.
    const matches = screen.getAllByText(/Added 1 test from QUO-2026-0001/);
    expect(matches).toHaveLength(1);
  });
});
