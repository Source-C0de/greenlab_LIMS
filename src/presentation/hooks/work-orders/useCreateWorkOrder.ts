// =========================================================================
// useCreateWorkOrder — create a work order in `client_requested` stage.
// =========================================================================
// Backed by the `WorkOrderRepository` port, so the same hook drives the mock
// store and the real backend. The client-side role guard stays (it is UX,
// not security) — the server enforces the same rules and returns 403.

import { useCallback, useRef, useState } from "react";
import { useAppContext } from "@/presentation/providers/AppContext";
import { container } from "@/infrastructure/di/container";
import type { WorkOrder } from "@/domain/workOrder/model";
import type { CreateWorkOrderInput, WorkOrderActor } from "./types";

export function useCreateWorkOrder() {
  const { currentRole, language } = useAppContext();
  const isRtl = language === "ar";
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const create = useCallback(
    async (
      input: CreateWorkOrderInput,
      actor?: WorkOrderActor,
    ): Promise<WorkOrder | null> => {
      setError(null);

      // Source-of-truth role check: only receptionist / lab_manager / admin.
      const allowed = new Set(["receptionist", "lab_manager", "admin"]);
      if (!allowed.has(currentRole)) {
        setError(isRtl ? "غير مصرح" : "Not authorized");
        return null;
      }
      if (inFlight.current) return null;

      inFlight.current = true;
      try {
        const result = await container.workOrders.create({
          clientId: input.clientId,
          clientName: input.clientName ?? input.clientId ?? "",
          sampleType: input.sampleType,
          sampleName: input.sampleName,
          description: input.description,
          requestedBy: input.requestedBy,
          aofNumber: input.aofNumber,
          receivedVia: input.receivedVia,
          requestedAt: input.requestedAt,
          preparedByName: input.preparedByName,
          preparedByPosition: input.preparedByPosition,
          checkedByName: input.checkedByName,
          checkedByPosition: input.checkedByPosition,
          testRows: input.testRows,
          attachments: input.attachments,
        });

        if (!result.ok) {
          setError(result.error.message);
          return null;
        }

        // Read the created record back so the caller gets the full entity —
        // the create endpoint only returns an id, and the caller needs the
        // server-assigned code and stage.
        const created = await container.workOrders.get(result.value.id);
        if (!created.ok) {
          setError(created.error.message);
          return null;
        }
        return created.value;
      } finally {
        inFlight.current = false;
      }
    },
    [currentRole, isRtl],
  );

  return { create, error };
}
