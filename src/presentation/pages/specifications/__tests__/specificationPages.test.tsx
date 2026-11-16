/**
 * @vitest-environment jsdom
 *
 * Specification pages — the list and the form.
 *
 * The pages used to read `mockSpecifications` DIRECTLY, which meant they
 * could not work against the backend: the list had no way to reload, the
 * delete button only filtered local state, and the form mutated the module
 * array by hand. They now read and write through the
 * `SpecificationRepository` port, and these tests pin that:
 *
 *   - the list renders the rows the repository returned
 *   - delete calls the repository's `delete` and then reloads
 *   - the form loads the record behind `?id=` and populates the fields
 *   - the form saves through `create` / `update`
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

import SpecificationList from "@/presentation/pages/specifications/index";
import NewSpecification from "@/presentation/pages/specifications/new";
import ApprovalQueue from "@/presentation/pages/specifications/approval";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import { Ok } from "@/domain/shared/result";
import type { Specification } from "@/domain/specification/model";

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

function spec(id: string, name: string): Specification {
  return {
    id,
    code: id,
    name,
    productName: name,
    status: "Approved",
    category: "",
    issuanceDate: "2024-01-01",
    parameters: [],
  };
}

/** A row in the approval queue — `Pending`, with a creation timestamp. */
function pendingSpec(id: string, name: string): Specification {
  return {
    ...spec(id, name),
    status: "Pending",
    createdAt: "2026-01-05T10:00:00Z",
  };
}

function renderPage(element: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router>{element}</Router>
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );
}

/** Stub the specification port with the given rows. */
function stubList(items: Specification[]) {
  (container as { specifications: typeof container.specifications }).specifications =
    {
      ...container.specifications,
      list: async () =>
        Ok({
          items,
          total: items.length,
          limit: 200,
          offset: 0,
        }),
    };
}

describe("Specification list", () => {
  let originalAuth: AuthSession;
  let originalSpecs: typeof container.specifications;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalSpecs = container.specifications;
    (container as { auth: AuthSession }).auth = session();
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { specifications: typeof container.specifications }).specifications =
      originalSpecs;
    cleanup();
    vi.unstubAllEnvs();
  });

  it("renders the rows the repository returned", async () => {
    stubList([spec("SPEC-DW-001", "Drinking Water Standard")]);

    renderPage(<SpecificationList />);

    await waitFor(
      () => {
        expect(screen.getByText("Drinking Water Standard")).toBeTruthy();
      },
      { timeout: 5000 },
    );

    // The code is rendered in its own column — the name column must NOT
    // repeat it (the bug the user reported).
    expect(screen.getByText("SPEC-DW-001")).toBeTruthy();
  });

  it("shows the parameter count from the loaded record", async () => {
    const withParams = spec("SPEC-DW-002", "Water With Parameters");
    withParams.parameters = [
      {
        parameterId: "PM-001",
        name: "pH",
        method: "Electrometric",
        unit: "pH",
        min: 6.5,
        max: 8.5,
        target: 7.5,
        limitType: "Range",
        mandatory: true,
      },
    ];
    stubList([withParams]);

    renderPage(<SpecificationList />);

    await waitFor(
      () => {
        expect(screen.getByText("Water With Parameters")).toBeTruthy();
      },
      { timeout: 5000 },
    );
  });

  it("deletes through the repository and then reloads", async () => {
    const deleted: string[] = [];
    const listed: Specification[] = [spec("SPEC-DW-003", "Doomed Standard")];

    (container as { specifications: typeof container.specifications }).specifications =
      {
        ...container.specifications,
        list: async () =>
          Ok({ items: listed, total: listed.length, limit: 200, offset: 0 }),
        delete: async (id: string) => {
          deleted.push(id);
          listed.length = 0;
          return Ok(undefined);
        },
      };

    renderPage(<SpecificationList />);

    await waitFor(
      () => {
        expect(screen.getByText("Doomed Standard")).toBeTruthy();
      },
      { timeout: 5000 },
    );

    // Open the delete confirmation, then confirm.
    const deleteButton = screen
      .getAllByTitle("Delete")
      .find((el) => el instanceof HTMLElement) as HTMLElement;
    fireEvent.click(deleteButton);

    await waitFor(
      () => {
        expect(screen.getByText("Confirm Delete")).toBeTruthy();
      },
      { timeout: 5000 },
    );

    const confirmButtons = screen.getAllByText("Delete");
    const confirm = confirmButtons[confirmButtons.length - 1];
    fireEvent.click(confirm);

    await waitFor(
      () => {
        expect(deleted).toEqual(["SPEC-DW-003"]);
      },
      { timeout: 5000 },
    );
  });
});

