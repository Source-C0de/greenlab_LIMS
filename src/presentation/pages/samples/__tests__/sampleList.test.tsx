/**
 * @vitest-environment jsdom
 *
 * The samples list — the real-data contract, end to end.
 *
 * The list used to read the in-memory mock sample store, which meant it
 * rendered fabricated samples and could never show a real batch number or
 * product name. It now reads the `sampleReceiving` port, whose HTTP adapter
 * serves the backend's `/api/v1/samples` surface.
 *
 * These tests pin the things that were WRONG before and would silently
 * regress again:
 *
 *  1. **The Batch column carries `batch_no`, not the description.** The
 *     column was labelled "Batch" but rendered `description`, so it showed a
 *     sentence where a batch number belonged.
 *
 *  2. **The status dropdown offers the BACKEND's six statuses**, not the
 *     values that happen to be on screen — `GET /samples` parses the filter
 *     against a closed enum, so a capitalised "Approved" would be a 422.
 *
 *  3. **The client column resolves the name**, because the wire carries
 *     `client_id` and no name.
 *
 *  4. **There is no "New Sample" dialog here.** Registration belongs to the
 *     reception desk, which posts a payload the backend accepts.
 *
 * NOTE ON `localStorage`: these tests do NOT touch it. The known jsdom
 * `localStorage` failures in this repo are an environment issue (Node 26 +
 * jsdom), not a product defect — writing new DOM tests that avoid storage
 * keeps them green.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import SamplesList from "@/presentation/pages/samples/index";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { container } from "@/infrastructure/di/container";
import type {
  ReceivingSample,
  SampleReceivingRepository,
} from "@/domain/sample/ports";
import type { ClientRepository } from "@/domain/client/ports";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import { Ok } from "@/domain/shared/result";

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

/** A sample as the backend sends it — the wire carries no client name. */
const ROW: ReceivingSample = {
  id: "FD-2026-0001",
  clientId: "C001",
  clientName: "",
  sampleTypeId: "type-food",
  sampleTypeName: "Food",
  referenceNo: "REF-001",
  productName: "Orange juice",
  productQty: "12",
  storageCondition: "Ambient",
  batchNo: "B-2026-01",
  mfgDate: "2026-01-01",
  expiryDate: "2026-06-01",
  priority: "High",
  description: "Two crates, chilled on arrival.",
  receivedDate: "2026-01-05",
  status: "received",
};

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router>
            <SamplesList />
          </Router>
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );
}

describe("the samples list", () => {
  let originalAuth: AuthSession;
  let originalReceiving: SampleReceivingRepository;
  let originalClients: ClientRepository;
  const list = vi.fn();

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalReceiving = container.sampleReceiving;
    originalClients = container.clients;
    (container as { auth: AuthSession }).auth = session();
    (container as { sampleReceiving: SampleReceivingRepository }).sampleReceiving =
      {
        list,
        get: async () => Ok(ROW),
        create: async () => Ok({ id: "FD-2026-0001" }),
        update: async () => Ok(ROW),
      } as unknown as SampleReceivingRepository;
    (container as { clients: ClientRepository }).clients = {
      list: async () =>
        Ok({
          items: [
            {
              id: "C001",
              nameEn: "Acme Ltd",
              nameAr: "شركة أكمي",
              status: "active",
              contactEmail: "a@b.c",
              contactPhone: null,
              address: null,
              taxNumber: null,
              createdAt: "2026-01-01T00:00:00.000Z",
            },
          ],
          total: 1,
          limit: 200,
          offset: 0,
        }),
    } as unknown as ClientRepository;

    list.mockReset();
    list.mockResolvedValue(Ok({ items: [ROW], total: 1, limit: 10, offset: 0 }));

    // Radix's `Select` measures its trigger with `ResizeObserver`, which jsdom
    // does not implement. Real browsers have it — a test-environment gap.
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof globalThis.ResizeObserver;
    }

    // Radix's `Select` also calls `scrollIntoView` on the highlighted
    // option, which jsdom does not implement. Same test-environment gap.
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = function scrollIntoView() {};
    }
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { sampleReceiving: SampleReceivingRepository }).sampleReceiving =
      originalReceiving;
    (container as { clients: ClientRepository }).clients = originalClients;
    cleanup();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("shows the batch number in the Batch column, not the description", async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("B-2026-01")).toBeTruthy();
    });

    // The description must NOT appear in the Batch column. It is a
    // sentence, not a batch number.
    expect(screen.queryByText("Two crates, chilled on arrival.")).toBeNull();
  });

  it("shows the sample type and the product", async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("Food")).toBeTruthy();
    });
    expect(screen.getByText("Orange juice")).toBeTruthy();
  });

  it("resolves the client name from the directory", async () => {
    // The wire carries `client_id` and no name, so the list looks it up.
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("Acme Ltd")).toBeTruthy();
    });
  });

  it("offers the backend's six statuses in the filter", async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("B-2026-01")).toBeTruthy();
    });

    // The filter bar renders three `<Select>`s — client, status, page size.
    // The status one is the second.
    const triggers = screen.getAllByRole("combobox");
    fireEvent.click(triggers[1]);
    await waitFor(() => {
      expect(screen.getByRole("option", { name: "Received" })).toBeTruthy();
    });

    for (const label of [
      "Received",
      "In Progress",
      "Awaiting Review",
      "Approved",
      "Reported",
      "Cancelled",
    ]) {
      expect(screen.getByRole("option", { name: label })).toBeTruthy();
    }

    // The lab-workflow vocabulary must not leak into a dropdown whose value
    // is sent straight to the backend's closed status enum.
    expect(screen.queryByRole("option", { name: "Testing" })).toBeNull();
  });

  it("has no New Sample dialog — registration belongs to the reception desk", async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("B-2026-01")).toBeTruthy();
    });

    expect(screen.queryByText("Register New Sample")).toBeNull();
    expect(
      screen.getByText(/Register Sample at Reception/i),
    ).toBeTruthy();
  });

  it("reads through the receiving port, not the mock sample store", async () => {
    renderPage();
    await waitFor(() => {
      expect(list).toHaveBeenCalled();
    });
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 10, offset: 0 }),
    );
  });

  it("drills into the sample detail page, not the reception desk", async () => {
    // The View action leads to the "test page" — `/samples/{id}` with the
    // Tests / Sample Information / Attachments / Audit Trail tabs. It must
    // NOT land on the reception desk, which is a different page entirely.
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("B-2026-01")).toBeTruthy();
    });

    const view = screen.getByTitle("View").closest("a");
    expect(view?.getAttribute("href")).toBe("/samples/FD-2026-0001");
  });

  it("filters the current page by the search term", async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("B-2026-01")).toBeTruthy();
    });

    const search = screen.getByPlaceholderText(/Search this page/i);
    fireEvent.change(search, { target: { value: "nomatch" } });

    await waitFor(() => {
      expect(
        screen.getByText("No samples match the selected filters."),
      ).toBeTruthy();
    });
    expect(screen.queryByText("B-2026-01")).toBeNull();
  });
});
