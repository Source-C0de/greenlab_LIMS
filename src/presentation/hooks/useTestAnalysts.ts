/**
 * Resolve a test's assigned analysts into display names.
 *
 * WHY THIS EXISTS
 * ---------------
 * `Test.assignedTo` is a **user-ID** — it is compared against a user id by
 * `useMySubmittedTests` (`test.assignedTo !== userId`) and by
 * `useApprovalQueue`. It was rendered RAW for a long time, so the UI showed
 * an opaque id (`A001`, and in API mode a UUID) where a person's name
 * belongs.
 *
 * A test may also carry `assignedAnalysts` — the full list, primary first.
 * That list is the SPA's own record: the backend's `tests.analyst_user_id`
 * is a single nullable FK, so it can hold only the primary.
 *
 * The resolution order is:
 *
 *   1. `test.assignedAnalysts` — the snapshot taken when the test was
 *      assigned. No round-trip, and it carries every analyst.
 *   2. the live staff directory — resolves a bare `assignedTo` id for tests
 *      that predate the snapshot field.
 *   3. the raw id — an unresolvable id stays VISIBLE rather than becoming
 *      "—", because a blank cell hides the fact that someone is assigned.
 */
import { useMemo } from "react";

import type { Test } from "@/domain/sample/model";
import { useAnalysts } from "@/presentation/hooks/useAnalysts";

export interface DisplayAnalyst {
  id: string;
  name: string;
  /** True when this analyst is the test's PRIMARY (the `assignedTo` one). */
  isPrimary: boolean;
}

/**
 * The analysts assigned to a test, as display records.
 *
 * Returns an empty list when the test has nobody assigned — the caller
 * decides how to render "unassigned".
 */
export function useTestAnalysts(test: Test | null | undefined): {
  analysts: readonly DisplayAnalyst[];
  /** A single line suitable for a compact cell. */
  summary: string;
} {
  const { analysts: directory } = useAnalysts();

  const resolved = useMemo<readonly DisplayAnalyst[]>(() => {
    if (!test) return [];

    const snapshot = test.assignedAnalysts ?? [];
    if (snapshot.length > 0) {
      return snapshot.map((a, index) => ({
        id: a.id,
        name: a.name,
        isPrimary: index === 0 || a.id === test.assignedTo,
      }));
    }

    // No snapshot — fall back to resolving the bare `assignedTo` id
    // against the live directory.
    if (!test.assignedTo) return [];
    const match = directory.find((a) => a.id === test.assignedTo);
    return [
      {
        id: test.assignedTo,
        name: match?.name ?? test.assignedTo,
        isPrimary: true,
      },
    ];
  }, [test, directory]);

  const summary = useMemo(() => {
    if (resolved.length === 0) return "";
    if (resolved.length === 1) return resolved[0].name;
    return `${resolved[0].name} +${resolved.length - 1}`;
  }, [resolved]);

  return { analysts: resolved, summary };
}
