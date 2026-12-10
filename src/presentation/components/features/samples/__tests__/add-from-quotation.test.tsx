/**
 * @vitest-environment jsdom
 *
 * The "Add Test from Quotation" dialog.
 *
 * ── What this pins ─────────────────────────────────────────────────────────
 *
 * 1. **ONLY ISSUED QUOTATIONS are offered.** A draft has no committed test
 *    list yet and a rejected quotation was sent back to the lab — neither is
 *    a source of committed work, so neither may be listed.
 *
 * 2. **THE ROWS CARRY REAL LIMITS.** This is the regression the feature
 *    exists to fix: copying a quotation's line items verbatim produced rows
 *    with `parameters: []`, which the sample's test-list table rendered as an
 *    empty `"—"` placeholder. The parameters are resolved from the TEST LIST
 *    CATALOGUE, so the emitted tests must carry them.
 *
 * 3. **AN UNRESOLVED LINE IS FLAGGED, not dropped.** The name is worth
 *    keeping; the missing limit must be VISIBLE.
 *
 * 4. **THE DIALOG IS BILINGUAL.**
 *
 * NOTE ON THE CATALOGUE: the dialog reads it through
 * `useTestListCatalogue()`, whose query is gated on `isApiEnabled()`. In
 * mock mode that query never fires and the dialog falls back to the mock
 * seed (`testMasterData`), so the tests below run against the MOCK
 * catalogue — the real one, with real limits.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useEffect, type ReactNode } from "react";

import { AddTestFromQuotationDialog } from "@/presentation/components/features/samples/AddTestFromQuotationDialog";
import { AppProvider, useAppContext } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { container } from "@/infrastructure/di/container";
import { Ok } from "@/domain/shared/result";
import type { Quotation, QuotationStatus } from "@/domain/quotation/model";
import type { Test } from "@/domain/sample/model";
import type { AuthSession } from "@/domain/identity/ports";
import type { TestListItem } from "@/infrastructure/api/clients/testListApi";
import { setTenantSession, userForRole } from "@/presentation/testing/sessionStub";

/**
 * The catalogue is stubbed at the HOOK boundary.
 *
 * `.env.local` sets `VITE_USE_API=true`, so the dialog takes its API branch
 * and reads the catalogue through `useTestListCatalogue()` — a TanStack query
 * that would hit the real backend from a test. The hook is stubbed with the
 * API-shaped rows built from the mock seed, so the resolution runs against
 * the SAME data in both modes.
 */
const { mockUseTestListCatalogue } = vi.hoisted(() => ({
  mockUseTestListCatalogue: vi.fn(),
}));

vi.mock("@/infrastructure/api/tanstack-queries", async () => {
  const actual = await vi.importActual<
    typeof import("@/infrastructure/api/tanstack-queries")
  >("@/infrastructure/api/tanstack-queries");
  return { ...actual, useTestListCatalogue: mockUseTestListCatalogue };
});

/**
 * The catalogue, in the API's flat shape.
 *
 * One record IS one parameter, and there is NO separate test-name column —
 * `apiToPickerRow` maps `parameter` to BOTH `name` and `parameter`. So the
 * API catalogue is matched by the ANALYTE name, or by the code when the
 * quotation line carries a `specCode`.
 */
