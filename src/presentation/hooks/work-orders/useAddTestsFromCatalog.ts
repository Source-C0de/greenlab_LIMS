// =========================================================================
// useAddTestsFromCatalog — append TestMaster rows to a work order.
// =========================================================================
// This hook appends: rows whose testRequired matches an existing row are
// skipped (treated as duplicates); new TestMasters become new
// WorkOrderTestRow entries via testMasterToRow().
//
// Used on the Technical Evaluation detail page, where the lab_manager adds
// the tests required for the request. Tests are authored in TE — the CSR
// creates the request without any.

import { useCallback, useState } from "react";
import { useAppContext } from "@/presentation/providers/AppContext";
import { container } from "@/infrastructure/di/container";
import type { WorkOrderRowDraft } from "@/domain/workOrder/model";
import type { TestMaster } from "@/infrastructure/mock/data/specifications";

const ALLOWED_ROLES = new Set(["receptionist", "lab_manager", "admin"]);

/** Convert one TestMaster into one work-order test-row draft. */
export function testMasterToRow(m: TestMaster): WorkOrderRowDraft {
  return {
    testRequired: m.testName,
    techniqueInstrument: m.methodType,
    status: "applicable",
    reference: m.methodReference,
    numberOfSamples: "Not specified",
    columnName: "Not needed",
    std: "Not needed",
    chemicalReagent: m.warehouseItems ?? "Not needed",
    timeFrame: "1 days",
  };
}

export interface AddFromCatalogResult {
  ok: boolean;
  addedCount: number;
  skippedCount: number;
  addedIds: string[];
  skippedNames: string[];
}

export function useAddTestsFromCatalog() {
  const { currentRole, language } = useAppContext();
  const isRtl = language === "ar";
  const [error, setError] = useState<string | null>(null);

  const addFromCatalog = useCallback(
    async (
      workOrderId: string,
      picked: TestMaster[],
    ): Promise<AddFromCatalogResult> => {
      setError(null);
      const failure: AddFromCatalogResult = {
        ok: false,
        addedCount: 0,
        skippedCount: 0,
        addedIds: [],
        skippedNames: [],
      };
      if (!ALLOWED_ROLES.has(currentRole)) {
        setError(isRtl ? "غير مصرح" : "Not authorized");
        return failure;
      }

      const existing = await container.workOrders.listTestRows(workOrderId);
      if (!existing.ok) {
        setError(existing.error.message);
        return failure;
      }

      const existingNames = new Set(
        existing.value.map((r) => r.testRequired),
      );
      const addedIds: string[] = [];
      const skippedNames: string[] = [];
      const newRows: WorkOrderRowDraft[] = [];

      for (const m of picked) {
        if (existingNames.has(m.testName)) {
          skippedNames.push(m.testName);
          continue;
        }
        newRows.push(testMasterToRow(m));
        existingNames.add(m.testName); // guard against dupes inside the same batch
      }

      for (const row of newRows) {
        const created = await container.workOrders.addTestRow(workOrderId, row);
        if (!created.ok) {
          setError(created.error.message);
          return failure;
        }
        addedIds.push(created.value.id);
      }

      return {
        ok: true,
        addedCount: newRows.length,
        skippedCount: skippedNames.length,
        addedIds,
        skippedNames,
      };
    },
    [currentRole, isRtl],
  );

  return { addFromCatalog, error };
}