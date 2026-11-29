/**
 * @vitest-environment jsdom
 *
 * Regression tests for the "Prepared by" stamp and the required
 * "Requested by" field on the New Client Request form.
 *
 * ── What the form used to do ───────────────────────────────────────────────
 *
 * "Prepared by (name)" and "Prepared by (position)" were seeded with
 * hard-coded literals — "Waseem Dad Khan" / "CSR" for a receptionist and ""
 * for everyone else — and they were EDITABLE free-text inputs. The record's
 * preparer was therefore whatever the operator typed, not the person who
 * actually prepared the request.
 *
 * "Requested by" had no validation at all, so a request could be filed with
 * nobody named as the requester.
 *
 * ── What it does now ───────────────────────────────────────────────────────
 *
 * The preparer is resolved from the signed-in user and shown read-only; the
 * "Requested by" field is required.
 *
 * These tests pin that behaviour. Without them, deleting the `readOnly` or
 * the guard puts the bugs straight back.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";

/**
 * The toast is asserted through a mocked `sonner`, so the test does not need
 * a mounted `<Toaster>`. The mock is declared at module scope because
 * `vi.doMock` inside a test body would NOT affect the already-imported
 * module the page under test holds.
 */
const toastError = vi.fn();
vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => toastError(...args),
    success: vi.fn(),
  },
}));

import NewClientRequest from "@/presentation/pages/client-requests/new";
import { AppProvider, useAppContext } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { container } from "@/infrastructure/di/container";
import { mockClientRepository } from "@/infrastructure/mock/repositories/clientRepository";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import type { Language } from "@/shared/lib/types";

/**
 * The seeded receptionist — `mockUsers` U006. The id matters: it is what
 * lets the mock directory resolve the Position Title.
 */
