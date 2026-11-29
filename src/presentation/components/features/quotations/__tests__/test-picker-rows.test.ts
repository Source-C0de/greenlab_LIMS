/**
 * The quotation picker's catalogue rows — the mapping and the search.
 *
 * The search covers every field, `reference` included: the backend's own
 * `search` does not cover it, so the client has to match it itself.
 */

import { describe, it, expect } from "vitest";
import { testMasterData } from "@/infrastructure/mock/data/specifications";
import { mockToPickerRow, pickerRowMatches } from "@/presentation/components/features/quotations/test-picker-rows";

describe("test picker rows", () => {
  const rows = testMasterData.map(mockToPickerRow);

  it("maps the mock seeds", () => {
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]).toEqual({
      id: "TM-001",
      code: "TC-MB-001",
      name: "Salmonella Detection",
      parameter: "Salmonella spp",
      reference: "ISO 6579-1",
      specTag: "SPEC-DW-001",
      limitRange: "Absent",
    });
  });

  it("searches by test code", () => {
    expect(rows.filter(r => pickerRowMatches(r, "TC-MB-001"))).toHaveLength(1);
  });
  it("searches by test name", () => {
    expect(rows.filter(r => pickerRowMatches(r, "Salmonella"))).toHaveLength(1);
  });
  it("searches by method reference", () => {
    expect(rows.filter(r => pickerRowMatches(r, "ISO 6579-1"))).toHaveLength(1);
  });
  it("searches by parameter", () => {
    expect(rows.filter(r => pickerRowMatches(r, "E.coli"))).toHaveLength(1);
  });
  it("searches case-insensitively and matches nothing for junk", () => {
    expect(rows.filter(r => pickerRowMatches(r, "iso 6579"))).toHaveLength(1);
    expect(rows.filter(r => pickerRowMatches(r, "zzz"))).toHaveLength(0);
  });
  it("empty query matches everything", () => {
    expect(rows.filter(r => pickerRowMatches(r, ""))).toHaveLength(rows.length);
  });
});
