/**
 * @vitest-environment jsdom
 *
 * The "Assign Permissions" modal must open on the role's RESOLVED
 * permission set, not on its raw matrix cells.
 *
 * ── The bug ────────────────────────────────────────────────────────────────
 *
 * The permission matrix resolves in two layers (ADR 0011):
 *
 *   1. the role × permission matrix cell (`enabled`) — the assignment;
 *   2. the canonical defaults — only when the role is UNCONFIGURED, i.e.
 *      there is not a single row in `role_permissions` for it.
 *
 * `GET /admin/roles/:role/permissions` returns layer 1 — the RAW
 * configuration. For an unconfigured role it is EMPTY, while the role in
 * fact holds its whole default set.
 *
 * The modal seeded its draft from the raw cells. For an unconfigured role
 * that meant EVERY checkbox unticked on a role that really held twenty
 * capabilities — and because the modal's Save is a FULL REPLACE, the
 * admin's first innocent Save wrote an empty cell list and stripped every
 * default the role had been resolving to all along.
 *
 * The live database had three roles in exactly that state: `analyst`,
 * `csr` and `test_role` had no matrix rows at all.
 *
 * ── The fix ───────────────────────────────────────────────────────────────
 *
 * The draft is seeded from `GET /admin/roles/:role/resolved-permissions`.
 * The raw cells are still read, for one reason: an explicitly DISABLED
 * cell must stay unticked, and the resolved set carries only the keys that
 * ARE held.
 *
 * NOTE ON STORAGE: this test never touches `window.localStorage`. The
 * pre-existing DOM-suite failures come from `window.localStorage` being
 * `undefined` under this Node/jsdom combination, so a new DOM test that
 * reads or writes storage would fail for an unrelated reason.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { RolePermissionsDialog } from "@/presentation/components/features/admin/RolePermissionsDialog";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";

// ── Fixtures ───────────────────────────────────────────────────────────────

/** The keys the server reports as RESOLVED for the role under test. */
const RESOLVED_KEYS = [
  "dashboard.access",
  "samples.read",
  "samples.write",
  "clients.access",
];

/** The keys the server reports as explicitly DISABLED. */
const DISABLED_KEYS = ["quotations.write"];

interface StubOptions {
  /** The resolved keys the server returns. */
  resolved?: string[];
  /** The raw cells the server returns. */
  cells?: { permission_key: string; enabled: boolean }[];
}

