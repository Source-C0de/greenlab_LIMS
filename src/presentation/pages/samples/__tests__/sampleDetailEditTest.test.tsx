/**
 * @vitest-environment jsdom
 *
 * The sample detail page — editing a PARAMETER's result.
 *
 * ── What this pins ─────────────────────────────────────────────────────────
 *
 * The test list renders one row per PARAMETER (`TestTable` flattens every
 * test's parameters). Each row carried an Edit button, but the page's
 * handler was a STUB: it opened the read-only `TestDrawer` and fired an
 * info toast. Nothing was editable — the button existed, looked live, and
 * did nothing.
 *
 * These tests pin the four behaviours that make it real:
 *
 *   1. A user holding `tests.write` is offered the Edit action.
 *   2. Saving writes the edited PARAMETER through the test-list port — the
 *      whole parameter array, with the edited row replaced.
 *   3. A failed write reports honestly: an error, and NO success message.
 *   4. A test that has entered the approval chain is read-only — its Edit
 *      button is disabled, with the reason stated.
 *
 * A second group pins the HIERARCHY capability — `tests.specification.write`,
 * which widens the dialog from "the result" to "the result AND its
 * specification" (limit / unit / MU / reference) and routes the write through
 * the per-parameter port instead of the whole-array one.
 *
 * ── Why the permission is stubbed at the HOOK boundary ─────────────────────
 *
 * `usePermissions` reads the permission set through `useMyPermissions()` — a
 * TanStack query gated on `isApiEnabled()`. Without a stub it would reach
 * the real backend from a test. The permission SET is what decides whether
 * the Edit button appears, so it is stubbed directly.
 *
 * ── Why the ports are stubbed ──────────────────────────────────────────────
 *
 * The page reads through THREE sample ports and writes through the
 * test-list one. Each is replaced with a spy so the test can assert on the
 * exact write, and so nothing reaches a live backend.
 *
 * NOTE ON `localStorage`: these tests do NOT touch it — it is broken under
 * this Node/jsdom combination.
 *
 * NOTE ON toasts: `Toaster` renders into a PORTAL, outside the tree RTL's
 * `cleanup()` unmounts, so a toast raised by one test is still mounted when
 * the next one starts. Every `afterEach` therefore calls `toast.dismiss()` —
 * otherwise a test asserting "no success message" would see the PREVIOUS
 * test's.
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
import type { Test, TestReviewStatus, ParameterValue } from "@/domain/sample/model";
import { Err, Ok, notFound } from "@/domain/shared/result";

/**
 * The permission set is stubbed at the HOOK boundary.
 *
 * `usePermissions` decides whether the Edit button is offered, and it
 * resolves the set from the mock SEED (keyed on the ambient role) in mock
 * mode. The ambient role lives in `localStorage`, which is broken under
 * this Node/jsdom combination, so the seed route cannot be steered from a
 * test. Stubbing `usePermissions` itself is the honest seam: it is exactly
 * the value the gate reads.
 */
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

