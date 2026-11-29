/**
 * Human-readable file sizes.
 *
 * The attachment list and the preview dialog both show a file's size, and
 * they must agree — so the formatting lives in one place rather than being
 * duplicated per component.
 */

/**
 * Format a byte count as e.g. "240 B" / "1.2 MB".
 *
 * The units are binary (1 KB = 1024 B) but spelled decimally, which is what
 * every file manager in the lab uses. `Intl.NumberFormat` with `style: "unit"`
 * does the unit selection and rounding natively.
 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  const units = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return new Intl.NumberFormat(undefined, {
    style: "unit",
    unit: units[unitIndex],
    unitDisplay: "narrow",
    maximumFractionDigits: value < 10 && unitIndex > 0 ? 1 : 0,
  }).format(value);
}
