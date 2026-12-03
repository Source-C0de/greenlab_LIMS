/**
 * @vitest-environment jsdom
 *
 * `useCreateWorkOrder` must ask the SERVER-RESOLVED question, not name
 * three built-in role slugs.
 *
 * ── The bug this pins ──────────────────────────────────────────────────────
 *
 * The hook guarded creation with a hardcoded allow-list:
 *
 *     const allowed = new Set(["receptionist", "lab_manager", "admin"]);
 *     if (!allowed.has(currentRole)) { ... }
 *
 * That list was wrong in BOTH directions:
 *
 *   - A tenant-defined role holding `client_requests.write` was BLOCKED.
 *     Role slugs are minted at runtime (ADR 0010), so an allow-list of
 *     built-in slugs can never express the server's rule. This was the
 *     same defect `useAdvanceWorkOrder` had already been migrated off.
 *   - The list could not express what the server actually enforces. The
 *     backend guards `POST /client-requests` with `require_permission(
 *     "client_requests.write")` (`backend/app/domains/client_requests/
 *     router.py`), so the SPA was answering a different question from the
 *     one the server answers.
 *
 * The fix asks the same question the server does: does this role hold
 * `client_requests.write`?
 *
 * NOTE ON STORAGE: this test never touches `window.localStorage` — Node
 * v26's experimental `localStorage` shadows jsdom's on this machine, so
 * reading it throws.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { useCreateWorkOrder } from "@/presentation/hooks/work-orders/useCreateWorkOrder";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { AppProvider } from "@/presentation/providers/AppContext";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import type { WorkOrder } from "@/domain/workOrder/model";
import type { WorkOrderRepository } from "@/domain/workOrder/ports";

// ── Fixtures ───────────────────────────────────────────────────────────────

/** A user with the given role, shaped like `AuthUser`. */
function userFor(role: string): AuthUser {
  return {
    id: "U-1",
    username: String(role),
    email: `${role}@example.com`,
    fullName: `Test ${role}`,
    fullNameAr: null,
    role,
    isActive: true,
    clientId: null,
    lastLoginAt: "2026-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as AuthUser;
}

/** A session port that always restores `user`. */
function stubSession(user: AuthUser): AuthSession {
  const listeners = new Set<(s: Session | null) => void>();
  const built: Session = {
    user,
    token: "token",
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  };
  return {
    async restore() {
      return built;
    },
    async signIn() {
      return built;
    },
    adoptSession(s: Session | null) {
      listeners.forEach((fn) => fn(s));
    },
    async signOut() {},
    currentToken() {
      return built.token;
    },
    subscribe(listener: (s: Session | null) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  } as unknown as AuthSession;
}

function makeWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <AppProvider>
          <AuthProvider>{children}</AuthProvider>
        </AppProvider>
      </QueryClientProvider>
    );
  };
}

/** A work order the stubbed repository hands back on read-back. */
const CREATED_WORK_ORDER = {
  id: "WO-1",
  code: "CR-2026-0001",
  stage: "client_requested",
} as unknown as WorkOrder;

interface StubbedRepo {
  repo: WorkOrderRepository;
  createCalls: number;
}

/**
 * A repository stub that records whether `create` was reached.
 *
 * `create` resolves to a successful result, then `get` returns the record —
 * the hook reads the created work order back, exactly as the real flow does.
 */
function stubRepository(): StubbedRepo {
  const state = { createCalls: 0 };
  const repo = {
    list: vi.fn(),
    get: vi.fn(async () => ({
      ok: true,
      value: CREATED_WORK_ORDER,
    })),
    create: vi.fn(async () => {
      state.createCalls += 1;
      return { ok: true, value: { id: "WO-1" } };
    }),
    update: vi.fn(),
    transition: vi.fn(),
  } as unknown as WorkOrderRepository;
  return { repo, get createCalls() { return state.createCalls; } };
}

let originalAuth: AuthSession;
let originalWorkOrders: WorkOrderRepository;

beforeEach(() => {
  originalAuth = container.auth;
  originalWorkOrders = container.workOrders;
});

afterEach(() => {
  (container as { auth: AuthSession }).auth = originalAuth;
  (container as { workOrders: WorkOrderRepository }).workOrders =
    originalWorkOrders;
});

// ── Harness ────────────────────────────────────────────────────────────────

/** Render the hook for `role`, with a stubbed repository. */
async function renderForRole(role: string) {
  (container as { auth: AuthSession }).auth = stubSession(userFor(role));
  const stub = stubRepository();
  (container as { workOrders: WorkOrderRepository }).workOrders = stub.repo;

  const view = renderHook(() => useCreateWorkOrder(), { wrapper: makeWrapper() });

  // Wait for the session to restore and the permission set to resolve.
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

  return { view, stub };
}

/** A minimal, valid create input. */
const INPUT = {
  clientId: "C-1",
  clientName: "Acme Industries",
  sampleType: "blood",
  sampleName: "S-1",
  description: "Routine panel",
  requestedBy: "Front desk",
  aofNumber: "AOF-1",
  receivedVia: "in_person" as const,
  requestedAt: "2026-01-01T00:00:00.000Z",
  testRows: [],
  preparedByName: "Preparer",
  preparedByPosition: "Technician",
  checkedByName: "Checker",
  checkedByPosition: "Supervisor",
};

// ── Tests ──────────────────────────────────────────────────────────────────

describe("useCreateWorkOrder — the guard is the resolved permission, not a role list", () => {
  it("lets a role that holds client_requests.write create a work order", async () => {
    const { view, stub } = await renderForRole("receptionist");

    await act(async () => {
      await view.result.current.create(INPUT);
    });

    expect(stub.createCalls).toBe(1);
    expect(view.result.current.error).toBeNull();
  });

  it("refuses a role that does NOT hold client_requests.write", async () => {
    // `analyst` holds samples/tests capabilities but NOT client_requests.
    const { view, stub } = await renderForRole("analyst");

    let created: WorkOrder | null = null;
    await act(async () => {
      created = await view.result.current.create(INPUT);
    });

    expect(stub.createCalls).toBe(0);
    expect(created).toBeNull();
    expect(view.result.current.error).toBe("Not authorized");
  });

  it("refuses the CLIENT role — it holds portal capabilities, not client_requests", async () => {
    const { view, stub } = await renderForRole("client");

    await act(async () => {
      await view.result.current.create(INPUT);
    });

    expect(stub.createCalls).toBe(0);
    expect(view.result.current.error).toBe("Not authorized");
  });

  it("lets a TENANT-DEFINED role that holds the permission create", async () => {
    // The defect this pins: a runtime-minted slug was blocked by the old
    // allow-list, because "custom_role" is not one of the three names —
    // even though the custom-role seed DOES grant `client_requests.write`.
    // The slug's spelling must not decide the question.
    const { view, stub } = await renderForRole("custom_role");

    let created: WorkOrder | null = null;
    await act(async () => {
      created = await view.result.current.create(INPUT);
    });

    expect(stub.createCalls).toBe(1);
    expect(created).not.toBeNull();
    expect(view.result.current.error).toBeNull();
  });
});
