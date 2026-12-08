/**
 * @vitest-environment jsdom
 *
 * A WITHDRAWN permission (`is_active = false`) must not be offered as a
 * grantable capability.
 *
 * ── The bug this pins ──────────────────────────────────────────────────────
 *
 * The permission catalogue carries an `is_active` flag. The backend seeded
 * it, returned it from `GET /admin/permissions` and shipped it to the SPA
 * as `isActive` — and the modal ignored it completely. Every catalogue
 * entry was rendered with a live, tickable checkbox.
 *
 * Two things were wrong with that:
 *
 *   1. An admin could tick a WITHDRAWN capability and save it. The server
 *      would not grant it (the resolver filters inactive keys out of the
 *      effective set), so the role would NOT hold it — the checkbox was
 *      a lie.
 *   2. The count in the footer ("N / M selected") counted withdrawn
 *      entries, so the number did not describe what the role would hold.
 *
 * The backend half of this fix is
 * `backend/app/domains/roles/permission_resolution.py` — the resolver
 * drops inactive keys. This file pins the UI half.
 *
 * NOTE ON STORAGE: this test never touches `window.localStorage`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { RolePermissionsDialog } from "@/presentation/components/features/admin/RolePermissionsDialog";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";

// ── Fixtures ───────────────────────────────────────────────────────────────

/** The catalogue the server returns. `quotations.write` is WITHDRAWN. */
const CATALOGUE = [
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
    key: "quotations.write",
    label_en: "Manage quotations",
    label_ar: "إدارة عروض الأسعار",
    description_en: "Manage quotations.",
    description_ar: "إدارة عروض الأسعار.",
    group: "commercial",
    // THE WITHDRAWN ONE.
    is_active: false,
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
];

/** The resolved set the server reports. */
const RESOLVED_KEYS = ["samples.read", "clients.access"];

function apiFetchStub({
  resolved = RESOLVED_KEYS,
  cells = [] as { permission_key: string; enabled: boolean }[],
}: {
  resolved?: string[];
  cells?: { permission_key: string; enabled: boolean }[];
} = {}) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);

    if (url.includes("/resolved-permissions")) {
      return new Response(
        JSON.stringify({
          data: { role: "a_role", permissions: resolved },
          meta: { request_id: "req-resolved" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    // The catalogue is checked BEFORE the role's raw cells: the catalogue
    // URL is `/admin/permissions`, which also contains `/permissions`.
    if (url.includes("/admin/permissions")) {
      return new Response(
        JSON.stringify({
          data: CATALOGUE,
          meta: { request_id: "req-catalogue" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (url.includes("/permissions")) {
      return new Response(
        JSON.stringify({
          data: { role: "a_role", cells },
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
            role="a_role"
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

/** Is the row for `key` rendered at all? */
function rowExists(key: string): boolean {
  return screen.queryByTestId(`assign-permissions-row-${key}`) !== null;
}

/** Is the permission's checkbox ticked? */
function isChecked(key: string): boolean {
  const row = screen.getByTestId(`assign-permissions-row-${key}`);
  return row.querySelector('[data-state="checked"]') !== null;
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("RolePermissionsDialog — a WITHDRAWN permission is not offered", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "true");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("does NOT list a withdrawn permission the role does not hold", async () => {
    const stub = apiFetchStub();
    await renderDialog(stub);

    await waitFor(() => {
      expect(screen.getByTestId("assign-permissions-row-samples.read")).toBeTruthy();
    });

    // The withdrawn capability is not on the list at all.
    expect(rowExists("quotations.write")).toBe(false);
  });

  it("still lists the ACTIVE permissions", async () => {
    const stub = apiFetchStub();
    await renderDialog(stub);

    await waitFor(() => {
      expect(screen.getByTestId("assign-permissions-row-samples.read")).toBeTruthy();
    });

    expect(rowExists("clients.access")).toBe(true);
    expect(isChecked("samples.read")).toBe(true);
  });

  it("counts only the ACTIVE permissions in the footer", async () => {
    // The catalogue carries three entries, one of them withdrawn, so the
    // denominator is the two live ones — not three.
    const stub = apiFetchStub();
    await renderDialog(stub);

    await waitFor(() => {
      expect(screen.getByText(/2 \/ 2 selected/)).toBeTruthy();
    });
  });

  it("still lists a withdrawn permission the role ALREADY holds, so it can be cleared", async () => {
    // Hiding it would strand the row: the role would keep holding a
    // capability the admin cannot see or remove. The row is shown, marked
    // as withdrawn, and its checkbox is disabled.
    const stub = apiFetchStub({
      resolved: ["samples.read", "clients.access", "quotations.write"],
    });
    await renderDialog(stub);

    await waitFor(() => {
      expect(
        screen.getByTestId("assign-permissions-row-quotations.write"),
      ).toBeTruthy();
    });

    expect(rowExists("quotations.write")).toBe(true);
    // It is NOT ticked — the server does not grant it, so the draft must
    // not claim the role holds it.
    expect(isChecked("quotations.write")).toBe(false);
  });

  it("marks the withdrawn row so the admin knows why it cannot be ticked", async () => {
    const stub = apiFetchStub({
      resolved: ["samples.read", "clients.access", "quotations.write"],
    });
    await renderDialog(stub);

    await waitFor(() => {
      expect(
        screen.getByTestId("assign-permissions-row-quotations.write"),
      ).toBeTruthy();
    });

    expect(screen.getByText("(withdrawn)")).toBeTruthy();
  });
});
