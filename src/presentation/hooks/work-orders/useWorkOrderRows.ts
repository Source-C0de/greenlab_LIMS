// =========================================================================
// useWorkOrderRows — add / update / delete test rows on a work order.
// =========================================================================
// Now backed by the `WorkOrderRepository` port, so the same hook drives the
// mock store and the real backend. The client-side role guard stays (it is
// UX, not security) — the server enforces the same rules and returns 403.

import { useCallback, useRef, useState } from "react";
import { useAppContext } from "@/presentation/providers/AppContext";
import { usePermissions } from "@/presentation/hooks/usePermissions";
import { container } from "@/infrastructure/di/container";
import type { WorkOrderTestRow } from "@/domain/workOrder/model";
import type {
  AddTestRowInput,
  UpdateTestRowInput,
  DeleteTestRowInput,
  WorkOrderRowDraft,
} from "./types";

export function useWorkOrderRows() {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  // The gate is now SERVER-RESOLVED: `client_requests.write` is read from the
  // signed-in user's permission set, so a tenant-defined role granted the
  // permission may edit the technical-evaluation rows, and a built-in role
  // that was NOT granted it may not.
  const permissions = usePermissions();

  // `usePermissions` returns a fresh object on every render, so depending on
  // it directly would rebuild the callbacks on every render and defeat the
  // memoization the old `currentRole` dependency provided. This token is a
  // stable STRING that changes only when the resolved permission set does.
  const permissionToken = [...permissions.permissions].sort().join("|");

  const addRow = useCallback(
    async (input: AddTestRowInput): Promise<WorkOrderTestRow | null> => {
      setError(null);
      if (!permissions.has("client_requests.write")) {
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
    [permissionToken, isRtl],
  );

  const updateRow = useCallback(
    async (input: UpdateTestRowInput): Promise<WorkOrderTestRow | null> => {
      setError(null);
      if (!permissions.has("client_requests.write")) {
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
    [permissionToken, isRtl],
  );

  const deleteRow = useCallback(
    async (input: DeleteTestRowInput): Promise<boolean> => {
      setError(null);
      if (!permissions.has("client_requests.write")) {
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
    [permissionToken, isRtl],
  );

  return { addRow, updateRow, deleteRow, error };
}

export type { WorkOrderRowDraft };
