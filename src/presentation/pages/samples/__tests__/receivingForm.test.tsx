/**
 * @vitest-environment jsdom
 *
 * The Add Sample dialog — the required-field contract, end to end.
 *
 * The schema test (`receivingSchema.test.ts`) pins the RULE. This one pins
 * the WIRING: the dialog actually blocks a submit, shows the field's own
 * error, and only reaches the repository when everything is filled.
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
import { toast } from "sonner";

import SampleReceiving from "@/presentation/pages/samples/receiving";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { container } from "@/infrastructure/di/container";
import type { SampleReceivingRepository } from "@/domain/sample/ports";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import { Err, Ok } from "@/domain/shared/result";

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

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router>
            <SampleReceiving />
          </Router>
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );
}

/** Open the Add Sample dialog and return once its form is on screen. */
async function openAddDialog() {
  fireEvent.click(screen.getByText(/Add New Sample/i));
  await waitFor(
    () => {
      expect(screen.getByLabelText(/Product Name/i)).toBeTruthy();
    },
    { timeout: 5000 },
  );
}

/** Fill every TEXT field of the form. */
function fillTextFields() {
  fireEvent.change(screen.getByLabelText(/Reference No/i), {
    target: { value: "REF-001" },
  });
  fireEvent.change(screen.getByLabelText(/Product Name/i), {
    target: { value: "Orange juice" },
  });
  fireEvent.change(screen.getByLabelText(/Product Qty/i), {
    target: { value: "12" },
  });
  fireEvent.change(screen.getByLabelText(/Storage Condition/i), {
    target: { value: "Ambient" },
  });
  fireEvent.change(screen.getByLabelText(/Batch No/i), {
    target: { value: "B-2026-01" },
  });
  fireEvent.change(screen.getByLabelText(/Description/i), {
    target: { value: "Two crates, chilled on arrival." },
  });
}

describe("the Add Sample dialog", () => {
  let originalAuth: AuthSession;
  let originalReceiving: SampleReceivingRepository;
  const create = vi.fn();

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalReceiving = container.sampleReceiving;
    (container as { auth: AuthSession }).auth = session();
    (container as { sampleReceiving: SampleReceivingRepository }).sampleReceiving =
      {
        list: async () =>
          Ok({ items: [], total: 0, limit: 20, offset: 0 }),
        get: async () => Err({ code: "not_found", message: "n/a" }),
        create,
        update: async () => Err({ code: "not_found", message: "n/a" }),
      } as unknown as SampleReceivingRepository;
    create.mockReset();
    create.mockResolvedValue(Ok({ id: "FD-2026-0001" }));

    // Radix's `Select` measures its trigger with `ResizeObserver`, which jsdom
    // does not implement. Real browsers have it — a test-environment gap.
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof globalThis.ResizeObserver;
    }
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { sampleReceiving: SampleReceivingRepository }).sampleReceiving =
      originalReceiving;
    cleanup();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("marks every reception field with a *", async () => {
    renderPage();
    await openAddDialog();

    const labels = screen
      .getAllByText("*", { selector: "span" })
      .map((el) => el.closest("label"))
      .filter((el) => el !== null)
      .map((label) => (label?.textContent ?? "").replace(/\*\s*$/, "").trim());

    for (const field of [
      "Customer",
      "Sample Type",
      "Reference No",
      "Product Name",
      "Product Qty",
      "Storage Condition",
      "Batch No",
      "Description",
    ]) {
      expect(labels).toContain(field);
    }
  });

  it("offers no sample-number input", async () => {
    // The number is allocated server-side from the sample type's prefix.
    renderPage();
    await openAddDialog();
    expect(screen.queryByLabelText(/Sample (No|Number|ID)/i)).toBeNull();
  });

  it("blocks the save when a required field is empty and does not call the repository", async () => {
    renderPage();
    await openAddDialog();
    // The product name is deliberately left empty.
    fireEvent.change(screen.getByLabelText(/Reference No/i), {
      target: { value: "REF-001" },
    });

    fireEvent.click(screen.getByText(/Save Sample/i, { selector: "button" }));

    await waitFor(() => {
      expect(screen.getByText(/Please enter the product name/i)).toBeTruthy();
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("names every empty required field", async () => {
    renderPage();
    await openAddDialog();

    fireEvent.click(screen.getByText(/Save Sample/i, { selector: "button" }));

    await waitFor(() => {
      expect(screen.getByText(/Please enter the reference number/i)).toBeTruthy();
    });
    expect(screen.getByText(/Please enter the product name/i)).toBeTruthy();
    expect(screen.getByText(/Please enter the product quantity/i)).toBeTruthy();
    expect(screen.getByText(/Please enter the storage condition/i)).toBeTruthy();
    expect(screen.getByText(/Please enter the batch number/i)).toBeTruthy();
    expect(screen.getByText(/Please enter a description/i)).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });
});

describe("the Add Sample dialog — the dates", () => {
  let originalAuth: AuthSession;
  let originalReceiving: SampleReceivingRepository;
  const create = vi.fn();

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalReceiving = container.sampleReceiving;
    (container as { auth: AuthSession }).auth = session();
    (container as { sampleReceiving: SampleReceivingRepository }).sampleReceiving =
      {
        list: async () => Ok({ items: [], total: 0, limit: 20, offset: 0 }),
        get: async () => Err({ code: "not_found", message: "n/a" }),
        create,
        update: async () => Err({ code: "not_found", message: "n/a" }),
      } as unknown as SampleReceivingRepository;
    create.mockReset();
    create.mockResolvedValue(Ok({ id: "FD-2026-0001" }));

    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof globalThis.ResizeObserver;
    }
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { sampleReceiving: SampleReceivingRepository }).sampleReceiving =
      originalReceiving;
    cleanup();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("uses real date inputs, not free text", async () => {
    // The dates were free text that accepted the literal "NA". They are
    // `<input type="date">` values now.
    renderPage();
    await openAddDialog();

    expect(screen.getByLabelText(/Mfg Date/i).getAttribute("type")).toBe(
      "date",
    );
    expect(screen.getByLabelText(/Expire Date/i).getAttribute("type")).toBe(
      "date",
    );
  });

  it("holds the expiry date to the manufacture date with a min", async () => {
    // The browser refuses an expiry date before the manufacture date. The
    // zod `superRefine` and the server enforce it too — this is the first
    // line of defence, and the only one that does not need a submit.
    renderPage();
    await openAddDialog();

    const expiry = screen.getByLabelText(/Expire Date/i);
    expect(expiry.getAttribute("min")).toBeNull();

    fireEvent.change(screen.getByLabelText(/Mfg Date/i), {
      target: { value: "2026-06-01" },
    });

    await waitFor(() => {
      expect(expiry.getAttribute("min")).toBe("2026-06-01");
    });
  });
});
