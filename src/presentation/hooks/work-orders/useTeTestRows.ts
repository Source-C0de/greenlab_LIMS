// =========================================================================
// useTeTestRows — load a Technical Evaluation's test rows on demand.
//
// The test rows CANNOT come off the TE list row: the backend's
// `WorkOrderOut` has no `test_rows`, so the list adapter seeds
// `testRows: []` for every row. They come from the test-rows route instead.
//
// Shared by `CreateQuotationFromTeDialog` and `AddTestFromTeDialog`.
// =========================================================================

import { useCallback, useRef, useState } from "react";
import { container } from "@/infrastructure/di/container";
import type { WorkOrder, WorkOrderTestRow } from "@/domain/workOrder/model";

export function useTeTestRows() {
  const [rows, setRows] = useState<WorkOrderTestRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Request generation counter — the guard against a stale response. Picking
  // TE-A and then TE-B fires two loads; without this guard the slower one
  // could land last and show TE-A's rows under TE-B's name.
  const requestIdRef = useRef(0);

  /** Clear the rows and invalidate any in-flight request. */
  const reset = useCallback(() => {
    requestIdRef.current++;
    setRows([]);
    setLoading(false);
    setError(null);
  }, []);

  /** Load the rows of the given TE. */
  const load = useCallback(async (wo: WorkOrder): Promise<void> => {
    const requestId = ++requestIdRef.current;
    setRows([]);
    setError(null);
    setLoading(true);
    try {
      const result = await container.workOrders.listTestRows(wo.id);
      // A newer pick superseded this one — drop the result.
      if (requestId !== requestIdRef.current) return;
      if (result.ok) {
        setRows(result.value);
      } else {
        setError(result.error.message);
      }
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      setError(
        err instanceof Error ? err.message : "Unexpected error loading tests.",
      );
    } finally {
      // Only the newest request owns the loading flag.
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, []);

  /** The non-empty `testRequired` values — the names the dialogs list. */
  const names = rows
    .map((r) => r.testRequired?.trim() ?? "")
    .filter(Boolean);

  return { rows, names, loading, error, load, reset };
}
