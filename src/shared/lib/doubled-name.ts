// =========================================================================
// doubled-name — normalise a name that the catalogue stores TWICE.
//
// WHY THIS EXISTS
// ---------------
// The backend's test catalogue was seeded from `test_list.csv`, and three
// rows carry a corrupted `Test Name` cell in which the name appears twice,
// back to back, in ONE cell:
//
//   GL-TM-2968 → "Analysis of Hydroxy-methyl-furfural (HMF) in Honey" ×2
//   GL-TM-3068 → "Candid albicans" ×2
//   GL-TM-3259 → "name08082025" ×2
//
// The API returns that cell as the row's `parameter` field, and the SPA maps
// the single field to BOTH the test name and the parameter name — so the
// row printed the same text twice, separated by a "/".
//
// The durable fix is in the backend's seed data (a separate repository).
// This helper is the FRONTEND half: it normalises the string on its way to
// the screen, so rows ALREADY persisted in the database read correctly too.
//
// ── WHY THE HEURISTIC IS SO NARROW ────────────────────────────────────────
// It fires ONLY on an EXACT half-repeat: even length, and the first half
// byte-identical to the second half. That is the exact shape of the
// corruption, and nothing else.
//
// Measured over the whole catalogue (2079 name cells in `test_list.csv`),
// exactly 3 cells are exact half-repeats — and all 3 are the corruptions
// above. Zero false positives. The mock corpus contains none.
//
// The narrowness is deliberate: the helper must never GUESS. It has no way
// to know that "HMF" is the parameter's real name — the API exposes no
// `parameter_name` column — so it does not try. A clean, truthful name
// beats a plausible invention.
//
// When the API one day grows a real `parameter_name`, `testRowLabels()`
// picks the "Test / Parameter" form up with no further change.
// =========================================================================

/**
 * Collapse a name that is stored as an exact half-repeat.
 *
 * @param name The raw name as it came off the wire.
 * @returns The single copy when the name is doubled, otherwise the input
 *          unchanged.
 */
export function collapseDoubledName(name: string): string {
  if (!name) return name;

  const trimmed = name.trim();
  if (trimmed.length === 0) return trimmed;

  // An odd length cannot be two identical halves.
  if (trimmed.length % 2 !== 0) return trimmed;

  const half = trimmed.length / 2;
  const first = trimmed.slice(0, half);
  const second = trimmed.slice(half);

  return first === second ? first : trimmed;
}

/**
 * The two labels a test row displays.
 *
 * The API's per-parameter row carries ONE name field, which the SPA uses as
 * both the test name and the parameter name. When the two are the same
 * string there is nothing to separate, so the parameter label is `null` and
 * the row renders the name ONCE — with no trailing "/".
 */
export function testRowLabels(
  testName: string,
  parameterName: string,
): { test: string; parameter: string | null } {
  const test = collapseDoubledName(testName ?? "");
  const parameter = collapseDoubledName(parameterName ?? "");

  if (!parameter || parameter.toLowerCase() === test.toLowerCase()) {
    return { test, parameter: null };
  }

  return { test, parameter };
}
