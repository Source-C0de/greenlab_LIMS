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
import { AppProvider } from "@/presentation/providers/AppContext";
import { container } from "@/infrastructure/di/container";
import { Ok } from "@/domain/shared/result";
import type { WorkOrder, WorkOrderTestRow } from "@/domain/workOrder/model";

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

  beforeEach(() => {
    originalWorkOrders = container.workOrders;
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
  });

  afterEach(() => {
    (container as { workOrders: typeof container.workOrders }).workOrders =
      originalWorkOrders;
    cleanup();
  });

  function renderDialog() {
    return render(
      <AppProvider>
        <CreateQuotationFromTeDialog
          isOpen
          onClose={() => {}}
          onPick={() => {}}
        />
      </AppProvider>,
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