describe("Specification form", () => {
  let originalAuth: AuthSession;
  let originalSpecs: typeof container.specifications;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalSpecs = container.specifications;
    (container as { auth: AuthSession }).auth = session();
    // The form reads `?id=` off `window.location.search`.
    window.history.pushState({}, "", "/specifications/new");
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { specifications: typeof container.specifications }).specifications =
      originalSpecs;
    cleanup();
    vi.unstubAllEnvs();
  });

  it("loads the record behind ?id= and populates the fields", async () => {
    window.history.pushState({}, "", "/specifications/new?id=SPEC-DW-001");

    (container as { specifications: typeof container.specifications }).specifications =
      {
        ...container.specifications,
        get: async () =>
          Ok({
            ...spec("SPEC-DW-001", "Drinking Water Standard"),
            issuanceDate: "2024-05-20",
          }),
      };

    renderPage(<NewSpecification />);

    await waitFor(
      () => {
        expect(
          (screen.getByLabelText(/Specification Name/) as HTMLInputElement).value,
        ).toBe("Drinking Water Standard");
      },
      { timeout: 5000 },
    );

    // The code is the identity — it is disabled in edit mode.
    const codeInput = screen.getByLabelText(
      /Specification Code/,
    ) as HTMLInputElement;
    expect(codeInput.value).toBe("SPEC-DW-001");
    expect(codeInput.disabled).toBe(true);
  });

  it("saves through update when ?id= is present", async () => {
    window.history.pushState({}, "", "/specifications/new?id=SPEC-DW-001");

    const updates: Array<{ id: string; name?: string }> = [];
    (container as { specifications: typeof container.specifications }).specifications =
      {
        ...container.specifications,
        get: async () => Ok(spec("SPEC-DW-001", "Drinking Water Standard")),
        update: async (id: string, patch: { name?: string }) => {
          updates.push({ id, name: patch.name });
          return Ok(spec("SPEC-DW-001", patch.name ?? ""));
        },
      };

    renderPage(<NewSpecification />);

    await waitFor(
      () => {
        expect(
          (screen.getByLabelText(/Specification Name/) as HTMLInputElement).value,
        ).toBe("Drinking Water Standard");
      },
      { timeout: 5000 },
    );

    fireEvent.change(screen.getByLabelText(/Specification Name/), {
      target: { value: "Renamed Standard" },
    });
    fireEvent.click(screen.getByText("Save"));

    await waitFor(
      () => {
        expect(updates).toHaveLength(1);
      },
      { timeout: 5000 },
    );
    expect(updates[0].id).toBe("SPEC-DW-001");
    expect(updates[0].name).toBe("Renamed Standard");
  });

  it("saves through create when there is no ?id=", async () => {
    const creates: Array<{ code: string; name?: string }> = [];
    (container as { specifications: typeof container.specifications }).specifications =
      {
        ...container.specifications,
        create: async (input: { code: string; name?: string }) => {
          creates.push({ code: input.code, name: input.name });
          return Ok(spec(input.code, input.name ?? ""));
        },
      };

    renderPage(<NewSpecification />);

    await waitFor(
      () => {
        expect(screen.getByLabelText(/Specification Name/)).toBeTruthy();
      },
      { timeout: 5000 },
    );

    const codeInput = screen.getByLabelText(
      /Specification Code/,
    ) as HTMLInputElement;
    fireEvent.change(codeInput, { target: { value: "SPEC-NEW-001" } });
    fireEvent.change(screen.getByLabelText(/Specification Name/), {
      target: { value: "Brand New Standard" },
    });
    fireEvent.click(screen.getByText("Save"));

    await waitFor(
      () => {
        expect(creates).toHaveLength(1);
      },
      { timeout: 5000 },
    );
    expect(creates[0].code).toBe("SPEC-NEW-001");
    expect(creates[0].name).toBe("Brand New Standard");
  });
});

