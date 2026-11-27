/**
 * `useQuotations` — the one place the quotation list is fetched.
 *
 * The fetching machinery (stale-response guard, query keying, error
 * handling) lives in `usePaginatedList`; this hook binds it to the
 * quotation repository and names the result field the callers expect.
 */

import { container } from "@/infrastructure/di/container";
import type { Quotation } from "@/domain/quotation/model";
import type { QuotationQuery } from "@/domain/quotation/ports";
import {
  usePaginatedList,
  type UsePaginatedListResult,
} from "@/presentation/hooks/usePaginatedList";

/**
 * The list is capped at 200 rows — the backend's `limit` ceiling. The
 * quotation table (`DataTable`) is client-side only, so it searches and
 * pages the rows it was given; a lab with more than 200 quotations would
 * see a truncated table. Same limitation the specification list has.
 */
export const QUOTATION_PAGE_LIMIT = 200;

interface UseQuotationsResult extends UsePaginatedListResult<Quotation> {
  readonly quotations: readonly Quotation[];
}

export function useQuotations(
  query: QuotationQuery = {},
): UseQuotationsResult {
  const { items, total, loading, error, reload } = usePaginatedList<
    Quotation,
    QuotationQuery
  >(container.quotations, query, QUOTATION_PAGE_LIMIT);

  return { items, quotations: items, total, loading, error, reload };
}