const LAB_MANAGER: AuthUser = {
  id: "U-7",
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

/** One test carrying two parameter rows. */
function makeTest(reviewStatus: TestReviewStatus = "draft"): Test {
  return {
    id: "T-1",
    sampleId: "FD-2026-0001",
    name: "Microbiological analysis",
    category: "Microbiology",
    method: "ISO 10523",
    assignedTo: null,
    assignedAnalysts: [],
    reviewStatus,
    parameters: [
      {
        id: "P-1",
        name: "E.coli",
        value: "",
        unit: "CFU/g",
        min: null,
        max: 0,
        mu: "±0.05",
        reference: "Standard Methods 9222B",
        status: "pending",
      },
      {
        id: "P-2",
        name: "Total count",
        value: "12",
        unit: "CFU/g",
        min: null,
        max: 100,
        status: "pass",
      },
    ],
    reviewHistory: [],
    approvals: { lab_supervisor: null, tech_manager: null, qa: null },
    createdAt: "2026-01-05T00:00:00.000Z",
    updatedAt: "2026-01-05T00:00:00.000Z",
  };
}

describe("the sample detail page — editing a parameter result", () => {
  let originalAuth: AuthSession;
  let originalSamples: SampleRepository;
  let originalReceiving: SampleReceivingRepository;
  let originalSampleTests: SampleTestRepository;

  const wideGet = vi.fn();
  const narrowGet = vi.fn();
  const testList = vi.fn();
  const testUpdate = vi.fn();
  const testUpdateParameter = vi.fn();

  /**
   * What `usePermissions()` resolves to, for an exact set of keys.
   *
   * The hook is stubbed at its own boundary (see the module header), so the
   * permission SET is steered directly rather than through the ambient role —
   * `localStorage` is unusable under this Node/jsdom combination.
   */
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
      update: testUpdate,
      updateParameter: testUpdateParameter,
    } as unknown as SampleTestRepository;

    wideGet.mockReset();
    narrowGet.mockReset();
    testList.mockReset();
    testUpdate.mockReset();
    testUpdateParameter.mockReset();

    wideGet.mockResolvedValue(Err(notFound("no such sample")));
    narrowGet.mockResolvedValue(Ok(RECEPTION));
    testList.mockResolvedValue(Ok([makeTest()]));
    testUpdate.mockImplementation(async (testId: string, patch: Partial<Test>) =>
      Ok({ ...makeTest(), ...patch, id: testId }),
    );
    testUpdateParameter.mockImplementation(
      async (testId: string, _parameterId: string, patch: Partial<ParameterValue>) =>
        Ok({ ...makeTest(), id: testId }),
    );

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

  /** Wait for the page to have rendered the test list. */
  async function renderAndWait() {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("FD-2026-0001")).toBeTruthy();
    });
    await waitFor(() => {
      expect(screen.getAllByText("E.coli").length).toBeGreaterThan(0);
    });
  }

  /** The Edit button on the FIRST parameter row (E.coli). */
  function firstEditButton(): HTMLElement {
    const buttons = screen.getAllByTitle("Edit");
    expect(buttons.length).toBeGreaterThan(0);
    return buttons[0];
  }

  it("offers the Edit action to a user holding tests.write", async () => {
    // `lab_manager` was granted `tests.write` in the frontend permission
    // seed — the button appears for them.
    await renderAndWait();

    expect(screen.getAllByTitle("Edit").length).toBeGreaterThan(0);
  });

  it("hides the Edit action from a user WITHOUT tests.write", async () => {
    grant(["tests.read"]);

    await renderAndWait();

    expect(screen.queryAllByTitle("Edit")).toHaveLength(0);
  });

  it("writes the edited PARAMETER through the test-list port", async () => {
    await renderAndWait();

    fireEvent.click(firstEditButton());

    const valueInput = await screen.findByLabelText("Measured value");
    fireEvent.change(valueInput, { target: { value: "0" } });

    fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));

    await waitFor(() => {
      expect(testUpdate).toHaveBeenCalledTimes(1);
    });

    const [testId, patch] = testUpdate.mock.calls[0] as [string, Partial<Test>];
    expect(testId).toBe("T-1");

    // The WHOLE parameter array travels, with the edited row replaced and
    // the untouched row left alone.
    const params = patch.parameters ?? [];
    expect(params).toHaveLength(2);
    expect(params[0]).toMatchObject({
      id: "P-1",
      name: "E.coli",
      value: "0",
    });
    expect(params[1]).toMatchObject({
      id: "P-2",
      name: "Total count",
      value: "12",
    });

    // The analyst path never touches the per-parameter port — that one is
    // guarded by `tests.specification.write` ALONE on the server.
    expect(testUpdateParameter).not.toHaveBeenCalled();
  });

  it("offers an ANALYST only the result and its status", async () => {
    // `tests.write` is the result capability; the specification belongs to
    // the hierarchy. The fields must not even be rendered as inputs — a
    // disabled input would suggest they are the analyst's to change.
    await renderAndWait();

    fireEvent.click(firstEditButton());

    expect(await screen.findByLabelText("Measured value")).toBeTruthy();
    for (const label of ["Min", "Max", "Target", "Unit", "MU", "Reference"]) {
      expect(screen.queryByLabelText(label)).toBeNull();
    }
  });

  it("reports a FAILED write honestly — an error, and no success message", async () => {
    testUpdate.mockResolvedValue(
      Err({
        code: "forbidden" as const,
        message: "Not allowed to write test results.",
      }),
    );

    await renderAndWait();

    fireEvent.click(firstEditButton());

    const valueInput = await screen.findByLabelText("Measured value");
    fireEvent.change(valueInput, { target: { value: "0" } });

    fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));

    await waitFor(() => {
      expect(screen.getByText("Not allowed to write test results.")).toBeTruthy();
    });

    // No success message on a failed write.
    expect(screen.queryByText("Result saved")).toBeNull();
  });

  it("disables the Edit action on a test that has entered the approval chain", async () => {
    testList.mockResolvedValue(Ok([makeTest("awaiting_qa")]));

    await renderAndWait();

    const buttons = screen.getAllByTitle(
      "This test has entered the approval chain and is now read-only.",
    );
    expect(buttons.length).toBeGreaterThan(0);
    // Every one of them is disabled, and the reason is stated.
    for (const button of buttons) {
      expect((button as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it("keeps the Edit action available when changes were REQUESTED", async () => {
    // `changes_requested` is the one post-approval status that stays
    // editable: the approver explicitly asked for the result to change.
    testList.mockResolvedValue(Ok([makeTest("changes_requested")]));

    await renderAndWait();

    const buttons = screen.getAllByTitle("Edit");
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect((button as HTMLButtonElement).disabled).toBe(false);
    }
  });
});

describe("the sample detail page — the hierarchy edits a parameter's SPECIFICATION", () => {
  let originalAuth: AuthSession;
  let originalSamples: SampleRepository;
  let originalReceiving: SampleReceivingRepository;
  let originalSampleTests: SampleTestRepository;

  const wideGet = vi.fn();
  const narrowGet = vi.fn();
  const testList = vi.fn();
  const testUpdate = vi.fn();
  const testUpdateParameter = vi.fn();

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
      update: testUpdate,
      updateParameter: testUpdateParameter,
    } as unknown as SampleTestRepository;

    wideGet.mockReset();
    narrowGet.mockReset();
    testList.mockReset();
    testUpdate.mockReset();
    testUpdateParameter.mockReset();

    wideGet.mockResolvedValue(Err(notFound("no such sample")));
    narrowGet.mockResolvedValue(Ok(RECEPTION));
    testList.mockResolvedValue(Ok([makeTest()]));
    testUpdate.mockImplementation(async (testId: string, patch: Partial<Test>) =>
      Ok({ ...makeTest(), ...patch, id: testId }),
    );
    testUpdateParameter.mockImplementation(
      async (testId: string, _parameterId: string, patch: Partial<ParameterValue>) =>
        Ok({ ...makeTest(), id: testId }),
    );

    // The hierarchy capability ALONE. Deliberately NOT `tests.write` as
    // well: the dialog derives the result capability from the spec one, and
    // pinning the bare key proves that derivation rather than assuming it.
    mockUsePermissions.mockReset();
    grant(["tests.read", "tests.specification.write"]);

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

  /** Render the page and open the Edit dialog on the FIRST row (E.coli). */
  async function openFirstRow() {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("FD-2026-0001")).toBeTruthy();
    });
    await waitFor(() => {
      expect(screen.getAllByText("E.coli").length).toBeGreaterThan(0);
    });

    const buttons = screen.getAllByTitle("Edit");
    expect(buttons.length).toBeGreaterThan(0);
    fireEvent.click(buttons[0]);

    await screen.findByLabelText("Measured value");
  }

  it("offers the Edit action to a holder of tests.specification.write", async () => {
    // `TestTable` gates the row's Edit button on `tests.write` OR
    // `tests.specification.write`. A holder of the spec key alone must still
    // be offered it — otherwise the permission would grant a dialog they
    // can never open.
    renderPage();
    await waitFor(() => {
      expect(screen.getAllByText("E.coli").length).toBeGreaterThan(0);
    });

    expect(screen.getAllByTitle("Edit").length).toBeGreaterThan(0);
  });

  it("renders the SPECIFICATION fields as editable inputs", async () => {
    await openFirstRow();

    // All five requested fields — Limit (min/max/target/type), Reference,
    // MU, UNIT and Result.
    expect(screen.getByLabelText("Min")).toBeTruthy();
    expect(screen.getByLabelText("Max")).toBeTruthy();
    expect(screen.getByLabelText("Target")).toBeTruthy();
    expect(screen.getByLabelText("Unit")).toBeTruthy();
    expect(screen.getByLabelText("MU")).toBeTruthy();
    expect(screen.getByLabelText("Reference")).toBeTruthy();
    expect(screen.getByLabelText("Measured value")).toBeTruthy();
  });

  it("writes ONLY the fields that changed, through the per-parameter port", async () => {
    await openFirstRow();

    // E.coli opens with value "", unit "CFU/g", max 0, MU "±0.05",
    // reference "Standard Methods 9222B", min null and no limit type.
    fireEvent.change(screen.getByLabelText("Measured value"), {
      target: { value: "0" },
    });
    fireEvent.change(screen.getByLabelText("Max"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Unit"), { target: { value: "MPN/g" } });

    fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));

    await waitFor(() => {
      expect(testUpdateParameter).toHaveBeenCalledTimes(1);
    });

    const [testId, parameterId, patch] = testUpdateParameter.mock.calls[0] as [
      string,
      string,
      Partial<ParameterValue>,
    ];
    expect(testId).toBe("T-1");
    expect(parameterId).toBe("P-1");

    // Exactly the three fields the operator touched. The server treats an
    // ABSENT field as "leave it alone" and a null as "clear it", so sending
    // the whole form would silently wipe min / MU / reference.
    expect(patch).toEqual({ value: "0", max: 5, unit: "MPN/g" });

    // The whole-array port is NOT used by the hierarchy path.
    expect(testUpdate).not.toHaveBeenCalled();
  });

  it("sends NOTHING for a field the operator left untouched", async () => {
    await openFirstRow();

    // Only the reference changes; min stays null and max stays 0.
    fireEvent.change(screen.getByLabelText("Reference"), {
      target: { value: "ISO 16649-2" },
    });

    fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));

    await waitFor(() => {
      expect(testUpdateParameter).toHaveBeenCalledTimes(1);
    });

    const patch = testUpdateParameter.mock.calls[0][2] as Partial<ParameterValue>;
    expect(patch).toEqual({ reference: "ISO 16649-2" });
    expect("min" in patch).toBe(false);
    expect("max" in patch).toBe(false);
  });

  it("reports a FAILED specification write honestly", async () => {
    testUpdateParameter.mockResolvedValue(
      Err({
        code: "forbidden" as const,
        message: "Not allowed to edit this parameter's specification.",
      }),
    );

    await openFirstRow();

    fireEvent.change(screen.getByLabelText("Unit"), { target: { value: "MPN/g" } });
    fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));

    await waitFor(() => {
      expect(
        screen.getByText("Not allowed to edit this parameter's specification."),
      ).toBeTruthy();
    });
  });
});
