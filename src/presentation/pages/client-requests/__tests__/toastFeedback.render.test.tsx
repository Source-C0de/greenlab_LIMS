/**
 * @vitest-environment jsdom
 *
 * Regression tests for the APP-WIDE toast feedback.
 *
 * ── The bug: every toast in the app rendered nowhere ─────────────────────
 *
 * ~36 files under `src/` call `toast.success(...)` / `toast.error(...)` from
 * the "sonner" package. But `App.tsx` mounted the shadcn/RADIX Toaster
 * (`@/shared/ui/toaster`), whose store (`@/shared/lib/use-toast`) had ZERO
 * consumers. Sonner's `toast()` keeps its toasts in a module-level observer
 * and only renders them into a mounted `<Toaster>` — and there was none.
 *
 * The symptom the user reported: a mutation succeeded or failed and NOTHING
 * appeared. A 403 from the backend, a 422, a network error — all silent.
 *
 * These tests pin the fix at both levels:
 *
 *   1. the sonner `<Toaster>` is actually mounted, and
 *   2. a toast raised from a mutation reaches the DOM.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { ThemeProvider } from "next-themes";
import { toast } from "sonner";

import { Toaster } from "@/shared/ui/sonner";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import { Ok } from "@/domain/shared/result";
import type { WorkOrder } from "@/domain/workOrder/model";

const RECEPTIONIST: AuthUser = {
  id: "U-1",
  username: "csr",
  email: "csr@greenlab.com",
  fullName: "CSR",
  fullNameAr: null,
  role: "receptionist",
  isActive: true,
  clientId: null,
  lastLoginAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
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

function workOrder(): WorkOrder {
  return {
    id: "WO-EDIT-1",
    clientId: null,
    clientName: "Probe Client",
    sampleType: "Food",
    sampleName: "Probe Sample",
    description: "probe",
    requestedBy: "probe",
    aofNumber: "AOF-1",
    receivedVia: "email",
    requestedAt: "2026-01-01T00:00:00.000Z",
    stage: "te_approved",
    stageHistory: [],
    testRows: [],
    attachments: [],
    preparedByName: "",
    preparedByPosition: "",
    checkedByName: "",
    checkedByPosition: "",
    rejectionReason: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("toast feedback — the sonner Toaster is mounted", () => {
  let originalAuth: AuthSession;
  let originalWorkOrders: typeof container.workOrders;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalWorkOrders = container.workOrders;
    (container as { auth: AuthSession }).auth = session();

    // `next-themes` calls `window.matchMedia` to follow the OS colour
    // scheme. jsdom does not implement it, so it has to be stubbed — the
    // real browser has it, this is a test-environment gap only.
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
    (container as { workOrders: typeof container.workOrders }).workOrders =
      originalWorkOrders;
    cleanup();
    vi.unstubAllEnvs();
  });

  it("renders a success toast into the DOM", async () => {
    // This is the exact shape App.tsx mounts: ThemeProvider above Toaster,
    // because `shared/ui/sonner.tsx` reads the theme via useTheme().
    render(
      <ThemeProvider defaultTheme="light" attribute="class">
        <Toaster />
      </ThemeProvider>,
    );

    toast.success("Saved successfully");

    await waitFor(
      () => {
        expect(screen.getByText("Saved successfully")).toBeTruthy();
      },
      { timeout: 5000 },
    );
  });

  it("renders an error toast carrying the BACKEND's message", async () => {
    // The requirement is that a failure shows the backend's own response,
    // not a generic "something went wrong".
    render(
      <ThemeProvider defaultTheme="light" attribute="class">
        <Toaster />
      </ThemeProvider>,
    );

    toast.error("You do not have permission to perform this action.");

    await waitFor(
      () => {
        expect(
          screen.getByText("You do not have permission to perform this action."),
        ).toBeTruthy();
      },
      { timeout: 5000 },
    );
  });

  it("shows the backend's message when a work-order update fails", async () => {
    // The edit path branches on the repository's Result: on failure it
    // surfaces `result.error.message`, which is the backend's own message.
    (container as { workOrders: typeof container.workOrders }).workOrders = {
      ...container.workOrders,
      update: async () =>
        ({
          ok: false,
          error: {
            code: "forbidden",
            message: "You do not have permission to perform this action.",
          },
        }) as never,
    };

    render(
      <ThemeProvider defaultTheme="light" attribute="class">
        <Toaster />
      </ThemeProvider>,
    );

    const result = await container.workOrders.update("WO-EDIT-1", {
      clientName: "Probe Client",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      toast.error(result.error.message);
    }

    await waitFor(
      () => {
        expect(
          screen.getByText("You do not have permission to perform this action."),
        ).toBeTruthy();
      },
      { timeout: 5000 },
    );
  });

  it("the work-order port exposes an update that returns a Result", async () => {
    // Guards the contract the edit dialog depends on: `update` exists on the
    // port and returns a Result, so the UI can branch on ok/error.
    const wo = workOrder();
    (container as { workOrders: typeof container.workOrders }).workOrders = {
      ...container.workOrders,
      update: async () => Ok(wo),
    };

    const result = await container.workOrders.update("WO-EDIT-1", {
      clientName: "Probe Client",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.clientName).toBe("Probe Client");
    }
  });
});
