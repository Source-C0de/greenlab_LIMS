/**
 * `usePaginatedList` — the shared list-fetching hook.
 *
 * WHY PLAIN `useState`/`useEffect` AND NOT TANSTACK QUERY: every hook in
 * `infrastructure/api/tanstack-queries.ts` is gated with
 * `enabled: isApiEnabled()`, which means in MOCK MODE they all resolve to
 * `data: undefined`. A list built on one of those hooks would render an empty
 * table whenever `VITE_USE_API` is unset — and the app is mock-first. The
 * specification list, the quotation list and the work-order list all solved
 * this the same way; this hook is that shape, extracted so the pages do not
 * each write their own copy.
 *
 * The adapter is chosen once, in `infrastructure/di/container.ts`. This hook
 * never asks whether the app is in API mode — the caller passes the already-
 * resolved repository's `list` function.
 *
 * `reload` is returned so a mutation (create/update/delete) can refresh the
 * list after it succeeds.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import type { Page, PageRequest } from "@/domain/shared/pagination";
import type { Result } from "@/domain/shared/result";

/**
 * The list is capped at 200 rows — the backend's `limit` ceiling. The list
 * tables (`DataTable`) are client-side only, so they search and page the rows
 * they were given; a lab with more rows than that would see a truncated
 * table.
 */
export const LIST_PAGE_LIMIT = 200;

/** The subset of a repository this hook needs. */
export interface ListRepository<T, Q> {
  list(query?: Q): Promise<Result<Page<T>>>;
}

export interface UsePaginatedListResult<T> {
  readonly items: readonly T[];
  /**
   * The server's total row count for the current query.
   *
   * NOT the same as `items.length`: the list is fetched with the 200-row
   * ceiling, so a lab with more rows than that would see
   * `items.length === 200` while `total` reports the real count. In mock mode
   * the two agree, because the mock adapter paginates in memory.
   */
  readonly total: number;
  readonly loading: boolean;
  /** The failure message, or `null` when the last load succeeded. */
  readonly error: string | null;
  /** Re-run the query. Call this after a create/update/delete. */
  readonly reload: () => Promise<void>;
}

/**
 * Fetch a page of `T` rows from `repository.list`.
 *
 * @param repository The repository whose `list` is called.
 * @param query      The filters. An inline object literal is fine — the hook
 *                   keys its effect on the query's CONTENTS, not its identity.
 * @param limit      The row ceiling. Defaults to {@link LIST_PAGE_LIMIT}.
 */
export function usePaginatedList<T, Q extends PageRequest>(
  repository: ListRepository<T, Q>,
  query: Q = {} as Q,
  limit: number = LIST_PAGE_LIMIT,
): UsePaginatedListResult<T> {
  const [items, setItems] = useState<readonly T[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * The query is held in state and spread into a dependency key, so a caller
   * that passes an inline object literal does not re-trigger the effect on
   * every render (the object identity changes, its contents do not).
   *
   * `JSON.stringify` DROPS `undefined` values, so an absent filter is
   * simply absent from the parsed object — it never becomes an empty string.
   * That matters: `status` is a closed union, and an empty string is not a
   * member of it. An adapter that tested `query.status !== undefined`
   * rather than truthiness would filter the list down to zero rows.
   */
  const queryKey = JSON.stringify(query);
  const [settledKey, setSettledKey] = useState<string>(queryKey);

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
      const result = await repository.list({
        limit,
        offset: 0,
        ...JSON.parse(queryKey),
      });
      // A newer load has superseded this one — drop the result.
      if (requestId !== requestIdRef.current) return;
      if (result.ok) {
        setItems(result.value.items);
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
  }, [repository, queryKey, limit]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // A changed query (a different search term or status filter) re-keys the
  // effect, which re-runs the load.
  if (queryKey !== settledKey) {
    setSettledKey(queryKey);
  }

  return { items, total, loading, error, reload };
}
