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
import { usePermissions } from "@/presentation/hooks/usePermissions";
import { container } from "@/infrastructure/di/container";
import type { WorkOrder, WorkOrderStage } from "@/domain/workOrder/model";
import { TE_DECISION_STAGES } from "@/domain/workOrder/model";
import type { AdvanceWorkOrderInput, WorkOrderActor } from "./types";

/** Stages that require the technical-evaluation decision permission. */
const TE_STAGES = new Set<string>(TE_DECISION_STAGES);

export function useAdvanceWorkOrder() {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  // The gates are now SERVER-RESOLVED. The permission set comes from the
  // backend's role × permission matrix, so a tenant-defined role granted the
  // permission may act, and a built-in role that was NOT granted it may not.
  //
  // `client_requests.write` opens the transition route; the TE-decision
  // stages additionally require `client_requests.te_decide` — exactly what
  // the server enforces in `transition_work_order` (Rule 3, fed by the
  // router's `may_decide_te`). The old role check
  // (`currentRole === "receptionist"`) could only ever name the built-in
  // slugs, so a custom role holding `te_decide` was wrongly blocked.
  const permissions = usePermissions();

  // `usePermissions` returns a fresh object on every render, so depending on
  // it directly would rebuild the callback on every render and defeat the
  // memoization the old `currentRole` dependency provided. This token is a
  // stable STRING that changes only when the resolved permission set does.
  const permissionToken = [...permissions.permissions].sort().join("|");

  const advance = useCallback(
    async (
      input: AdvanceWorkOrderInput,
      actor?: WorkOrderActor,
    ): Promise<WorkOrder | null> => {
      setError(null);

      if (!permissions.has("client_requests.write")) {
        setError(isRtl ? "غير مصرح" : "Not authorized");
        return null;
      }
      // A TE approve/reject is a technical-authority act — it needs the
      // decision permission, not merely the write one.
      if (
        TE_STAGES.has(input.toStage) &&
        !permissions.has("client_requests.te_decide")
      ) {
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
    [permissionToken, isRtl],
  );

  return { advance, error };
}
