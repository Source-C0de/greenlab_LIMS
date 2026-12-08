// =========================================================================
// useDuplicateWorkOrder — clone an existing work order (in any stage) into
// a fresh TE in `te_pending` stage.
//
// Now backed by the `WorkOrderRepository` port, so the same hook drives the
// mock store and the real backend. The clone is created by reading the source
// work order and creating a new one from it — the port has no "duplicate"
// operation, because the backend's create endpoint is the only way to make a
// work order.
//
// The permission scope is deliberately NARROWER than the other work-order
// hooks: duplication requires `client_requests.te_decide`, because it creates
// a request that bypasses the CSR's intake.
//
// The gate is SERVER-RESOLVED — the permission set comes from the backend's
// role × permission matrix, so a tenant-defined role granted the permission
// may duplicate, and a built-in role that was NOT granted it may not.
// =========================================================================

import { useCallback, useRef, useState } from "react";
import { useAppContext } from "@/presentation/providers/AppContext";
import { usePermissions } from "@/presentation/hooks/usePermissions";
import { container } from "@/infrastructure/di/container";

interface DuplicateWorkOrderResult {
  newId: string;
}

export function useDuplicateWorkOrder() {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  // The server-resolved permission set — the gate's only authority.
  const permissions = usePermissions();

  // `usePermissions` returns a fresh object on every render, so depending on
  // it directly would rebuild the callback on every render and defeat the
  // memoization the old `currentRole` dependency provided. This token is a
  // stable STRING that changes only when the resolved permission set does.
  const permissionToken = [...permissions.permissions].sort().join("|");

  const duplicate = useCallback(
    async (sourceId: string): Promise<DuplicateWorkOrderResult | null> => {
      setError(null);

      if (!permissions.has("client_requests.te_decide")) {
        setError(isRtl ? "غير مصرح" : "Not authorized");
        return null;
      }
      // Guard against double-click races.
      if (inFlight.current) return null;

      const source = await container.workOrders.get(sourceId);
      if (!source.ok) {
        setError(isRtl ? "التقييم غير موجود" : "Work order not found");
        return null;
      }

      inFlight.current = true;
      try {
        const wo = source.value;
        const created = await container.workOrders.create({
          clientId: wo.clientId,
          clientName: wo.clientName,
          sampleType: wo.sampleType,
          sampleName: wo.sampleName,
          description: wo.description,
          requestedBy: wo.requestedBy,
          aofNumber: wo.aofNumber,
          receivedVia: wo.receivedVia,
          // A duplicate is a fresh request — "now", not the original date.
          requestedAt: new Date().toISOString(),
          preparedByName: wo.preparedByName,
          preparedByPosition: wo.preparedByPosition,
          checkedByName: wo.checkedByName,
          checkedByPosition: wo.checkedByPosition,
          testRows: wo.testRows.map((r) => ({
            testRequired: r.testRequired,
            techniqueInstrument: r.techniqueInstrument,
            status: r.status,
            reference: r.reference,
            numberOfSamples: r.numberOfSamples,
            columnName: r.columnName,
            std: r.std,
            chemicalReagent: r.chemicalReagent,
            timeFrame: r.timeFrame,
          })),
        });

        if (!created.ok) {
          setError(created.error.message);
          return null;
        }

        // The clone goes straight to `te_pending`, mirroring the mock's
        // `cloneWorkOrder`. The transition endpoint is the ONLY way to move a
        // work order's stage — a direct stage assignment would bypass the
        // server's state machine and its audit trail.
        const moved = await container.workOrders.transition(created.value.id, {
          toStage: "te_pending",
          note: isRtl
            ? `نسخة من ${wo.id}`
            : `Duplicated from ${wo.id}`,
        });
        if (!moved.ok) {
          setError(moved.error.message);
          return null;
        }

        return { newId: created.value.id };
      } finally {
        inFlight.current = false;
      }
    },
    [permissionToken, isRtl],
  );

  return { duplicate, error };
}
