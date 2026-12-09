/**
 * @vitest-environment jsdom
 *
 * The "Add Test to Sample" dialog — multi-analyst assignment.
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
import { mockSpecificationRepository } from "@/infrastructure/mock/repositories/specificationRepository";
import type { SpecificationRepository } from "@/domain/specification/ports";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import type { Test } from "@/domain/sample/model";

// The analyst directory is stubbed at the hook boundary: these tests are
// about the dialog's MULTI-SELECT behaviour, and the hook's own data
// sourcing is covered by `useAnalysts.test.tsx`.
const { mockUseAnalysts } = vi.hoisted(() => ({
  mockUseAnalysts: vi.fn(),
}));

vi.mock("@/presentation/hooks/useAnalysts", async () => {
  const actual = await vi.importActual<
    typeof import("@/presentation/hooks/useAnalysts")
  >("@/presentation/hooks/useAnalysts");
  return { ...actual, useAnalysts: mockUseAnalysts };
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
 * Open the specification Select and pick an option.
 *
 * Radix renders the options into a portal only once the select is open, and
 * it does not expose the item's value as an attribute — so the visible text
 * is what the assertions work against.
 *
 * The specification list loads asynchronously through the port, so the
 * trigger is clicked only AFTER the list arrives — otherwise the popup
 * opens empty.
 */
async function selectOption(optionName: string) {
  await waitFor(() => {
    expect(screen.getByText(/Select a specification/i)).toBeTruthy();
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  const trigger = screen.getByText(/Select a specification/i);
  await act(async () => {
    fireEvent.click(trigger);
  });
  await waitFor(() => {
    expect(document.querySelector('[role="option"]')).toBeTruthy();
  });
  const option = await screen.findByRole("option", {
    name: new RegExp(optionName),
  });
  await act(async () => {
    fireEvent.click(option);
  });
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

describe("AddTestToSampleDialog — multi-analyst assignment", () => {
  let originalAuth: AuthSession;
  let originalSpecifications: SpecificationRepository;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalSpecifications = container.specifications;
    (container as { auth: AuthSession }).auth = session();

    // The DI container picks its adapters at MODULE LOAD, so `vi.stubEnv`
    // cannot swap them after the fact — `.env.local` sets
    // `VITE_USE_API=true`, so the container boots the HTTP specification
    // adapter and the list would come back empty. The port is replaced
    // directly instead.
    (container as { specifications: SpecificationRepository }).specifications =
      mockSpecificationRepository;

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
    (container as { specifications: SpecificationRepository }).specifications =
      originalSpecifications;
    cleanup();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("assigns TWO analysts, with the FIRST pick as the primary", async () => {
    const onAdd = vi.fn();
    renderDialog(onAdd);

    // Pick two analysts, in this order. The analyst picker is opened FIRST:
    // Radix's Select puts the rest of the dialog behind an `aria-hidden`
    // modal while it is open, so the specification Select has to be closed
    // before the trigger button can be reached again.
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

    // A specification is required.
    await selectOption("Drinking Water Standard");

    // Pick a test from the list.
    const testCheckbox = screen
      .getAllByRole("checkbox")
      .find((c) => c.closest("div")?.textContent?.includes("Chloride"));
    expect(testCheckbox).toBeTruthy();
    fireEvent.click(testCheckbox!);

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

    await selectOption("Drinking Water Standard");

    const testCheckbox = screen
      .getAllByRole("checkbox")
      .find((c) => c.closest("div")?.textContent?.includes("Chloride"));
    fireEvent.click(testCheckbox!);

    // The confirm button is disabled without an analyst.
    const addButton = screen.getByRole("button", { name: /Add 1 Test/i });
    expect((addButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(addButton);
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
