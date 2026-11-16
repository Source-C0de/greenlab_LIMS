/**
 * `useSpecifications` — the one place the specification list is fetched.
 *
 * WHY THIS IS PLAIN `useState`/`useEffect` AND NOT TANSTACK QUERY: every hook
 * in `infrastructure/api/tanstack-queries.ts` is gated with
 * `enabled: isApiEnabled()` (`useHealth:121`, `useMe:148`,
 * `useTestParameters:240`, `useUsers:438`, `useClientRequests:799`), which
 * means in MOCK MODE they all resolve to `data: undefined`. A specification
 * list built on one of those hooks would render an empty table whenever
 * `VITE_USE_API` is unset — and the app is mock-first. The work-order list
 * page already solved this with plain state against
 * `container.workOrders.list(...)`; this hook is that same shape, extracted
 * so twelve consumers do not each write their own copy.
 *
 * The adapter is chosen once, in `infrastructure/di/container.ts`. This hook
 * never asks whether the app is in API mode.
 *
 * `reload` is returned so a mutation (create/update/delete) can refresh the
 * list after it succeeds.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { container } from "@/infrastructure/di/container";
import type { Specification } from "@/domain/specification/model";
import type { SpecificationQuery } from "@/domain/specification/ports";

/**
 * The list is capped at 200 rows — the backend's `limit` ceiling. The
 * specification table (`DataTable`) is client-side only, so it searches and
 * pages the rows it was given; a lab with more than 200 specifications would
 * see a truncated table. Same limitation the client-request list already has.
 */
export const SPECIFICATION_PAGE_LIMIT = 200;

export interface UseSpecificationsResult {
  readonly specs: readonly Specification[];
  /**
   * The server's total row count for the current query.
   *
   * NOT the same as `specs.length` in API mode: the list is fetched with the
   * 200-row ceiling, so a lab with more specifications than that would see
   * `specs.length === 200` while `total` reports the real count. In mock mode
   * the two agree, because the mock adapter paginates in memory.
   */
  readonly total: number;
  readonly loading: boolean;
  /** The failure message, or `null` when the last load succeeded. */
  readonly error: string | null;
  /** Re-run the query. Call this after a create/update/delete. */
  readonly reload: () => Promise<void>;
}

export function useSpecifications(
  query: SpecificationQuery = {},
): UseSpecificationsResult {
  const [specs, setSpecs] = useState<readonly Specification[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // The query is held in state and spread into a dependency key, so a caller
  // that passes an inline object literal does not re-trigger the effect on
  // every render (the object identity changes, its contents do not).
  //
  // `JSON.stringify` DROPS `undefined` values, so an absent filter is
  // simply absent from the parsed object — it never becomes an empty string.
  // That matters: `status` is a closed union, and an empty string is not a
  // member of it. An adapter that tested `query.status !== undefined`
  // rather than truthiness would filter the list down to zero rows.
  const [queryKey, setQueryKey] = useState<string>(() =>
    JSON.stringify({
      search: query.search,
      status: query.status,
    }),
  );

  /**
   * Request generation counter — the guard against a stale response.
   *
   * Two overlapping loads resolve in arbitrary order. Without a guard the
   * last one to SETTLE wins, not the last one to START: a slow request for
   * the old filter could land after a fast request for the new one and
   * overwrite fresh data with rows for a filter the user has already
   * changed. Each load takes a number; a load whose number is no longer the
   * current one has been superseded and must not touch the state.
   */
  const requestIdRef = useRef(0);

  const reload = useCallback(async (): Promise<void> => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await container.specifications.list({
        limit: SPECIFICATION_PAGE_LIMIT,
        offset: 0,
        ...JSON.parse(queryKey),
      });
      // A newer load has superseded this one — drop the result.
      if (requestId !== requestIdRef.current) return;
      if (result.ok) {
        setSpecs(result.value.items);
        setTotal(result.value.total);
      } else {
        setError(result.error.message);
      }
    } catch (err) {
      // A repository should not throw, but a defensive branch here keeps a
      // broken adapter from blanking the page.
      if (requestId !== requestIdRef.current) return;
      setError(
        err instanceof Error ? err.message : "Unexpected error loading data.",
      );
    } finally {
      // Only the newest load owns the loading flag — a superseded one must
      // not clear it while the current one is still in flight.
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [queryKey]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // A changed query (a different search term or status filter) re-keys the
  // effect, which re-runs the load.
  const nextKey = JSON.stringify({
    search: query.search,
    status: query.status,
  });
  if (nextKey !== queryKey) {
    setQueryKey(nextKey);
  }

  return { specs, total, loading, error, reload };
}
