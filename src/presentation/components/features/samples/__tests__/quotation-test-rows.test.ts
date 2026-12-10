/**
 * `resolveQuotationTests` — turning a quotation's line items into the test
 * rows a sample shows.
 *
 * WHAT THIS GUARDS
 *
 * 1. The catalogue LOOKUP, in its three tiers: `specCode` (a quotation built
 *    through the "Add from catalog" picker), then `name` (a TE-seeded
 *    quotation, which carries no `specCode` at all), then `parameter` (the
 *    API catalogue, where the parameter doubles as the name).
 *
 * 2. The PARAMETERS. A quotation's line item is a flat name plus money, so
 *    the limits have to come from the catalogue — that is the whole point of
 *    the feature. A row that resolves must carry its limit, its reference and
 *    its method.
 *
 * 3. The UNRESOLVED row. A line the catalogue knows nothing about is still
 *    added — the name is worth keeping — but it is FLAGGED, so the missing
 *    limit is visible instead of assumed away.
 *
 * 4. The LIMIT SPLIT, which decides whether a row shows a bound ("≤ 0") or a
 *    textual target ("Absent").
 *
 * Node environment on purpose: these are pure functions, and the jsdom
 * `localStorage` failures are a known Node v26 issue in this repo.
 */

import { describe, expect, it } from "vitest";
import {
  apiToCatalogueEntry,
  inferLimitType,
  mockToCatalogueEntry,
  parseLimit,
  resolveQuotationTests,
  type CatalogueEntry,
} from "@/presentation/components/features/samples/quotation-test-rows";
import type { Quotation } from "@/domain/quotation/model";

/**
 * A mock catalogue entry — the shape a `TestMaster` produces.
 *
 * `TC-MB-002` / "Total Coliforms" / parameter "E.coli", limit "0" (Max Only),
 * reference "Standard Methods 9222B" — the corpus's real `TM-002`.
 */
function mockEntry(overrides: Partial<CatalogueEntry> = {}): CatalogueEntry {
  return {
    row: {
      id: "TM-002",
      code: "TC-MB-002",
      name: "Total Coliforms",
      parameter: "E.coli",
      reference: "Standard Methods 9222B",
      specTag: "SPEC-DW-001",
      limitRange: "0",
    },
    parameters: [
      {
        name: "E.coli",
        limitRange: "0",
        limitType: "Max Only",
        methodReference: "Standard Methods 9222B",
        unit: "",
        mu: "",
      },
    ],
    methodType: "Membrane Filtration",
    ...overrides,
  };
}

/** A quotation with the given line items. */
function quotation(lineItems: Quotation["lineItems"]): Quotation {
  return {
    id: "QUO-2026-0001",
    clientId: "C001",
    clientSnapshot: { nameEn: "Al-Marai Company" },
    lineItems,
    subtotal: 0,
    discountType: "percent",
    discountValue: 0,
    discountAmount: 0,
    vatRate: 0.15,
    vatAmount: 0,
    total: 0,
    status: "issued",
    issueDate: "2026-11-26",
    validUntil: "2026-12-26",
    createdAt: "2026-11-26",
    updatedAt: "2026-11-26",
    createdBy: "b.almansouri",
  };
}

/** A line item with just a name — the TE-seeded shape. */
function namedLine(name: string, specCode?: string) {
  return {
    id: `LI-${name}`,
    source: "catalog" as const,
    specificationId: null,
    name,
    ...(specCode ? { specCode } : {}),
    quantity: 1,
    unitPrice: 0,
    lineTotal: 0,
  };
}

const NOW = "2026-11-26T10:00:00.000Z";