const RECEPTIONIST: AuthUser = {
  id: "U006",
  username: "abdulrahman.recep",
  email: "abdulrahman.alghamdi@greenlablims.sa",
  fullName: "Abdulrahman Al-Ghamdi",
  fullNameAr: "عبدالرحمن الغامدي",
  role: "receptionist",
  isActive: true,
  clientId: null,
  lastLoginAt: "2026-10-18T07:55:00Z",
  createdAt: "2023-08-14T09:45:00Z",
  updatedAt: "2026-10-18T07:55:00Z",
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

/**
 * Flips the app language from inside the SAME provider tree as the page —
 * `AppProvider` owns the language state, so the only way to change it is
 * through the context it publishes.
 */
function LanguageToggle({ to }: { to: Language }) {
  const { setLanguage } = useAppContext();
  useEffect(() => {
    setLanguage(to);
  }, [setLanguage, to]);
  return null;
}

describe("client-request form — the Prepared by stamp and the required Requested by", () => {
  let originalAuth: AuthSession;
  let originalWorkOrders: typeof container.workOrders;
  let originalClients: typeof container.clients;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalWorkOrders = container.workOrders;
    originalClients = container.clients;
    (container as { auth: AuthSession }).auth = session();

    // The client directory is swapped for the MOCK adapter.
    //
    // `vi.stubEnv("VITE_USE_API", "false")` above cannot do this: the DI
    // container picks its adapters ONCE, at module load, from
    // `isApiEnabled()`. By the time `beforeEach` runs, the container has
    // already been built — and the developer's `.env.local` sets
    // `VITE_USE_API=true`, so the container holds the HTTP adapter and every
    // directory read fails with a network error. The stub still matters for
    // the hooks that read the flag at call time (`usePreparedBy`), but the
    // adapter itself has to be replaced here.
    (container as { clients: typeof container.clients }).clients =
      mockClientRepository;

    // Radix's `Popover` (the client combobox) measures its content with
    // `ResizeObserver`, which jsdom does not implement. Real browsers have
    // it — this is a test-environment gap only, the same shape as the
    // `window.matchMedia` stub in `toastFeedback.render.test.tsx`.
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof globalThis.ResizeObserver;
    }

    // `cmdk` scrolls the highlighted item into view with
    // `element.scrollIntoView()`, which jsdom also does not implement. Same
    // class of gap as the `ResizeObserver` stub above.
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = function scrollIntoView() {};
    }
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { workOrders: typeof container.workOrders }).workOrders =
      originalWorkOrders;
    (container as { clients: typeof container.clients }).clients =
      originalClients;
    cleanup();
    vi.unstubAllEnvs();
  });

  function renderPage(language: Language = "en") {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <AppProvider>
          <LanguageToggle to={language} />
          <AuthProvider>
            <Router>
              <NewClientRequest />
            </Router>
          </AuthProvider>
        </AppProvider>
      </QueryClientProvider>,
    );
  }

  /** The input labelled "Prepared by (name)". */
  function preparedByNameInput(): HTMLInputElement {
    return document.getElementById("new-prepared-by") as HTMLInputElement;
  }

  /** The input labelled "Position". */
  function preparedByPositionInput(): HTMLInputElement {
    return document.getElementById("new-prepared-by-position") as HTMLInputElement;
  }

  it("fills Prepared by (name) and (position) from the signed-in user", async () => {
    renderPage();

    await waitFor(() => {
      expect(preparedByNameInput().value).toBe("Abdulrahman Al-Ghamdi");
    });

    // The Position Title from the seeded directory, NOT the role label.
    expect(preparedByPositionInput().value).toBe("Front Desk Receptionist");

    // The old hard-coded literal must be gone.
    expect(preparedByNameInput().value).not.toBe("Waseem Dad Khan");
  });

  it("the Prepared by fields cannot be edited", async () => {
    renderPage();

    await waitFor(() => {
      expect(preparedByNameInput().value).toBe("Abdulrahman Al-Ghamdi");
    });

    expect(preparedByNameInput().readOnly).toBe(true);
    expect(preparedByPositionInput().readOnly).toBe(true);

    // Typing into a read-only input must not change what is stored.
    fireEvent.change(preparedByNameInput(), {
      target: { value: "Someone Else" },
    });
    expect(preparedByNameInput().value).toBe("Abdulrahman Al-Ghamdi");
  });

  it("shows the Arabic name when the app language is Arabic", async () => {
    renderPage("ar");

    await waitFor(() => {
      expect(preparedByNameInput().value).toBe("عبدالرحمن الغامدي");
    });
  });

  it("the label marks 'Requested by' as required", async () => {
    renderPage();

    await waitFor(() => {
      expect(preparedByNameInput()).toBeTruthy();
    });

    // The label carries the ` *` marker, matching the "Client" field.
    expect(screen.getByText("Requested by *")).toBeTruthy();

    const input = document.getElementById("new-requested-by") as HTMLInputElement;
    expect(input.getAttribute("aria-required")).toBe("true");
  });

  it("blocks the submit when 'Requested by' is empty", async () => {
    toastError.mockClear();

    const create = vi.fn();
    (container as { workOrders: typeof container.workOrders }).workOrders = {
      ...container.workOrders,
      create,
    };

    renderPage();

    await waitFor(() => {
      expect(preparedByNameInput()).toBeTruthy();
    });

    // Fill everything the OTHER guard requires — the client and the sample
    // name — so the only missing field is "Requested by".
    //
    // The client directory loads asynchronously through the port, so the
    // combobox is opened only once the list has arrived.
    //
    // The combobox is found by its placeholder text: the sample-type field
    // is a Radix Select and also carries `role="combobox"`, so the role
    // alone is ambiguous.
    // The client directory loads asynchronously through the port, so the
    // combobox is opened only once the list has arrived.
    //
    // The trigger is found by its placeholder text and then walked up to the
    // button that owns it: the sample-type field is a Radix Select and also
    // carries `role="combobox"`, so the role alone is ambiguous.
    const placeholder = await screen.findByText("Search for a client...");
    const clientTrigger = placeholder.closest("button") as HTMLButtonElement;
    expect(clientTrigger).toBeTruthy();

    fireEvent.pointerDown(clientTrigger, { button: 0, ctrlKey: false });
    fireEvent.click(clientTrigger);
    const option = await screen.findByText("Al-Marai Company", undefined, {
      timeout: 5000,
    });
    fireEvent.click(option);

    fireEvent.change(screen.getByPlaceholderText("e.g. Chocolate"), {
      target: { value: "Chocolate" },
    });

    fireEvent.click(screen.getByRole("button", { name: /save as request/i }));

    await waitFor(() => {
      expect(toastError).toHaveBeenCalled();
    });
    expect(toastError).toHaveBeenCalledWith(
      "Please fill in the 'Requested by' field.",
    );

    // And nothing was filed.
    expect(create).not.toHaveBeenCalled();
  });
});
