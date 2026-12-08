/**
 * @vitest-environment jsdom
 *
 * Regression test for the "New from TE" dialog showing an EMPTY test list.
 *
 * ── What is being pinned ─────────────────────────────────────────────────
 *
 * The dialog used to read the selected TE's tests off the LIST row:
 * `selectedTe.testRows`. In API mode that array is always empty, because the
 * backend's list route returns `WorkOrderOut` — which has no `test_rows`
 * field at all — so the adapter seeds `testRows: []` for every row. The
 * "Tests to add" list therefore rendered "No test names in this TE." and the
 * Confirm button was permanently disabled.
 *
 * The fix fetches the rows from the test-rows route when a TE is picked.
 * THIS FILE PINS THAT: the stubbed `list` below deliberately returns a work
 * order whose `testRows` is `[]` — the API-mode shape — so a regression to
 * reading the list row fails here rather than in production.
 *
 * ── Why the dialog is rendered inside an authenticated tree ───────────────
 *
 * The dialog's gate is now SERVER-RESOLVED: it asks
 * `usePermissions()` whether the signed-in user holds `quotations.write`,
 * replacing a hardcoded `["admin", "lab_manager"]` role allow-list. That
 * hook reads the session through `useAuth()`, so the tree needs an
 * `AuthProvider` — and the session must belong to a role that HOLDS the
 * permission, or the dialog renders its access-denied state and the tests
 * below can never reach the list.
 *
 * `admin` is the role used here because the old allow-list admitted it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { CreateQuotationFromTeDialog } from "@/presentation/components/features/quotations/CreateQuotationFromTeDialog";
import {
  AuthenticatedProviders,
  setTenantSession,
  userForRole,
} from "@/presentation/testing/sessionStub";
import { container } from "@/infrastructure/di/container";
import { Ok } from "@/domain/shared/result";
import type { WorkOrder, WorkOrderTestRow } from "@/domain/workOrder/model";
import type { Quotation } from "@/domain/quotation/model";

/** A listed TE — no `test_rows`, exactly like the backend's `WorkOrderOut`. */
function listedWorkOrder(): WorkOrder {
  return {
    id: "WO-TEST-1",
    clientId: "C001",
    clientName: "Probe Client",
    sampleType: "Food",
    sampleName: "Probe Sample",
    description: "quotation probe",
    requestedBy: "probe",
    aofNumber: "AOF-1",
    receivedVia: "email",
    requestedAt: "2026-01-01T00:00:00.000Z",
    stage: "te_approved",
    stageHistory: [],
    testRows: [],
    attachments: [],
    preparedByName: "Probe",
    preparedByPosition: "Technician",
    checkedByName: "",
    checkedByPosition: "",
    rejectionReason: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function testRow(id: string, testRequired: string): WorkOrderTestRow {
  return {
    id,
    testRequired,
    techniqueInstrument: "",
    status: "applicable",
    reference: "",
    numberOfSamples: "",
    columnName: "",
    std: "",
    chemicalReagent: "",
    timeFrame: "",
  };
}

describe("CreateQuotationFromTeDialog — the TE's tests come from the test-rows route", () => {
  let originalWorkOrders: typeof container.workOrders;
  let originalQuotations: typeof container.quotations;
  let originalAuth: typeof container.auth;

  beforeEach(() => {
    originalWorkOrders = container.workOrders;
    originalQuotations = container.quotations;
    originalAuth = container.auth;
    // `admin` holds `quotations.write`, so the dialog's gate opens.
    setTenantSession(userForRole("admin"));
    (container as { workOrders: typeof container.workOrders }).workOrders = {
      ...originalWorkOrders,
      // The list carries NO tests — the API-mode shape.
      list: async () =>
        Ok({
          items: [listedWorkOrder()],
          total: 1,
          limit: 200,
          offset: 0,
        }),
      listTestRows: async () =>
        Ok([
          testRow("R-1", "Moisture"),
          testRow("R-2", "Total Fat"),
          // A blank name must be filtered out of the list and the count.
          testRow("R-3", "   "),
        ]),
    };
    // The dialog loads the quotations in parallel with the TE list, to mark
    // the TEs that already have one.
    (container as { quotations: typeof container.quotations }).quotations = {
      ...originalQuotations,
      list: async () => Ok({ items: [], total: 0, limit: 200, offset: 0 }),
    };
  });

  afterEach(() => {
    (container as { workOrders: typeof container.workOrders }).workOrders =
      originalWorkOrders;
    (container as { quotations: typeof container.quotations }).quotations =
      originalQuotations;
    (container as { auth: typeof container.auth }).auth = originalAuth;
    cleanup();
  });

  function renderDialog() {
    return render(
      <AuthenticatedProviders>
        <CreateQuotationFromTeDialog
          isOpen
          onClose={() => {}}
          onPick={() => {}}
        />
      </AuthenticatedProviders>,
    );
  }

  it("lists the picked TE's tests instead of showing the empty state", async () => {
    renderDialog();

    fireEvent.click(await screen.findByText("WO-TEST-1"));

    await waitFor(() => {
      expect(screen.getByText("Moisture")).toBeTruthy();
    });
    expect(screen.getByText("Total Fat")).toBeTruthy();
    // The old failure mode.
    expect(screen.queryByText("No test names in this TE.")).toBeNull();
  });

  it("counts only the tests that have a name", async () => {
    renderDialog();

    fireEvent.click(await screen.findByText("WO-TEST-1"));

    await waitFor(() => {
      expect(screen.getByText("Tests to add (2)")).toBeTruthy();
    });
  });

  it("enables Confirm once the tests have loaded", async () => {
    renderDialog();

    fireEvent.click(await screen.findByText("WO-TEST-1"));

    await waitFor(() => {
      const confirm = screen.getByText("Confirm & Create").closest("button");
      expect(confirm).not.toBeNull();
      expect(confirm?.hasAttribute("disabled")).toBe(false);
    });
  });
});

/**
 * Regression test for the "New from TE" dialog DROPPING a TE that already
 * has a quotation.
 *
 * ── What is being pinned ─────────────────────────────────────────────────
 *
 * A TE that produced a quotation used to disappear from the "New from TE"
 * list. Issuing a quotation does NOT change the TE's stage (the backend's
 * `issue_quotation` never touches the work order), so the `te_approved`
 * filter still returns the row — the TE was vanishing because the dialog
 * had no notion of "already quoted" at all.
 *
 * The house rule (see `CSR_VISIBLE_WORK_ORDER_STAGES` in
 * `domain/workOrder/model.ts`): a row that silently disappears reads as
 * lost work. So the TE must STAY LISTED and be MARKED with a "Quoted"
 * badge — and the badge must not block picking it, because a lab may
 * legitimately re-quote the same TE.
 */
describe("CreateQuotationFromTeDialog — an already-quoted TE stays listed and is marked", () => {
  let originalWorkOrders: typeof container.workOrders;
  let originalQuotations: typeof container.quotations;
  let originalAuth: typeof container.auth;

  function quotationFor(workOrderId: string, id: string): Quotation {
    return {
      id,
      draftId: "uid-1",
      clientId: "C001",
      clientSnapshot: { nameEn: "Probe Client" },
      workOrderId,
      lineItems: [],
      subtotal: 0,
      discountType: "percent",
      discountValue: 0,
      discountAmount: 0,
      vatRate: 0.15,
      vatAmount: 0,
      total: 0,
      status: "issued",
      issueDate: "2026-01-01",
      validUntil: "2026-02-01",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      createdBy: "probe",
    };
  }

  beforeEach(() => {
    originalWorkOrders = container.workOrders;
    originalQuotations = container.quotations;
    originalAuth = container.auth;
    // `admin` holds `quotations.write`, so the dialog's gate opens.
    setTenantSession(userForRole("admin"));
    (container as { workOrders: typeof container.workOrders }).workOrders = {
      ...originalWorkOrders,
      list: async () =>
        Ok({
          items: [listedWorkOrder()],
          total: 1,
          limit: 200,
          offset: 0,
        }),
      listTestRows: async () => Ok([testRow("R-1", "Moisture")]),
    };
    (container as { quotations: typeof container.quotations }).quotations = {
      ...originalQuotations,
      list: async () =>
        Ok({
          items: [quotationFor("WO-TEST-1", "QUO-2026-0001")],
          total: 1,
          limit: 200,
          offset: 0,
        }),
    };
  });

  afterEach(() => {
    (container as { workOrders: typeof container.workOrders }).workOrders =
      originalWorkOrders;
    (container as { quotations: typeof container.quotations }).quotations =
      originalQuotations;
    (container as { auth: typeof container.auth }).auth = originalAuth;
    cleanup();
  });

  function renderDialog() {
    return render(
      <AuthenticatedProviders>
        <CreateQuotationFromTeDialog
          isOpen
          onClose={() => {}}
          onPick={() => {}}
        />
      </AuthenticatedProviders>,
    );
  }

  it("still lists the TE and marks it as quoted", async () => {
    renderDialog();

    // The TE is still there — the old failure mode was that it vanished.
    expect(await screen.findByText("WO-TEST-1")).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText("Quoted")).toBeTruthy();
    });
  });

  it("names the existing quotation in the badge tooltip", async () => {
    renderDialog();

    await waitFor(() => {
      expect(screen.getByText("Quoted")).toBeTruthy();
    });
    expect(screen.getByText("Quoted").getAttribute("title")).toBe(
      "QUO-2026-0001",
    );
  });

  it("does not block picking an already-quoted TE", async () => {
    renderDialog();

    fireEvent.click(await screen.findByText("WO-TEST-1"));

    // The row still opens the test-preview step.
    await waitFor(() => {
      expect(screen.getByText("Tests to add (1)")).toBeTruthy();
    });
  });
});