describe("resolveQuotationTests", () => {
  it("resolves a line item by its specCode", () => {
    const [resolved] = resolveQuotationTests(
      quotation([namedLine("Total Coliforms", "TC-MB-002")]),
      [mockEntry()],
      "DR-2024-0001",
      NOW,
    );

    expect(resolved.unresolved).toBe(false);
    expect(resolved.test.parameters).toHaveLength(1);
    expect(resolved.test.parameters[0].name).toBe("E.coli");
    expect(resolved.test.parameters[0].reference).toBe(
      "Standard Methods 9222B",
    );
  });

  it("resolves a line item by its NAME when it carries no specCode", () => {
    // This is the TE-seeded shape: `new.tsx:351-368` sets no `specCode`, so
    // the name is the only handle there is.
    const [resolved] = resolveQuotationTests(
      quotation([namedLine("Total Coliforms")]),
      [mockEntry()],
      "DR-2024-0001",
      NOW,
    );

    expect(resolved.unresolved).toBe(false);
    expect(resolved.test.parameters[0].name).toBe("E.coli");
  });

  it("matches the NAME case-insensitively and ignores surrounding space", () => {
    const [resolved] = resolveQuotationTests(
      quotation([namedLine("  total coliforms  ")]),
      [mockEntry()],
      "DR-2024-0001",
      NOW,
    );

    expect(resolved.unresolved).toBe(false);
  });

  it("falls back to the catalogue's PARAMETER when the name does not match", () => {
    // The API catalogue maps `parameter` to BOTH the name and the parameter
    // (`apiToPickerRow`), so a line named after the analyte still matches.
    const entry = mockEntry({
      row: {
        id: "GL-TL-001",
        code: "GL-TL-001",
        name: "Microbiological Count",
        parameter: "E.coli",
        reference: "ISO 6579-1",
        specTag: "WATER",
        limitRange: "Absent",
      },
    });

    const [resolved] = resolveQuotationTests(
      quotation([namedLine("E.coli")]),
      [entry],
      "DR-2024-0001",
      NOW,
    );

    expect(resolved.unresolved).toBe(false);
  });

  it("KEEPS an unmatched line and flags it", () => {
    // The name is worth keeping even when the catalogue has no entry — but
    // the missing limit must be visible, not silently absent.
    const [resolved] = resolveQuotationTests(
      quotation([namedLine("Some Unlisted Test")]),
      [mockEntry()],
      "DR-2024-0001",
      NOW,
    );

    expect(resolved.unresolved).toBe(true);
    expect(resolved.test.name).toBe("Some Unlisted Test");
    expect(resolved.test.parameters).toHaveLength(0);
  });

  it("builds a row that fits the Test contract", () => {
    const [resolved] = resolveQuotationTests(
      quotation([namedLine("Total Coliforms")]),
      [mockEntry()],
      "DR-2024-0001",
      NOW,
    );

    const { test } = resolved;
    expect(test.sampleId).toBe("DR-2024-0001");
    expect(test.category).toBe("From Quotation");
    expect(test.reviewStatus).toBe("draft");
    expect(test.assignedTo).toBeNull();
    expect(test.approvals).toEqual({
      lab_supervisor: null,
      tech_manager: null,
      qa: null,
    });
    expect(test.createdAt).toBe(NOW);
    expect(test.updatedAt).toBe(NOW);
    expect(test.id).toBeTruthy();
  });

  it("starts every parameter pending and empty, for the analyst to fill in", () => {
    const [resolved] = resolveQuotationTests(
      quotation([namedLine("Total Coliforms")]),
      [mockEntry()],
      "DR-2024-0001",
      NOW,
    );

    const p = resolved.test.parameters[0];
    expect(p.status).toBe("pending");
    expect(p.value).toBe("");
  });

  it("produces one row per line item", () => {
    const resolved = resolveQuotationTests(
      quotation([
        namedLine("Total Coliforms"),
        namedLine("Some Unlisted Test"),
      ]),
      [mockEntry()],
      "DR-2024-0001",
      NOW,
    );

    expect(resolved).toHaveLength(2);
    expect(resolved.map((r) => r.unresolved)).toEqual([false, true]);
  });

  it("gives each row a DISTINCT id", () => {
    const resolved = resolveQuotationTests(
      quotation([namedLine("Total Coliforms"), namedLine("Total Coliforms")]),
      [mockEntry()],
      "DR-2024-0001",
      NOW,
    );

    expect(resolved[0].test.id).not.toBe(resolved[1].test.id);
  });
});

describe("parseLimit", () => {
  it("splits a range into both bounds", () => {
    expect(parseLimit("6.5 - 8.5", "min")).toBe(6.5);
    expect(parseLimit("6.5 - 8.5", "max")).toBe(8.5);
  });

  it("reads a single number as the bound it is", () => {
    // `parseLimit` is side-agnostic — it reads the number out of the string.
    // WHICH side the number belongs to is decided by the LIMIT TYPE, so
    // that the "min" of a "Max Only" limit stays null.
    expect(parseLimit("0", "max")).toBe(0);
    expect(parseLimit("0", "min")).toBe(0);
  });

  it("yields no bound for a textual limit", () => {
    expect(parseLimit("Absent", "min")).toBeNull();
    expect(parseLimit("Absent", "max")).toBeNull();
  });

  it("yields no bound for an empty limit", () => {
    expect(parseLimit("", "min")).toBeNull();
  });
});

describe("inferLimitType", () => {
  it("reads two numbers as a Range", () => {
    expect(inferLimitType("6.5 - 8.5")).toBe("Range");
  });

  it("reads one number as Max Only", () => {
    expect(inferLimitType("0")).toBe("Max Only");
  });

  it("reads text as Pass / Fail", () => {
    expect(inferLimitType("Absent")).toBe("Pass / Fail");
  });
});

