/**
 * `useSpecifications` — the one place the specification list is fetched.
 *
 * The fetching machinery (stale-response guard, query keying, error
 * handling) lives in `usePaginatedList`; this hook binds it to the
 * specification repository and names the result field the callers expect.
 */

import { container } from "@/infrastructure/di/container";
import type { Specification } from "@/domain/specification/model";
import type { SpecificationQuery } from "@/domain/specification/ports";
import {
  usePaginatedList,
  type UsePaginatedListResult,
} from "@/presentation/hooks/usePaginatedList";

/**
 * The list is capped at 200 rows — the backend's `limit` ceiling. The
 * specification table (`DataTable`) is client-side only, so it searches and
 * pages the rows it was given; a lab with more than 200 specifications would
 * see a truncated table. Same limitation the client-request list already has.
 */
export const SPECIFICATION_PAGE_LIMIT = 200;

interface UseSpecificationsResult extends UsePaginatedListResult<Specification> {
  readonly specs: readonly Specification[];
}

export function useSpecifications(
  query: SpecificationQuery = {},
): UseSpecificationsResult {
  const { items, total, loading, error, reload } = usePaginatedList<
    Specification,
    SpecificationQuery
  >(container.specifications, query, SPECIFICATION_PAGE_LIMIT);

  return { items, specs: items, total, loading, error, reload };
}
