/**
 * @vitest-environment jsdom
 *
 * The "Add Test to Sample" dialog — multi-analyst assignment, and the
 * catalogue it picks from.
 *
 * WHAT THIS PINS
 * --------------
 *
 * 1. **MORE THAN ONE analyst can be assigned.** The dialog used to hold a
 *    single `analyst` object and bail with "Please assign an analyst" when
 *    it was null. A test needing a microbiologist AND a chemist could not be
 *    created at all.
 *
 * 2. **`assignedTo` is the PRIMARY analyst's ID, not a display name.**
 *    `Test.assignedTo` is documented as a user-ID and is compared against a
 *    user id by `useMySubmittedTests` (`test.assignedTo !== userId`) and by
 *    `useApprovalQueue`. The dialog used to write `analyst.name` there, so a
 *    test created through it never appeared in the analyst's "my
 *    submissions" view.
 *
 * 3. **The FIRST pick is the primary.** The order is the pick order.
 *
 * 4. **The full list is carried in `assignedAnalysts`** — the snapshot the
 *    UI renders from, since the backend's `tests.analyst_user_id` is a
 *    single nullable FK and can hold only the primary.
 *
 * 5. **IN API MODE THE PICKER LISTS THE REAL CATALOGUE, NOT MOCK DATA.**
 *    The dialog used to read `testMasterData` — a hardcoded 13-entry fixture
 *    — unconditionally, so on a tenant with a real `/test-list` the picker
 *    offered tests that do not exist there and never the ones that do. That
 *    was the reported defect; `read the API catalogue` is the regression
 *    guard.
 *
 * 6. **THERE IS NO SPECIFICATION STEP.** It used to gate the confirm button
 *    and `toCreateWire` discarded the choice anyway (`specification: null`),
 *    while the backend seeded no specifications at all — so in API mode the
 *    step could not be satisfied and no test could be added.
 *
 * NOTE ON `localStorage`: these tests do NOT touch it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { AddTestToSampleDialog } from "@/presentation/components/features/samples/AddTestToSampleDialog";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { NotificationProvider } from "@/presentation/providers/NotificationContext";
import { TooltipProvider } from "@/shared/ui/tooltip";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import type { Test } from "@/domain/sample/model";
import type { TestListItem } from "@/infrastructure/api/clients/testListApi";

// The analyst directory is stubbed at the hook boundary: these tests are
// about the dialog's MULTI-SELECT behaviour, and the hook's own data
// sourcing is covered by `useAnalysts.test.tsx`.
const { mockUseAnalysts, mockUseTestListCatalogue, mockIsApiEnabled } =
  vi.hoisted(() => ({
    mockUseAnalysts: vi.fn(),
    mockUseTestListCatalogue: vi.fn(),
    mockIsApiEnabled: vi.fn(),
  }));

vi.mock("@/presentation/hooks/useAnalysts", async () => {
  const actual = await vi.importActual<
    typeof import("@/presentation/hooks/useAnalysts")
  >("@/presentation/hooks/useAnalysts");
  return { ...actual, useAnalysts: mockUseAnalysts };
});

// The catalogue query would hit the real backend from a test, and
// `isApiEnabled()` reads `.env.local` (`VITE_USE_API=true`) at call time.
// Both are stubbed so a test can choose the mode it is exercising.
vi.mock("@/infrastructure/api/tanstack-queries", async () => {
  const actual = await vi.importActual<
    typeof import("@/infrastructure/api/tanstack-queries")
  >("@/infrastructure/api/tanstack-queries");
  return { ...actual, useTestListCatalogue: mockUseTestListCatalogue };
});

vi.mock("@/infrastructure/api/api", async () => {
  const actual = await vi.importActual<
    typeof import("@/infrastructure/api/api")
  >("@/infrastructure/api/api");
  return { ...actual, isApiEnabled: mockIsApiEnabled };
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

/** The staff the picker offers. */
const STAFF = [
  {
    id: "A001",
    name: "Shahjahan",
    nameAr: "شاهجهان",
    email: "shahjahan@greenlablims.sa",
    role: "analyst",
    positionTitle: "Food & Microbiology",
  },
  {
    id: "A002",
    name: "Tariq masum",
    nameAr: "طارق معصوم",
    email: "tariq.masum@greenlablims.sa",
    role: "analyst",
    positionTitle: "Water & Environmental",
  },
  {
    id: "A003",
    name: "Khaled",
    nameAr: "خالد",
    email: "khaled@greenlablims.sa",
    role: "analyst",
    positionTitle: "Cosmetics & Perfume",
  },
];

/**
 * The API catalogue the picker must list — rows that exist on the tenant and
 * do NOT appear anywhere in the mock `testMasterData`.
 */