describe("the limit reaches the parameter", () => {
  it("puts a Range limit into min and max", () => {
    const entry = mockEntry({
      row: {
        id: "TM-003",
        code: "TC-CH-003",
        name: "pH Measurement",
        parameter: "pH",
        reference: "APHA 4500-H+",
        specTag: "SPEC-W-002",
        limitRange: "6.5 - 8.5",
      },
      parameters: [
        {
          name: "pH",
          limitRange: "6.5 - 8.5",
          limitType: "Range",
          methodReference: "APHA 4500-H+",
          unit: "pH",
          mu: "",
        },
      ],
    });

    const [resolved] = resolveQuotationTests(
      quotation([namedLine("pH Measurement", "TC-CH-003")]),
      [entry],
      "DR-2024-0001",
      NOW,
    );

    const p = resolved.test.parameters[0];
    expect(p.min).toBe(6.5);
    expect(p.max).toBe(8.5);
    expect(p.target).toBeNull();
    expect(p.unit).toBe("pH");
    expect(p.limitType).toBe("Range");
  });

  it("gives a Max Only limit NO lower bound", () => {
    // "0" is a Max Only limit: the spec caps the analyte at zero, it does
    // not floor it there. A `min` of 0 would be a different claim.
    const [resolved] = resolveQuotationTests(
      quotation([namedLine("Total Coliforms", "TC-MB-002")]),
      [mockEntry()],
      "DR-2024-0001",
      NOW,
    );

    const p = resolved.test.parameters[0];
    expect(p.max).toBe(0);
    expect(p.min).toBeNull();
    expect(p.target).toBeNull();
  });

  it("puts a textual limit into target", () => {
    const entry = mockEntry({
      row: {
        id: "TM-001",
        code: "TC-MB-001",
        name: "Salmonella Detection",
        parameter: "Salmonella spp",
        reference: "ISO 6579-1",
        specTag: "SPEC-DW-001",
        limitRange: "Absent",
      },
      parameters: [
        {
          name: "Salmonella spp",
          limitRange: "Absent",
          limitType: "Pass / Fail",
          methodReference: "ISO 6579-1",
          unit: "",
          mu: "",
        },
      ],
    });

    const [resolved] = resolveQuotationTests(
      quotation([namedLine("Salmonella Detection", "TC-MB-001")]),
      [entry],
      "DR-2024-0001",
      NOW,
    );

    const p = resolved.test.parameters[0];
    expect(p.target).toBe("Absent");
    expect(p.min).toBeNull();
    expect(p.max).toBeNull();
  });
});

describe("the catalogue adapters", () => {
  it("reads the mock's nested parameters out of parameterDetails", () => {
    const entry = mockToCatalogueEntry({
      id: "TM-002",
      testCode: "TC-MB-002",
      testName: "Total Coliforms",
      testParameter: "E.coli",
      methodType: "Membrane Filtration",
      methodReference: "Standard Methods 9222B",
      sampleType: "Drinking Water",
      referenceNo: "REF-2024-002",
      sopCode: "SOP-MB-002",
      warehouseItems: "m-Endo Agar",
      specificationId: "SPEC-DW-001",
      parameterDetails: JSON.stringify([
        {
          id: "TPR-2",
          name: "E.coli",
          methodReference: "Standard Methods 9222B",
          limitRange: "0",
          limitType: "Max Only",
        },
      ]),
    });

    expect(entry.parameters).toHaveLength(1);
    expect(entry.parameters[0].limitType).toBe("Max Only");
    expect(entry.row.code).toBe("TC-MB-002");
    expect(entry.methodType).toBe("Membrane Filtration");
  });

  it("survives a malformed parameterDetails blob", () => {
    const entry = mockToCatalogueEntry({
      id: "TM-009",
      testCode: "TC-XX-009",
      testName: "Broken",
      testParameter: "Broken",
      methodType: "None",
      methodReference: "",
      sampleType: "Water",
      referenceNo: "",
      sopCode: "",
      warehouseItems: "",
      parameterDetails: "{not json",
    });

    // An unreadable blob means no parameters — it must not throw.
    expect(entry.parameters).toEqual([]);
  });

  it("reads the API's flat row as ONE parameter", () => {
    const entry = apiToCatalogueEntry({
      id: "GL-TL-001",
      code: "GL-TL-001",
      spec: "WATER",
      parameter: "pH",
      mu: "±0.05",
      reference: "ISO 10523",
      limit_value: "6.5 - 8.5",
      is_active: true,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });

    // The API row IS a parameter, so there are no nested rows.
    expect(entry.parameters).toEqual([]);
    expect(entry.mu).toBe("±0.05");

    const [resolved] = resolveQuotationTests(
      quotation([namedLine("pH")]),
      [entry],
      "DR-2024-0001",
      NOW,
    );

    const p = resolved.test.parameters[0];
    expect(p.name).toBe("pH");
    expect(p.min).toBe(6.5);
    expect(p.max).toBe(8.5);
    expect(p.mu).toBe("±0.05");
    expect(p.reference).toBe("ISO 10523");
  });
});
