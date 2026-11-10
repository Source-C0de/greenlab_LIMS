// =========================================================================
// useWorkOrderRows — add / update / delete test rows on a work order.
// =========================================================================
// Now backed by the `WorkOrderRepository` port, so the same hook drives the
// mock store and the real backend. The client-side role guard stays (it is
// UX, not security) — the server enforces the same rules and returns 403.

import { useCallback, useRef, useState } from "react";
import { useAppContext } from "@/presentation/providers/AppContext";
import { container } from "@/infrastructure/di/container";
import type { WorkOrderTestRow } from "@/domain/workOrder/model";
import type {
  AddTestRowInput,
  UpdateTestRowInput,
  DeleteTestRowInput,
  WorkOrderRowDraft,
} from "./types";

const ALLOWED_ROLES = new Set(["receptionist", "lab_manager", "admin"]);

export function useWorkOrderRows() {
  const { currentRole, language } = useAppContext();
  const isRtl = language === "ar";
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const addRow = useCallback(
    async (input: AddTestRowInput): Promise<WorkOrderTestRow | null> => {
      setError(null);
      if (!ALLOWED_ROLES.has(currentRole)) {
        setError(isRtl ? "غير مصرح" : "Not authorized");
        return null;
      }
      if (inFlight.current) return null;

      inFlight.current = true;
      try {
        const result = await container.workOrders.addTestRow(
          input.workOrderId,
          input.row,
        );
        if (!result.ok) {
          setError(result.error.message);
          return null;
        }
        return result.value;
      } finally {
        inFlight.current = false;
      }
    },
    [currentRole, isRtl],
  );

  const updateRow = useCallback(
    async (input: UpdateTestRowInput): Promise<WorkOrderTestRow | null> => {
      setError(null);
      if (!ALLOWED_ROLES.has(currentRole)) {
        setError(isRtl ? "غير مصرح" : "Not authorized");
        return null;
      }
      if (inFlight.current) return null;

      inFlight.current = true;
      try {
        const result = await container.workOrders.updateTestRow(
          input.workOrderId,
          input.rowId,
          input.row,
        );
        if (!result.ok) {
          setError(result.error.message);
          return null;
        }
        return result.value;
      } finally {
        inFlight.current = false;
      }
    },
    [currentRole, isRtl],
  );

  const deleteRow = useCallback(
    async (input: DeleteTestRowInput): Promise<boolean> => {
      setError(null);
      if (!ALLOWED_ROLES.has(currentRole)) {
        setError(isRtl ? "غير مصرح" : "Not authorized");
        return false;
      }
      if (inFlight.current) return false;

      inFlight.current = true;
      try {
        const result = await container.workOrders.removeTestRow(
          input.workOrderId,
          input.rowId,
        );
        if (!result.ok) {
          setError(result.error.message);
          return false;
        }
        return true;
      } finally {
        inFlight.current = false;
      }
    },
    [currentRole, isRtl],
  );

  return { addRow, updateRow, deleteRow, error };
}

export type { WorkOrderRowDraft };
