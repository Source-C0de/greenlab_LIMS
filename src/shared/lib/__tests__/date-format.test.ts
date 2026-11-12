/**
 * Tests for the locale-aware date formatter.
 *
 * Plain Vitest in the default `node` environment — no jsdom, no DOM
 * globals, and deliberately no `localStorage` (Node v26's experimental
 * `localStorage` shadows jsdom's and breaks every DOM test that touches it).
 */

import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime } from "@/shared/lib/date-format";

describe("formatDateTime", () => {
  it("renders an ISO timestamp as a readable date and time in English", () => {
    const out = formatDateTime("2026-11-11T09:21:33.127000Z", "en");
    // The time is rendered in the machine's local zone, so only the date
    // and the shape of the time are asserted.
    expect(out).toMatch(/^11 Nov 2026, \d{2}:\d{2}$/);
  });

  it("renders an ISO timestamp in Arabic with Arabic-Indic digits", () => {
    const out = formatDateTime("2026-11-11T09:21:33.127000Z", "ar");
    expect(out).toContain("نوفمبر");
    expect(out).toContain("٢٠٢٦");
    // Arabic-Indic digits, not Latin ones.
    expect(out).not.toMatch(/[0-9]/);
    // The Arabic comma separates the date from the time.
    expect(out).toContain("،");
  });

  it("uses the Latin comma in English", () => {
    const out = formatDateTime("2026-11-11T09:21:33.127000Z", "en");
    expect(out).toContain(", ");
    expect(out).not.toContain("،");
  });

  it("treats a date-only string as a local date, not UTC midnight", () => {
    // `new Date("2026-09-02")` parses as UTC midnight, which shows as the
    // previous day west of Greenwich. The formatter parses it by hand so the
    // day never shifts.
    expect(formatDate("2026-09-02", "en")).toBe("02 Sep 2026");
    expect(formatDate("2026-09-02", "ar")).toBe("٠٢ سبتمبر ٢٠٢٦");
  });

  it("does not roll a date-only value back a day", () => {
    const out = formatDateTime("2026-09-02", "en");
    expect(out).toMatch(/^02 Sep 2026/);
  });

  it("returns an em dash for a missing value", () => {
    expect(formatDateTime(null, "en")).toBe("—");
    expect(formatDateTime(undefined, "en")).toBe("—");
    expect(formatDateTime("", "en")).toBe("—");
    expect(formatDateTime(null, "ar")).toBe("—");
  });

  it("returns an em dash for an unreadable value instead of Invalid Date", () => {
    expect(formatDateTime("not-a-date", "en")).toBe("—");
    expect(formatDateTime("not-a-date", "ar")).toBe("—");
    expect(formatDate("not-a-date", "en")).toBe("—");
  });

  it("never renders the hour as 24", () => {
    // `hourCycle: "h23"` — not `hour12: false`, which would render midnight
    // as `24:00` in some ICU builds. Every hour of the day is checked
    // because the rendering is in the machine's local zone, so the UTC hour
    // of a fixture is not the hour that gets displayed.
    for (let hour = 0; hour < 24; hour += 1) {
      const iso = `2026-11-11T${String(hour).padStart(2, "0")}:30:00.000Z`;
      const out = formatDateTime(iso, "en");
      expect(out).toMatch(/, \d{2}:30$/);
      expect(out).not.toContain(", 24:");
    }
  });
});

describe("formatDate", () => {
  it("omits the time", () => {
    const out = formatDate("2026-11-11T09:21:33.127000Z", "en");
    expect(out).toMatch(/^11 Nov 2026$/);
    expect(out).not.toContain(":");
  });

  it("renders in Arabic with the Arabic month name", () => {
    const out = formatDate("2026-11-11T09:21:33.127000Z", "ar");
    expect(out).toContain("نوفمبر");
    expect(out).toContain("٢٠٢٦");
  });
});
