/**
 * Sample ID generation utility.
 *
 * Format: <PREFIX>-<YYYY>-<NNNN>
 *   PREFIX is the 2-4 letter code for the sample type (see SAMPLE_TYPE_PREFIXES).
 *   YYYY  is the 4-digit year the sample was received.
 *   NNNN  is the 4-digit serial, scoped per-category per-year.
 *
 * The format matches the backend's house style (`QUO-2026-0001`) and the
 * catalogue prefixes (`GL-P-`, `GL-TM-`).
 *
 * Keep SAMPLE_TYPE_PREFIXES in sync with the backend's seeded sample types
 * (`backend/app/db/seed.py` → `DEFAULT_SAMPLE_TYPES`) and with
 * `src/infrastructure/mock/data/sampleTypes.ts`.
 */

/**
 * Maps human-readable sample type names to their ID prefixes.
 *
 * The eight types are the backend's catalogue: the frontend's `Environmental`
 * retired in favour of `Soil` + `Air`, and the backend gained `Cosmetics`,
 * `Drugs` and `Proficiency test`.
 */
export const SAMPLE_TYPE_PREFIXES: Record<string, string> = {
  Water: "WT",
  Soil: "SO",
  Food: "FD",
  Air: "AI",
  Cosmetics: "CO",
  Drugs: "DR",
  Other: "MISC",
  "Proficiency test": "PT",
};

/** Default prefix when the sample type isn't recognized. */
const UNKNOWN_PREFIX = "MISC";

/** Minimal shape required to count existing samples. */
interface SampleForId {
  id: string;
  sampleType: string;
  /** ISO yyyy-mm-dd — only the year portion is read. */
  receivedDate: string;
}

/**
 * Mints the next sample ID for a given type.
 *
 * Counter is per-category per-year: scans `existingSamples` for IDs matching
 * `<prefix>-<year>-…`, takes the max serial, returns `max + 1`.
 *
 * Year rollover resets the counter automatically. Unknown types fall back to
 * the MISC prefix so a sample can still be created.
 *
 * NOTE: this scan frees a number when its sample is deleted, which is why
 * the RECEIVING desk does not use it — that path mints server-side, from a
 * persistent counter. This helper remains for the lab workflow's own ids.
 */
export function generateSampleId(
  sampleType: string,
  existingSamples: ReadonlyArray<SampleForId>,
): string {
  const year = new Date().getFullYear();
  const prefix = resolvePrefix(sampleType);
  const serial = nextSerial(prefix, year, existingSamples);
  return `${prefix}-${year}-${String(serial).padStart(4, "0")}`;
}

/** Case-insensitive prefix lookup with MISC fallback. */
export function resolvePrefix(sampleType: string): string {
  const normalized = sampleType.trim().toLowerCase();
  for (const [key, prefix] of Object.entries(SAMPLE_TYPE_PREFIXES)) {
    if (key.toLowerCase() === normalized) return prefix;
  }
  return UNKNOWN_PREFIX;
}

/** Returns max+1 serial for `prefix/year`; returns 1 when none exist. */
function nextSerial(
  prefix: string,
  year: number,
  existingSamples: ReadonlyArray<SampleForId>,
): number {
  const yearStr = String(year);
  const prefixWithSep = `${prefix}-`;
  let max = 0;
  for (const s of existingSamples) {
    if (!s.id.startsWith(prefixWithSep)) continue;
    const parts = s.id.split("-");
    if (parts.length !== 3) continue;
    if (parts[1] !== yearStr) continue;
    const n = Number.parseInt(parts[2], 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return max + 1;
}