const CATALOGUE: TestListItem[] = [
  {
    id: "GL-TL-001",
    code: "TC-MB-002",
    spec: "SPEC-DW-001",
    parameter: "E.coli",
    mu: null,
    reference: "Standard Methods 9222B",
    limit_value: "0",
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

/** A line item with just a name — the TE-seeded shape (no `specCode`). */
function namedLine(name: string, specCode?: string) {
  return {
    id: `LI-${name}`,
    source: "catalog" as const,
    specificationId: null,
    name,
    ...(specCode ? { specCode } : {}),
    quantity: 1,
    unitPrice: 0,
    lineTotal: 0,
  };
}

function quotation(
  id: string,
  status: QuotationStatus,
  clientId: string,
  lineNames: string[],
  specCode?: string,
): Quotation {
  return {
    id,
    clientId,
    clientSnapshot: { nameEn: clientId === "C001" ? "Al-Marai" : "Other Co" },
    lineItems: lineNames.map((n) => namedLine(n, specCode)),
    subtotal: 0,
    discountType: "percent",
    discountValue: 0,
    discountAmount: 0,
    vatRate: 0.15,
    vatAmount: 0,
    total: 0,
    status,
    issueDate: "2026-11-26",
    validUntil: "2026-12-26",
    createdAt: "2026-11-26",
    updatedAt: "2026-11-26",
    createdBy: "probe",
  };
}

describe("AddTestFromQuotationDialog", () => {
  let originalQuotations: typeof container.quotations;
  let originalAuth: typeof container.auth;

  beforeEach(() => {
    originalQuotations = container.quotations;
    originalAuth = container.auth;
    // `admin` holds `tests.write`, so the dialog's gate opens.
    setTenantSession(userForRole("admin"));
    originalAuth = container.auth;

    mockUseTestListCatalogue.mockReset();
    mockUseTestListCatalogue.mockReturnValue({
      data: CATALOGUE,
      isLoading: false,
      error: null,
    });
  });

  afterEach(() => {
    (container as { quotations: typeof container.quotations }).quotations =
      originalQuotations;
    (container as { auth: AuthSession }).auth = originalAuth;
    cleanup();
  });

  /** Point the quotation port at the given corpus. */
  function stubQuotations(items: Quotation[]) {
    (container as { quotations: typeof container.quotations }).quotations = {
      ...originalQuotations,
      list: async () =>
        Ok({ items, total: items.length, limit: 200, offset: 0 }),
    };
  }

  function renderDialog(
    onAdd: (tests: Test[]) => void,
    clientId = "C001",
  ) {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <AppProvider>
          <AuthProvider>
            <AddTestFromQuotationDialog
              isOpen
              onClose={() => {}}
              onAdd={onAdd}
              sampleId="DR-2024-0001"
              clientId={clientId}
            />
          </AuthProvider>
        </AppProvider>
      </QueryClientProvider>,
    );
  }

  it("lists only ISSUED quotations — a draft is absent", async () => {
    stubQuotations([
      quotation("QUO-2026-0001", "issued", "C001", ["Total Coliforms"]),
      quotation("QUO-2026-D0001", "draft", "C001", ["Moisture"]),
    ]);

    renderDialog(vi.fn());

    expect(await screen.findByText("QUO-2026-0001")).toBeTruthy();
    expect(screen.queryByText("QUO-2026-D0001")).toBeNull();
  });

  it("lists a REISSUED quotation and omits a rejected one", async () => {
    stubQuotations([
      quotation("QUO-2026-0002", "reissued", "C001", ["Total Coliforms"]),
      quotation("QUO-2026-0003", "rejected", "C001", ["Total Coliforms"]),
    ]);

    renderDialog(vi.fn());

    expect(await screen.findByText("QUO-2026-0002")).toBeTruthy();
    expect(screen.queryByText("QUO-2026-0003")).toBeNull();
  });

  it("lists the CLIENT-MATCHED quotation first", async () => {
    stubQuotations([
      quotation("QUO-2026-0009", "issued", "C999", ["Total Coliforms"]),
      quotation("QUO-2026-0001", "issued", "C001", ["Total Coliforms"]),
    ]);

    renderDialog(vi.fn(), "C001");

    await screen.findByText("QUO-2026-0001");
    const rows = screen
      .getAllByText(/QUO-2026-00\d\d/)
      .map((el) => el.textContent);
    expect(rows[0]).toBe("QUO-2026-0001");
  });

  it("previews the RESOLVED parameter rows with their limits", async () => {
    stubQuotations([
      quotation("QUO-2026-0001", "issued", "C001", ["E.coli"]),
    ]);

    renderDialog(vi.fn());

    fireEvent.click(await screen.findByText("QUO-2026-0001"));

    await waitFor(() => {
      expect(screen.getByText("Tests to add (1)")).toBeTruthy();
    });
    // The catalogue's parameter and its limit are both shown. The test name
    // and the parameter name are the same string here (the API catalogue has
    // no separate name column), so the parameter row is matched on its
    // limit instead.
    expect(screen.getAllByText("E.coli").length).toBeGreaterThan(0);
    expect(screen.getByText("≤ 0")).toBeTruthy();
  });

  it("emits tests whose parameters are POPULATED — the regression", async () => {
    stubQuotations([
      quotation("QUO-2026-0001", "issued", "C001", ["E.coli"]),
    ]);

    const onAdd = vi.fn();
    renderDialog(onAdd);

    fireEvent.click(await screen.findByText("QUO-2026-0001"));

    await waitFor(() => {
      expect(screen.getByText("Tests to add (1)")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Confirm Add/i }));

    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledTimes(1);
    });

    const tests = onAdd.mock.calls[0][0] as Test[];
    expect(tests).toHaveLength(1);
    // The whole point: the row is NOT an empty `"—"` placeholder.
    expect(tests[0].parameters).not.toHaveLength(0);
    expect(tests[0].parameters[0]).toMatchObject({
      name: "E.coli",
      max: 0,
      min: null,
      reference: "Standard Methods 9222B",
    });
    expect(tests[0].category).toBe("From Quotation");
  });

  it("resolves a line by its SPEC CODE when it carries one", async () => {
    stubQuotations([
      quotation("QUO-2026-0001", "issued", "C001", ["Total Coliforms"], "TC-MB-002"),
    ]);

    const onAdd = vi.fn();
    renderDialog(onAdd);

    fireEvent.click(await screen.findByText("QUO-2026-0001"));

    await waitFor(() => {
      expect(screen.getByText("Tests to add (1)")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Confirm Add/i }));

    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledTimes(1);
    });
    const tests = onAdd.mock.calls[0][0] as Test[];
    expect(tests[0].parameters).not.toHaveLength(0);
    expect(tests[0].parameters[0].max).toBe(0);
  });

  it("keeps an UNRESOLVED line and marks it as having no limits", async () => {
    stubQuotations([
      quotation("QUO-2026-0001", "issued", "C001", ["Some Unlisted Test"]),
    ]);

    const onAdd = vi.fn();
    renderDialog(onAdd);

    fireEvent.click(await screen.findByText("QUO-2026-0001"));

    await waitFor(() => {
      expect(screen.getByText("Tests to add (1)")).toBeTruthy();
    });
    // The gap is visible BEFORE confirming.
    expect(screen.getByText("No limits")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Confirm Add/i }));

    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledTimes(1);
    });
    const tests = onAdd.mock.calls[0][0] as Test[];
    expect(tests).toHaveLength(1);
    expect(tests[0].name).toBe("Some Unlisted Test");
    expect(tests[0].parameters).toHaveLength(0);
  });

  it("renders the ARABIC strings when the app language is Arabic", async () => {
    stubQuotations([
      quotation("QUO-2026-0001", "issued", "C001", ["Total Coliforms"]),
    ]);

    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <AppProvider>
          <AuthProvider>
            <ArabicToggle>
              <AddTestFromQuotationDialog
                isOpen
                onClose={() => {}}
                onAdd={() => {}}
                sampleId="DR-2024-0001"
                clientId="C001"
              />
            </ArabicToggle>
          </AuthProvider>
        </AppProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByText("إضافة اختبار من عرض السعر"),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /إلغاء/ })).toBeTruthy();
  });
});

/**
 * Flips the app language to Arabic on mount.
 *
 * The language lives in `AppContext`, so the provider's own `setLanguage` is
 * the only seam — there is no prop for it.
 */
function ArabicToggle({ children }: { children: ReactNode }) {
  const { setLanguage } = useAppContext();
  useEffect(() => {
    setLanguage("ar");
  }, [setLanguage]);
  return <>{children}</>;
}
