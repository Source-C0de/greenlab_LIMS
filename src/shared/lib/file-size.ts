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
 * every file manager in the lab uses.
 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`;
}