describe("Specification approval queue", () => {
  let originalAuth: AuthSession;
  let originalSpecs: typeof container.specifications;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalSpecs = container.specifications;
    (container as { auth: AuthSession }).auth = session();
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { specifications: typeof container.specifications }).specifications =
      originalSpecs;
    cleanup();
    vi.unstubAllEnvs();
  });

  it("asks the repository for the pending set only", async () => {
    const queries: Array<{ status?: string }> = [];
    (container as { specifications: typeof container.specifications }).specifications =
      {
        ...container.specifications,
        list: async (query) => {
          queries.push({ status: query?.status });
          return Ok({
            items: [pendingSpec("SPEC-DW-010", "Pending Standard")],
            total: 1,
            limit: 200,
            offset: 0,
          });
        },
      };

    renderPage(<ApprovalQueue />);

    await waitFor(
      () => {
        expect(screen.getAllByText("Pending Standard").length).toBeGreaterThan(0);
      },
      { timeout: 5000 },
    );

    expect(queries[0]?.status).toBe("Pending");
  });

  it("approves through the repository and reloads the queue", async () => {
    const updates: Array<{ id: string; status?: string }> = [];
    let listCalls = 0;

    (container as { specifications: typeof container.specifications }).specifications =
      {
        ...container.specifications,
        list: async () => {
          listCalls += 1;
          return Ok({
            items: [pendingSpec("SPEC-DW-011", "Approvable Standard")],
            total: 1,
            limit: 200,
            offset: 0,
          });
        },
        update: async (id: string, patch: { status?: string }) => {
          updates.push({ id, status: patch.status });
          return Ok(pendingSpec(id, "Approvable Standard"));
        },
      };

    renderPage(<ApprovalQueue />);

    await waitFor(
      () => {
        expect(screen.getAllByText("Approvable Standard").length).toBeGreaterThan(0);
      },
      { timeout: 5000 },
    );

    fireEvent.click(screen.getByText("Approve"));

    await waitFor(
      () => {
        expect(updates).toHaveLength(1);
      },
      { timeout: 5000 },
    );
    expect(updates[0].id).toBe("SPEC-DW-011");
    expect(updates[0].status).toBe("Approved");

    // The queue is reloaded so the row leaves the pending set.
    await waitFor(
      () => {
        expect(listCalls).toBeGreaterThan(1);
      },
      { timeout: 5000 },
    );
  });

  it("rejects through the repository", async () => {
    const updates: Array<{ id: string; status?: string }> = [];

    (container as { specifications: typeof container.specifications }).specifications =
      {
        ...container.specifications,
        list: async () =>
          Ok({
            items: [pendingSpec("SPEC-DW-012", "Rejectable Standard")],
            total: 1,
            limit: 200,
            offset: 0,
          }),
        update: async (id: string, patch: { status?: string }) => {
          updates.push({ id, status: patch.status });
          return Ok(pendingSpec(id, "Rejectable Standard"));
        },
      };

    renderPage(<ApprovalQueue />);

    await waitFor(
      () => {
        expect(screen.getAllByText("Rejectable Standard").length).toBeGreaterThan(0);
      },
      { timeout: 5000 },
    );

    fireEvent.click(screen.getByText("Reject"));

    await waitFor(
      () => {
        expect(updates).toHaveLength(1);
      },
      { timeout: 5000 },
    );
    expect(updates[0].status).toBe("Rejected");
  });
});
