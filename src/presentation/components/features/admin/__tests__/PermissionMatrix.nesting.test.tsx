/**
 * @vitest-environment jsdom
 *
 * Tests for the NESTED rendering of the per-user menu override matrix.
 *
 * ── What this pins ─────────────────────────────────────────────────────────
 *
 * The matrix used to group the catalogue by `group` only and ignore
 * `parentKey`, so "Samples", "Samples List" and "Sample Receiving" appeared
 * as three unrelated rows. The nesting is what makes the independence
 * visible — and the independence is the point: an admin must be able to
 * DENY "Samples" for one user while GRANTING "Sample Receiving" for them.
 *
 * The override semantics are already per-key and independent
 * (`presentation/hooks/menuVisibility.ts` resolves each key on its own, and
 * so does the backend's `get_effective_menus()`), so the matrix must not
 * apply a parent's override to its children.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useCallback, useReducer } from "react";

import { UserOverrideMatrix } from "@/presentation/components/features/admin/PermissionMatrix";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";

// ── Harness ────────────────────────────────────────────────────────────────

/**
 * The overrides this matrix holds.
 *
 * The matrix is CONTROLLED — it renders `getOverride(userId, key)` and
 * calls `setOverride` — so the owner of the overrides must re-render when
 * they change. The real owner is the user-detail page, which keeps the
 * overrides in React state; this harness does the same, so a click is
 * visible on the next render.
 */
const overrides = new Map<string, "grant" | "deny">();

function renderMatrix() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  function Harness() {
    const [, bump] = useReducer((n: number) => n + 1, 0);

    const getOverride = useCallback(
      (_userId: string, key: string) => overrides.get(key) ?? null,
      [],
    );
    const setOverride = useCallback(
      (_userId: string, key: string, effect: "grant" | "deny" | null) => {
        if (effect === null) overrides.delete(key);
        else overrides.set(key, effect);
        bump();
      },
      [],
    );
    const clearForUser = useCallback(() => {
      overrides.clear();
      bump();
    }, []);

    return (
      <UserOverrideMatrix
        userId="U-1"
        getOverride={getOverride}
        setOverride={setOverride}
        clearForUser={clearForUser}
      />
    );
  }

  return render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Harness />
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );
}

/** The table row whose label cell reads exactly `label`. */
function rowByLabel(label: string): HTMLElement {
  const rows = Array.from(document.querySelectorAll<HTMLElement>("table tr"));
  const found = rows.find((r) => r.textContent?.includes(label));
  if (!found) {
    throw new Error(
      `No row labelled "${label}". Saw: ${rows
        .map((r) => r.querySelector("span")?.textContent?.trim())
        .filter(Boolean)
        .join(" | ")}`,
    );
  }
  return found;
}

/** The button with the given visible text inside a row. */
function buttonIn(row: HTMLElement, text: string): HTMLElement {
  const buttons = Array.from(row.querySelectorAll<HTMLElement>("button"));
  const found = buttons.find((b) => b.textContent?.trim() === text);
  if (!found) {
    throw new Error(
      `No button "${text}" in the row. Saw: ${buttons
        .map((b) => b.textContent?.trim())
        .join(" | ")}`,
    );
  }
  return found;
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("UserOverrideMatrix — nested parent and children", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    overrides.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it("renders a child row under its parent", async () => {
    renderMatrix();

    const parent = rowByLabel("Samples");
    const child = rowByLabel("Sample Receiving");

    // The child is rendered AFTER its parent and is INDENTED, so the
    // grouping is visible.
    expect(parent.compareDocumentPosition(child)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(child.querySelector(".ps-8")).not.toBeNull();
  });

  it("an explicit DENY on the parent does not deny the child", async () => {
    renderMatrix();

    const parent = rowByLabel("Samples");
    const child = rowByLabel("Sample Receiving");

    await act(async () => {
      buttonIn(parent, "Deny").click();
    });
    await act(async () => {
      buttonIn(child, "Grant").click();
    });

    // Both overrides stand — the parent's deny does not reach the child.
    expect(overrides.get("samples")).toBe("deny");
    expect(overrides.get("samples_receiving")).toBe("grant");
  });

  it("a parent left on Inherit does not change its children's state", async () => {
    renderMatrix();

    const parent = rowByLabel("Samples");
    const child = rowByLabel("Sample Receiving");

    await act(async () => {
      buttonIn(child, "Grant").click();
    });
    // Ticking the parent to Inherit is a no-op for the child.
    await act(async () => {
      buttonIn(parent, "Inherit").click();
    });

    expect(overrides.has("samples")).toBe(false);
    expect(overrides.get("samples_receiving")).toBe("grant");
  });

  it("shows each key's own override state", async () => {
    renderMatrix();

    const child = rowByLabel("Sample Receiving");
    await act(async () => {
      buttonIn(child, "Deny").click();
    });

    // The child's "Deny" button is the highlighted one.
    const deny = buttonIn(child, "Deny");
    expect(deny.className).toContain("bg-red-500/15");
  });
});