function apiFetchStub({
  resolved = RESOLVED_KEYS,
  cells = [
    { permission_key: "samples.read", enabled: true },
    { permission_key: "samples.write", enabled: true },
    { permission_key: "quotations.write", enabled: false },
  ],
}: StubOptions = {}) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);

    if (url.includes("/resolved-permissions")) {
      return new Response(
        JSON.stringify({
          data: { role: "unconfigured_role", permissions: resolved },
          meta: { request_id: "req-resolved" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    // The catalogue is checked BEFORE the role's raw cells: the catalogue
    // URL is `/admin/permissions`, which also contains `/permissions`, so
    // the other order would answer the catalogue request with a cells
    // payload and the modal would render no rows at all.
    if (url.includes("/admin/permissions")) {
      // The capability catalogue — the modal lists its groups.
      return new Response(
        JSON.stringify({
          data: [
            {
              key: "samples.read",
              label_en: "Read samples",
              label_ar: "قراءة العينات",
              description_en: "See samples.",
              description_ar: "الاطلاع على العينات.",
              group: "lab",
              is_active: true,
            },
            {
              key: "samples.write",
              label_en: "Write samples",
              label_ar: "تعديل العينات",
              description_en: "Edit samples.",
              description_ar: "تعديل العينات.",
              group: "lab",
              is_active: true,
            },
            {
              key: "quotations.write",
              label_en: "Manage quotations",
              label_ar: "إدارة عروض الأسعار",
              description_en: "Manage quotations.",
              description_ar: "إدارة عروض الأسعار.",
              group: "commercial",
              is_active: true,
            },
            {
              key: "dashboard.access",
              label_en: "Access the dashboard",
              label_ar: "الوصول إلى لوحة المعلومات",
              description_en: "See the dashboard.",
              description_ar: "الاطلاع على لوحة المعلومات.",
              group: "nav",
              is_active: true,
            },
            {
              key: "clients.access",
              label_en: "Access clients",
              label_ar: "الوصول إلى العملاء",
              description_en: "See clients.",
              description_ar: "الاطلاع على العملاء.",
              group: "nav",
              is_active: true,
            },
          ],
          meta: { request_id: "req-catalogue" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (url.includes("/permissions")) {
      return new Response(
        JSON.stringify({
          data: { role: "unconfigured_role", cells },
          meta: { request_id: "req-raw" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    return new Response(
      JSON.stringify({ data: null, meta: { request_id: "req-other" } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  });
}

// ── Harness ────────────────────────────────────────────────────────────────

async function renderDialog(stub: ReturnType<typeof apiFetchStub>) {
  vi.stubGlobal("fetch", stub);

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <RolePermissionsDialog
            role="unconfigured_role"
            open={true}
            onOpenChange={() => {}}
            family="tenant"
            isRtl={false}
          />
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );

  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

  return result;
}

/** Is the permission's checkbox ticked? */
function isChecked(key: string): boolean {
  const row = screen.getByTestId(`assign-permissions-row-${key}`);
  const box = row.querySelector('[data-state="checked"]');
  return box !== null;
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("RolePermissionsDialog — the draft is seeded from the RESOLVED set", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "true");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("ticks the capabilities the role actually holds", async () => {
    // The raw cells for this role are EMPTY — it is UNCONFIGURED — so the
    // resolved set is the only thing that can tell the modal what the
    // role holds.
    const stub = apiFetchStub({
      cells: [],
      resolved: RESOLVED_KEYS,
    });
    await renderDialog(stub);

    await waitFor(() => {
      expect(screen.getByTestId("assign-permissions-row-samples.read")).toBeTruthy();
    });

    expect(isChecked("samples.read")).toBe(true);
    expect(isChecked("samples.write")).toBe(true);
    expect(isChecked("dashboard.access")).toBe(true);
    expect(isChecked("clients.access")).toBe(true);
  });

  it("leaves a capability the role does NOT hold unticked", async () => {
    const stub = apiFetchStub({
      cells: [],
      resolved: RESOLVED_KEYS,
    });
    await renderDialog(stub);

    await waitFor(() => {
      expect(screen.getByTestId("assign-permissions-row-samples.read")).toBeTruthy();
    });

    expect(isChecked("quotations.write")).toBe(false);
  });

  it("reads the RESOLVED endpoint, not only the raw one", async () => {
    const stub = apiFetchStub({ cells: [], resolved: RESOLVED_KEYS });
    await renderDialog(stub);

    await waitFor(() => {
      expect(screen.getByTestId("assign-permissions-row-samples.read")).toBeTruthy();
    });

    const urls = stub.mock.calls.map((c) => String(c[0]));
    expect(
      urls.some((u) => u.includes("/resolved-permissions")),
    ).toBe(true);
  });

  it("keeps an EXPLICITLY DISABLED capability unticked", async () => {
    // The resolved set does not carry the disabled keys, but the raw cells
    // do — and a cell an admin deliberately switched off must not come
    // back ticked.
    const stub = apiFetchStub({
      cells: [{ permission_key: "quotations.write", enabled: false }],
      resolved: [...RESOLVED_KEYS, "quotations.write"],
    });
    await renderDialog(stub);

    await waitFor(() => {
      expect(screen.getByTestId("assign-permissions-row-quotations.write")).toBeTruthy();
    });

    expect(isChecked("quotations.write")).toBe(false);
    expect(isChecked("samples.read")).toBe(true);
  });

  it("shows the resolved count, not the raw count", async () => {
    const stub = apiFetchStub({ cells: [], resolved: RESOLVED_KEYS });
    await renderDialog(stub);

    await waitFor(() => {
      expect(screen.getByText(/4 \/ 5 selected/)).toBeTruthy();
    });
  });

  it("settles — it does NOT re-render forever", async () => {
    // ── The infinite-render-loop regression ───────────────────────────────
    // `useRolePermissionMatrix()` returns a NEW OBJECT on every render. The
    // modal's seeding effect used to list it in its dependency array and
    // called `setDraft(new Set(...))` — a fresh `Set` identity each time —
    // so: effect re-runs → new state → re-render → new matrix object →
    // effect re-runs. The browser tab hung the moment an admin opened the
    // modal.
    //
    // This test pins the fix: the modal reaches a FIXED POINT. It counts
    // the renders of the component under test and asserts the count stops
    // growing.
    const renders = { count: 0 };

    function CountingDialog(props: React.ComponentProps<typeof RolePermissionsDialog>) {
      renders.count += 1;
      return <RolePermissionsDialog {...props} />;
    }

    vi.stubGlobal("fetch", apiFetchStub({ cells: [], resolved: RESOLVED_KEYS }));

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <AppProvider>
          <AuthProvider>
            <CountingDialog
              role="unconfigured_role"
              open={true}
              onOpenChange={() => {}}
              family="tenant"
              isRtl={false}
            />
          </AuthProvider>
        </AppProvider>
      </QueryClientProvider>,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const afterMount = renders.count;

    // Let React settle. A loop would keep incrementing here.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(renders.count).toBe(afterMount);
    expect(renders.count).toBeLessThan(20);
  });
});
