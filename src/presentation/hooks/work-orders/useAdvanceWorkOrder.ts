// =========================================================================
// useAdvanceWorkOrder — move a work order to its next pipeline stage.
// =========================================================================
// Backed by the `WorkOrderRepository` port, so the same hook drives the mock
// store and the real backend.
//
// THE SERVER IS AUTHORITATIVE. The client-side role guard below is UX only:
// it hides a button the server would reject. A request that slips past the
// guard is still rejected server-side with 403 (an unauthorised
// technical-evaluation decision) or 400 (an illegal transition), and the
// adapter surfaces both as an error result.

import { useCallback, useRef, useState } from "react";
import { useAppContext } from "@/presentation/providers/AppContext";
import { container } from "@/infrastructure/di/container";
import type { WorkOrder, WorkOrderStage } from "@/domain/workOrder/model";
import { TE_DECISION_STAGES } from "@/domain/workOrder/model";
import type { AdvanceWorkOrderInput, WorkOrderActor } from "./types";

/** Roles allowed to advance a work order at any stage. */
const ALLOWED_ROLES = new Set(["receptionist", "lab_manager", "admin"]);

/** Stages that ONLY lab_manager / admin can transition into. */
const TE_STAGES = new Set<string>(TE_DECISION_STAGES);

export function useAdvanceWorkOrder() {
  const { currentRole, language } = useAppContext();
  const isRtl = language === "ar";
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const advance = useCallback(
    async (
      input: AdvanceWorkOrderInput,
      actor?: WorkOrderActor,
    ): Promise<WorkOrder | null> => {
      setError(null);

      if (!ALLOWED_ROLES.has(currentRole)) {
        setError(isRtl ? "غير مصرح" : "Not authorized");
        return null;
      }
      // TE-only transitions must be done by lab_manager / admin.
      if (TE_STAGES.has(input.toStage) && currentRole === "receptionist") {
        setError(isRtl ? "غير مصرح" : "Not authorized");
        return null;
      }
      if (inFlight.current) return null;

      inFlight.current = true;
      try {
        const result = await container.workOrders.transition(input.workOrderId, {
          toStage: input.toStage,
          note: input.note,
          rejectionReason: input.rejectionReason,
        });
        if (!result.ok) {
          setError(result.error.message);
          return null;
        }

        // Read the work order back so the caller sees the new stage and the
        // freshly appended history entry.
        const updated = await container.workOrders.get(input.workOrderId);
        if (!updated.ok) {
          setError(updated.error.message);
          return null;
        }
        return updated.value;
      } finally {
        inFlight.current = false;
      }
    },
    [currentRole, isRtl],
  );

  return { advance, error };
}