const API_CATALOGUE: TestListItem[] = [
  {
    id: "api-row-1",
    code: "GL-TM-2967",
    spec: "FOOD",
    parameter: "Analysis of Ascorbic acid",
    mu: null,
    reference: "IH/FDA",
    limit_value: "Absent",
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "api-row-2",
    code: "GL-TM-0411",
    spec: "MICRO",
    parameter: "Salmonella spp",
    mu: null,
    reference: "ISO 6579-1",
    limit_value: "Absent",
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

/** A row that exists ONLY in the mock fixture — never in API mode. */
const MOCK_ONLY_NAME = "Chloride Analysis";

function session(): AuthSession {  const s: Session = {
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

function renderDialog(onAdd: (tests: Test[]) => void) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <NotificationProvider>
          <TooltipProvider>
            <AuthProvider>
              <AddTestToSampleDialog
                isOpen
                onClose={() => {}}
                onAdd={onAdd}
                sampleId="FD-2024-0001"
              />
            </AuthProvider>
          </TooltipProvider>
        </NotificationProvider>
      </AppProvider>
    </QueryClientProvider>,
  );
}

/**
 * Open the analyst picker (if it is not already open) and click the row for
 * the given analyst id.
 *
 * The rows are located by `data-testid`, not by role: Radix's Select
 * options also carry `role="option"`, and the two live in different
 * portals, so a role query is ambiguous.
 *
 * The picker stays open across picks — the trigger button reads "Pick
 * analysts…" only while NOTHING is selected, so it cannot be used to
 * re-open the picker for a second pick.
 */
async function pickAnalyst(analystId: string) {
  const alreadyOpen = !!screen.queryByTestId(`analyst-option-${analystId}`);
  if (!alreadyOpen) {
    const trigger = screen.getByText(/Pick analysts\.\.\./);
    await act(async () => {
      fireEvent.click(trigger);
    });
  }
  const row = await screen.findByTestId(`analyst-option-${analystId}`);
  await act(async () => {
    fireEvent.click(row);
  });
}

/** Tick the test-list row whose text contains `name`. */
function tickTest(name: string) {
  const testCheckbox = screen
    .getAllByRole("checkbox")
    .find((c) => c.closest("div")?.textContent?.includes(name));
  expect(testCheckbox).toBeTruthy();
  fireEvent.click(testCheckbox!);
}

describe("AddTestToSampleDialog — multi-analyst assignment", () => {
  let originalAuth: AuthSession;

  beforeEach(() => {
    originalAuth = container.auth;
    (container as { auth: AuthSession }).auth = session();

    // Mock mode by default: these cases exercise the seeded catalogue, whose
    // entries the existing assertions name.
    mockIsApiEnabled.mockReturnValue(false);
    mockUseTestListCatalogue.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
    });

    mockUseAnalysts.mockReset();
    mockUseAnalysts.mockReturnValue({
      analysts: STAFF,
      isLoading: false,
      error: null,
      refresh: () => {},
    });

    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof globalThis.ResizeObserver;
    }
    // Radix's Select scrolls the active option into view on open; jsdom
    // does not implement `scrollIntoView`.
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = function scrollIntoView() {};
    }
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    cleanup();
    vi.restoreAllMocks();
  });

  it("assigns TWO analysts, with the FIRST pick as the primary", async () => {
    const onAdd = vi.fn();
    renderDialog(onAdd);

    await pickAnalyst("A001");
    await pickAnalyst("A003");
    // Close the picker. The main dialog has its own "Close" (the ✕ in the
    // corner renders a screen-reader label of "Close" too), so the picker's
    // own footer button is the one inside the picker dialog.
    await act(async () => {
      const picker = document.querySelectorAll('[role="dialog"]')[1];
      const close = Array.from(
        picker?.querySelectorAll("button") ?? []
      ).find((b) => b.textContent?.trim() === "Close");
      expect(close).toBeTruthy();
      fireEvent.click(close!);
    });

    // The trigger button now shows BOTH, and marks the first as Primary.
    await waitFor(() => {
      expect(screen.getByText("Shahjahan")).toBeTruthy();
    });
    expect(screen.getByText("Khaled")).toBeTruthy();
    expect(screen.getByText("Primary")).toBeTruthy();

    // Pick a test from the list — no specification step to satisfy first.
    tickTest("Chloride");

    // Confirm.
    const addButton = screen.getByRole("button", { name: /Add 1 Test/i });
    fireEvent.click(addButton);

    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledTimes(1);
    });

    const tests = onAdd.mock.calls[0][0] as Test[];

    // `assignedTo` is the PRIMARY analyst's **ID**, not a display name.
    expect(tests[0].assignedTo).toBe("A001");
    expect(tests[0].assignedTo).not.toBe("Shahjahan");

    // The full list is carried in the snapshot, primary first.
    expect(tests[0].assignedAnalysts).toHaveLength(2);
    expect(tests[0].assignedAnalysts?.[0]).toMatchObject({
      id: "A001",
      name: "Shahjahan",
    });
    expect(tests[0].assignedAnalysts?.[1]).toMatchObject({
      id: "A003",
      name: "Khaled",
    });
  });

  it("blocks the confirm when NO analyst is selected", async () => {
    const onAdd = vi.fn();
    renderDialog(onAdd);

    tickTest("Chloride");

    // The confirm button is disabled without an analyst.
    const addButton = screen.getByRole("button", { name: /Add 1 Test/i });
    expect((addButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(addButton);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("blocks the confirm when NO test is selected", async () => {
    const onAdd = vi.fn();
    renderDialog(onAdd);

    await pickAnalyst("A001");
    await act(async () => {
      const picker = document.querySelectorAll('[role="dialog"]')[1];
      const close = Array.from(
        picker?.querySelectorAll("button") ?? []
      ).find((b) => b.textContent?.trim() === "Close");
      fireEvent.click(close!);
    });

    const addButton = screen.getByRole("button", { name: /Add\s*Tests?/i });
    expect((addButton as HTMLButtonElement).disabled).toBe(true);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("lets a selected analyst be toggled back off", async () => {
    const onAdd = vi.fn();
    renderDialog(onAdd);

    await act(async () => {
      fireEvent.click(screen.getByText(/Pick analysts\.\.\./));
    });
    const row = await screen.findByTestId("analyst-option-A001");

    await act(async () => {
      fireEvent.click(row);
    });
    await waitFor(() => {
      // The picker's badge and the trigger's badge both read "Primary".
      expect(screen.getAllByText("Primary").length).toBeGreaterThan(0);
    });

    // Clicking again removes it.
    await act(async () => {
      fireEvent.click(screen.getByTestId("analyst-option-A001"));
    });
    await waitFor(() => {
      expect(screen.queryByText("Primary")).toBeNull();
    });

    expect(onAdd).not.toHaveBeenCalled();
  });

  it("filters the analyst list CLIENT-side, including by Arabic name", async () => {
    renderDialog(vi.fn());

    await act(async () => {
      fireEvent.click(screen.getByText(/Pick analysts\.\.\./));
    });

    const search = screen.getByPlaceholderText("Search analysts...");
    fireEvent.change(search, { target: { value: "خالد" } });

    // The Arabic name matches — the backend's `q` does NOT match
    // `full_name_ar`, so the filter has to run in the browser.
    await waitFor(() => {
      expect(screen.queryByTestId("analyst-option-A001")).toBeNull();
    });
    expect(screen.getByTestId("analyst-option-A003")).toBeTruthy();
  });
});

describe("AddTestToSampleDialog — catalogue source", () => {
  let originalAuth: AuthSession;

  beforeEach(() => {
    originalAuth = container.auth;
    (container as { auth: AuthSession }).auth = session();

    mockUseAnalysts.mockReset();
    mockUseAnalysts.mockReturnValue({
      analysts: STAFF,
      isLoading: false,
      error: null,
      refresh: () => {},
    });
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    cleanup();
    vi.restoreAllMocks();
  });

  it("lists the REAL API catalogue in API mode, not the mock fixture", async () => {
    mockIsApiEnabled.mockReturnValue(true);
    mockUseTestListCatalogue.mockReturnValue({
      data: API_CATALOGUE,
      isLoading: false,
      isError: false,
    });

    const onAdd = vi.fn();
    renderDialog(onAdd);

    // The tenant's own rows are offered.
    expect(await screen.findByText("Analysis of Ascorbic acid")).toBeTruthy();
    expect(screen.getByText("GL-TM-2967")).toBeTruthy();
    expect(screen.getByText("Salmonella spp")).toBeTruthy();

    // And the hardcoded fixture is NOT — this is the reported defect.
    expect(screen.queryByText(MOCK_ONLY_NAME)).toBeNull();

    // The picked row becomes a test carrying the catalogue's own data.
    await pickAnalyst("A001");
    await act(async () => {
      const picker = document.querySelectorAll('[role="dialog"]')[1];
      const close = Array.from(
        picker?.querySelectorAll("button") ?? []
      ).find((b) => b.textContent?.trim() === "Close");
      fireEvent.click(close!);
    });

    tickTest("Analysis of Ascorbic acid");
    fireEvent.click(screen.getByRole("button", { name: /Add 1 Test/i }));

    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledTimes(1);
    });
    const tests = onAdd.mock.calls[0][0] as Test[];
    expect(tests[0].name).toBe("Analysis of Ascorbic acid");
    // The catalogue's limit rides onto the new row's parameter.
    expect(tests[0].parameters[0]?.target).toBe("Absent");
    // An API row has no method-type column, so the drawer-visible category
    // falls back to the catalogue's spec tag rather than rendering blank.
    expect(tests[0].category).toBe("FOOD");
  });

  it("shows a loading state while the API catalogue is in flight", async () => {
    mockIsApiEnabled.mockReturnValue(true);
    mockUseTestListCatalogue.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
    });

    renderDialog(vi.fn());

    expect(await screen.findByText(/Loading tests/i)).toBeTruthy();
  });

  it("falls back to the mock catalogue in mock mode", async () => {
    mockIsApiEnabled.mockReturnValue(false);
    mockUseTestListCatalogue.mockReturnValue({
      data: API_CATALOGUE,
      isLoading: false,
      isError: false,
    });

    renderDialog(vi.fn());

    // The seeded fixture is what mock mode has always offered…
    expect(await screen.findByText(MOCK_ONLY_NAME)).toBeTruthy();
    // …and the API rows are absent, even though the stubbed query returned
    // them: in mock mode the query is never consulted.
    expect(screen.queryByText("Analysis of Ascorbic acid")).toBeNull();
  });
});
