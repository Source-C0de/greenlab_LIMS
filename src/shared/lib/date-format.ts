/**
 * Locale-aware date and time formatting.
 *
 * The raw values that come out of the API are ISO strings — `2026-11-11T09:21:33.127000Z`.
 * They are correct but unreadable, so every user-facing date goes through here.
 *
 * The format is the standard one in both languages:
 *
 *   EN → 11 Nov 2026, 09:21
 *   AR → ١١ نوفمبر ٢٠٢٦، ٠٩:٢١
 *
 * The Arabic form uses Arabic-Indic digits and the Arabic month name, so it
 * needs the `ar-SA` locale (`ar` alone yields Latin digits) and the Gregorian
 * calendar pinned (`ar-SA` may resolve to the Hijri calendar).
 */

import type { Language } from "@/shared/lib/types";

/**
 * The English locale.
 *
 * `en-AE` — day-first (`11 Nov 2026`, not the American `Nov 11, 2026`) with
 * consistent 3-letter month abbreviations. Plain `en-GB` has the same
 * ordering but abbreviates September as `Sept` while every other month is
 * three letters, which reads as a typo.
 */
const EN_LOCALE = "en-AE";

/**
 * `ar-SA` for the Arabic-Indic digits and the Arabic month name.
 * `-u-ca-gregory` pins the Gregorian calendar: `ar-SA` on its own may resolve
 * to the Hijri calendar and render `٢٠٢٦` as `١٤٤٨ هـ`.
 */
const AR_LOCALE = "ar-SA-u-ca-gregory";

/**
 * A bare `YYYY-MM-DD`.
 *
 * `new Date("2026-09-02")` parses as UTC midnight, which renders as the
 * *previous* day in any negative-UTC-offset zone (Riyadh is UTC+3, so it
 * renders as the same day there — but a browser in Europe or the Americas
 * shows the day before). A date-only string is a **local** date and is parsed
 * by hand.
 */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** The placeholder shown when a date is missing or unreadable. */
const EMPTY = "—";

/**
 * Parse a date value into a `Date`, or `null` when it cannot be read.
 *
 * Handles both shapes the app sees:
 *  - a full ISO timestamp (`2026-11-11T09:21:33.127000Z`), and
 *  - a bare calendar date (`2026-09-02`), which is treated as LOCAL.
 */
function parse(value: string): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (DATE_ONLY.test(trimmed)) {
    const [y, m, d] = trimmed.split("-").map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * The separator between the date and the time — the Arabic comma in Arabic.
 *
 * The date and the time are formatted with TWO formatters and joined here,
 * rather than one formatter covering both. A combined formatter inserts the
 * Arabic connector ` في ` ("in") between them, and the Latin comma `,` in
 * English, neither of which matches the target format.
 */
function separator(ar: boolean): string {
  return ar ? "، " : ", ";
}

/**
 * Format a date and time for the active language.
 *
 *   EN → `11 Nov 2026, 09:21`
 *   AR → `١١ نوفمبر ٢٠٢٦، ٠٩:٢١`
 *
 * Returns `—` when the value is missing or unreadable — never
 * `Invalid Date`.
 */
export function formatDateTime(
  value: string | null | undefined,
  language: Language,
): string {
  if (!value) return EMPTY;
  const date = parse(value);
  if (!date) return EMPTY;

  const ar = language === "ar";
  const locale = ar ? AR_LOCALE : EN_LOCALE;

  const dateFmt = new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: ar ? "long" : "short",
    year: "numeric",
  });
  const timeFmt = new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    // `h23` rather than `hour12: false` — the two are mutually exclusive
    // and `hour12` wins; `h23` never renders midnight as `24`.
    hourCycle: "h23",
  });

  return `${dateFmt.format(date)}${separator(ar)}${timeFmt.format(date)}`;
}

/**
 * Format the date part only, for the places that do not show a time.
 *
 *   EN → `11 Nov 2026`
 *   AR → `١١ نوفمبر ٢٠٢٦`
 */
export function formatDate(
  value: string | null | undefined,
  language: Language,
): string {
  if (!value) return EMPTY;
  const date = parse(value);
  if (!date) return EMPTY;

  const ar = language === "ar";
  const fmt = new Intl.DateTimeFormat(ar ? AR_LOCALE : EN_LOCALE, {
    day: "2-digit",
    month: ar ? "long" : "short",
    year: "numeric",
  });
  return fmt.format(date);
}

/**
 * Format a timestamp in a fixed, locale-independent shape.
 *
 *   `2026-11-11 09:21`
 *
 * This is NOT the display formatter — `formatDateTime` is. Use this where
 * the value is a *record* rather than prose: an audit trail whose entries
 * must line up in a fixed-width column, or a timestamp that is compared
 * rather than read.
 *
 * Latin digits regardless of the app's language, because the point of the
 * fixed shape is that it does not change with the reader.
 *
 * Returns `—` for a missing or unreadable value, like the other formatters
 * here — never `Invalid Date`.
 */
export function formatMachineDateTime(value: string | null | undefined): string {
  if (!value) return EMPTY;
  const date = parse(value);
  if (!date) return EMPTY;

  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    ` ${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/**
 * Today, as a bare `YYYY-MM-DD` calendar date in LOCAL time.
 *
 * `toISOString().split("T")[0]` — which is what this replaces — returns the
 * date in **UTC**, so in any negative-UTC-offset zone it yields *tomorrow's*
 * date, and a sample registered in the evening in Europe would be stamped
 * with the next day. This uses the local calendar date instead.
 */
export function todayDate(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
