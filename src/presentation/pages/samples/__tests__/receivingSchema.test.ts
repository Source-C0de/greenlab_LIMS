/**
 * The Add Sample form's validation rule.
 *
 * The rule is simple and total: EVERY field is required. This test asserts
 * it directly against the exported schema — driving the form through the DOM
 * would test react-hook-form's wiring, not the rule.
 */

import { describe, expect, it } from "vitest";
import { receivingSchema } from "@/presentation/pages/samples/receiving";

/** A fully valid payload — the shape the desk actually submits. */
const VALID = {
  clientId: "client-1",
  sampleTypeId: "type-1",
  receivingDate: "2026-01-05",
  priority: "Normal" as const,
  referenceNo: "REF-001",
  productName: "Orange juice",
  productQty: "12",
  storageCondition: "Ambient",
  batchNo: "B-2026-01",
  mfgDate: "2026-01-01",
  expireDate: "2026-06-01",
  description: "Two crates, chilled on arrival.",
};

/** Every field of the schema, so the "each field is required" loop is total. */
const FIELDS = Object.keys(VALID) as (keyof typeof VALID)[];

describe("the Add Sample schema", () => {
  it("accepts a complete payload", () => {
    const result = receivingSchema.safeParse(VALID);
    expect(result.success).toBe(true);
  });

  it("covers every form field", () => {
    // If the schema grows a field the test does not know about, this fails
    // rather than silently skipping it. The schema is a `superRefine` effect,
    // so the field list lives on the inner object.
    const inner = receivingSchema.innerType() as unknown as {
      shape: Record<string, unknown>;
    };
    expect(Object.keys(inner.shape).sort()).toEqual([...FIELDS].sort());
  });

  for (const field of FIELDS) {
    it(`rejects an empty ${field}`, () => {
      const result = receivingSchema.safeParse({ ...VALID, [field]: "" });
      expect(result.success).toBe(false);
    });
  }

  it("rejects a missing field entirely", () => {
    const { productName: _dropped, ...rest } = VALID;
    const result = receivingSchema.safeParse(rest);
    expect(result.success).toBe(false);
  });

  it("accepts exactly the three priorities", () => {
    for (const priority of ["Normal", "High", "Urgent"] as const) {
      expect(receivingSchema.safeParse({ ...VALID, priority }).success).toBe(
        true,
      );
    }
  });

  it("rejects the old \"Highest\" priority label", () => {
    // The vocabulary is the domain's — a stale label would silently become
    // an unhandled priority.
    const result = receivingSchema.safeParse({ ...VALID, priority: "Highest" });
    expect(result.success).toBe(false);
  });
});

describe("the date rules", () => {
  it("rejects an expiry date before the manufacture date", () => {
    const result = receivingSchema.safeParse({
      ...VALID,
      mfgDate: "2026-06-01",
      expireDate: "2026-01-01",
    });
    expect(result.success).toBe(false);
  });

  it("reports the error on the expiry date", () => {
    // The message must land on the field the receptionist can act on, not on
    // the manufacture date they did not touch.
    const result = receivingSchema.safeParse({
      ...VALID,
      mfgDate: "2026-06-01",
      expireDate: "2026-01-01",
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    const paths = result.error.issues.map((i) => i.path.join("."));
    expect(paths).toContain("expireDate");
  });

  it("accepts the same day for both dates", () => {
    // "greater than or equal to" — a same-day expiry is valid.
    const result = receivingSchema.safeParse({
      ...VALID,
      mfgDate: "2026-01-01",
      expireDate: "2026-01-01",
    });
    expect(result.success).toBe(true);
  });

  it("accepts an expiry date after the manufacture date", () => {
    const result = receivingSchema.safeParse({
      ...VALID,
      mfgDate: "2026-01-01",
      expireDate: "2026-01-02",
    });
    expect(result.success).toBe(true);
  });

  it("rejects the literal \"NA\" as a date", () => {
    // The dates used to be free text that accepted "NA". They are real
    // `<input type="date">` values now.
    const result = receivingSchema.safeParse({ ...VALID, mfgDate: "NA" });
    expect(result.success).toBe(false);
  });

  it("rejects a malformed date", () => {
    const result = receivingSchema.safeParse({
      ...VALID,
      expireDate: "2026-13-45",
    });
    expect(result.success).toBe(false);
  });
});
