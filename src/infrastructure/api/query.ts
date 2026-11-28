/**
 * Query-string building for the list endpoints.
 *
 * Every list route in the backend takes the same filter vocabulary — a
 * free-text `search`, a few optional string filters, a boolean `is_active`,
 * and the `limit`/`offset` window. The API clients each wrote their own
 * `buildQuery`, and the six copies had drifted apart (one trimmed `search`,
 * another did not; one indented differently). This module owns the shape
 * once.
 *
 * The param NAME equals the filter FIELD NAME on the wire, so the mapping
 * is the identity — except for `search`, which is trimmed (a whitespace-only
 * search must not become a filter that matches everything), and for the
 * pagination window, which is always emitted when present.
 */

/** A filter value that can go on the wire. */
type FilterValue = string | number | boolean | undefined;

/**
 * The filters every list endpoint shares.
 *
 * Concrete clients narrow this with their own extras (`stage`,
 * `date_from`, …) — they are all optional strings, so the shared builder
 * accepts them without knowing their names.
 */
export interface ListFilters {
  /** Free-text substring. Trimmed; a blank value is dropped. */
  search?: string;
  is_active?: boolean;
  limit?: number;
  offset?: number;
}

/**
 * Build a query string from a filter object.
 *
 * Returns `""` (not `"?"`) when there is nothing to send, so callers can
 * interpolate it directly: `` `/clients${buildQuery(filters)}` ``.
 *
 * Rules:
 *  - `undefined`, `null` and `""` are dropped;
 *  - a string that is only whitespace is dropped;
 *  - `false` and `0` ARE sent — they are meaningful values, not absences;
 *  - `limit`/`offset` are sent whenever they are numbers, including `0`.
 */
export function buildQuery<T extends object>(filters: T): string {
  const params = new URLSearchParams();

  for (const [key, raw] of Object.entries(filters)) {
    const value = raw as FilterValue;
    if (value === undefined || value === null) continue;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (!trimmed) continue;
      params.set(key, trimmed);
      continue;
    }
    params.set(key, String(value));
  }

  const qs = params.toString();
  return qs ? `?${qs}` : "";
}
