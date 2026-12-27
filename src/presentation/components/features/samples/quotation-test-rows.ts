/**
 * Resolving a quotation's line items into a sample's test rows.
 *
 * WHY THIS EXISTS: the sample detail page can copy a quotation's tests onto a
 * sample. The quotation's line items carry only a NAME and money — no limit,
 * no unit, no MU, no reference (`src/domain/quotation/model.ts:84-115`) — so
 * copying them verbatim produces the empty `"—"` rows the test-list table
 * renders today. The rich data lives in the TEST LIST CATALOGUE, so this
 * module looks each line item up there and rebuilds the parameters from it.
 *
 * THE LOOKUP, in priority order:
 *
 *   1. `specCode` → the catalogue's code. A quotation built through the
 *      quotation module's "Add from catalog" picker carries the test code
 *      there (`LineItemTable.tsx:207`).
 *   2. `name` → the catalogue's name. This is the path a TE-SEEDED quotation
 *      takes: that builder sets no `specCode`
 *      (`src/presentation/pages/quotations/new.tsx:351-368`), so the name is
 *      the only handle there is.
 *   3. `name` → the catalogue's parameter. A second chance for the API
 *      catalogue, where `parameter` doubles as the name (`apiToPickerRow`).
 *
 * WHY AN UNMATCHED LINE IS KEPT: the test NAME is known and useful even when
 * the catalogue has no entry for it. Dropping the line would lose work; adding
 * it with empty parameters and flagging it lets the user SEE that the limit is
 * missing, in the dialog's preview, before they commit.
 */

import type {
  Quotation,
  QuotationLineItem,
} from "@/domain/quotation/model";
import type { Test, ParameterValue } from "@/domain/sample/model";
import type { TestPickerRow } from "@/presentation/components/features/quotations/test-picker-rows";
import {
  mockToPickerRow,
  apiToPickerRow,
} from "@/presentation/components/features/quotations/test-picker-rows";
import type {
  TestMaster,
  TestParameterRow,
} from "@/infrastructure/mock/data/specifications";
import type { TestListItem } from "@/infrastructure/api/clients/testListApi";
import { collapseDoubledName } from "@/shared/lib/doubled-name";

/**
 * A catalogue entry, normalised to the shape the lookup needs.
 *
 * The two sources disagree on every field name — the mock nests N parameters
 * inside a test, the API row IS one parameter — so this carries both
 * shapes rather than forcing one of them.
 */
export interface CatalogueEntry {
  /** The picker row: the normalised code / name / parameter / reference. */
  readonly row: TestPickerRow;
  /**
   * The MOCK's per-parameter rows, parsed out of `parameterDetails`.
   *
   * Empty for an API row — an API row is already flat, one parameter each.
   */
  readonly parameters: readonly CatalogueParameter[];
  /** The mock's analytical method type ("Membrane Filtration"). */
  readonly methodType: string;
  /**
   * Measurement uncertainty, when the source carries one.
   *
   * Only the API row does — the mock keeps it on each nested parameter
   * instead, so it arrives with `parameters`.
   */
  readonly mu?: string;
}

/** One parameter of a catalogue entry, in the mock's own vocabulary. */
export interface CatalogueParameter {
  readonly name: string;
  readonly limitRange: string;
  /** The declared limit type — "Range", "Max Only", "Pass / Fail"… */
  readonly limitType: string;
  readonly methodReference: string;
  readonly unit: string;
  readonly mu: string;
}

/**
 * Parse a mock test's `parameterDetails` JSON blob into parameter rows.
 *
 * The blob is optional and may be malformed — an unreadable blob yields NO
 * parameters rather than throwing, because a missing limit must not stop the
 * row from being added.
 */
function parseParameterDetails(
  blob: string | undefined,
): CatalogueParameter[] {
  if (!blob) return [];
  try {
    const rows: TestParameterRow[] = JSON.parse(blob);
    if (!Array.isArray(rows)) return [];
    return rows.map((r) => ({
      name: r.name,
      limitRange: r.limitRange ?? "",
      limitType: r.limitType ?? "Max Only",
      methodReference: r.methodReference ?? "",
      unit: r.unit ?? "",
      mu: r.mu ?? "",
    }));
  } catch {
    return [];
  }
}

/**
 * MOCK mode → catalogue entry.
 *
 * The mock's `TestMaster` nests its parameters inside `parameterDetails`,
 * so they are parsed out here and carried alongside the picker row.
 */
export function mockToCatalogueEntry(m: TestMaster): CatalogueEntry {
  return {
    row: mockToPickerRow(m),
    parameters: parseParameterDetails(m.parameterDetails),
    methodType: m.methodType ?? "",
  };
}

/**
 * API mode → catalogue entry.
 *
 * The API row is already flat — one record IS one parameter — so there are no
 * nested parameters to carry. The MU is not on the picker row, so it is
 * carried separately here.
 */
export function apiToCatalogueEntry(it: TestListItem): CatalogueEntry {
  return {
    row: apiToPickerRow(it),
    parameters: [],
    methodType: "",
    // The API's MU rides alongside the row rather than on the picker row.
    mu: it.mu ?? "",
  };
}

/** A test built from a quotation line, plus whether the catalogue resolved it. */
export interface ResolvedTest {
  readonly test: Test;
  /**
   * `true` when no catalogue entry matched, so the row has NO parameters.
   *
   * The row is still added — the name is worth keeping — but the dialog
   * marks it, so a missing limit is visible rather than assumed.
   */
  readonly unresolved: boolean;
}

/**
 * Split a limit range into its numeric bounds.
 *
 * A range ("6.5 - 8.5") yields both; a single number ("0") yields one side
 * and `null` for the other; anything non-numeric ("Absent") yields `null` on
 * both, because the limit is TEXTUAL and belongs in `target`.
 *
 * Extracted from `AddTestToSampleDialog.tsx`, where it was private to that
 * file — one implementation, two callers.
 */
export function parseLimit(
  range: string,
  side: "min" | "max",
): number | null {
  if (!range) return null;
  const m = range.match(/^(-?\d*\.?\d+)\s*[-–to]+\s*(-?\d*\.?\d+)$/i);
  if (m) {
    return side === "min" ? parseFloat(m[1]) : parseFloat(m[2]);
  }
  const single = parseFloat(range);
  return isNaN(single) ? null : single;
}

/** The limit types whose value is TEXTUAL and belongs in `target`. */
const TEXTUAL_LIMIT_TYPES = [
  "Exact Value",
  "Pass / Fail",
  "Not Detected",
  "Text",
];

/**
 * Infer the limit type of an API row's `limit_value`.
 *
 * The API's `TestListItem` has NO `limit_type` column — it carries only the
 * raw `limit_value` string — so the type is inferred from its shape:
 *
 *   "6.5 - 8.5"  → Range      (two numbers)
 *   "0"          → Max Only   (one number)
 *   "Absent"     → Pass / Fail (not a number)
 */
export function inferLimitType(limitValue: string): string {
  const trimmed = limitValue.trim();
  if (!trimmed) return "Max Only";
  if (/^(-?\d*\.?\d+)\s*[-–to]+\s*(-?\d*\.?\d+)$/i.test(trimmed)) return "Range";
  if (!isNaN(parseFloat(trimmed)) && /^-?\d*\.?\d+$/.test(trimmed)) {
    return "Max Only";
  }
  return "Pass / Fail";
}

/**
 * Build the parameter's numeric bounds and textual target from a limit.
 *
 * Mirrors `loadParametersFromMaster` in `AddTestToSampleDialog.tsx`: a Range
 * or Min/Max limit becomes `min`/`max`, and a textual limit becomes `target`.
 *
 * The limit type decides WHICH BOUND EXISTS — a "Max Only" limit of "0" has
 * no lower bound, so `min` stays null. Asking `parseLimit` for both sides
 * would read "0" as a lower bound of 0 too, which is a different (and wrong)
 * claim about the spec.
 */
function limitFields(
  limitRange: string,
  limitType: string,
): { min: number | null; max: number | null; target: number | string | null } {
  if (TEXTUAL_LIMIT_TYPES.includes(limitType)) {
    return { min: null, max: null, target: limitRange };
  }

  if (limitType === "Min Only") {
    return {
      min: parseLimit(limitRange, "min"),
      max: null,
      target: null,
    };
  }

  if (limitType === "Max Only") {
    return {
      min: null,
      max: parseLimit(limitRange, "max"),
      target: null,
    };
  }

  if (limitType === "Range") {
    return {
      min: parseLimit(limitRange, "min"),
      max: parseLimit(limitRange, "max"),
      target: null,
    };
  }

  // An unknown limit type: a numeric one is still better read as bounds
  // than dropped.
  return {
    min: parseLimit(limitRange, "min"),
    max: parseLimit(limitRange, "max"),
    target: null,
  };
}

/** Mints the parameter's id. Unique per parameter, like the other builders. */
const newParamId = () =>
  `P-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000)
    .toString(36)
    .padStart(2, "0")}`;

/**
 * Mints the test's id.
 *
 * The same random-suffix scheme `AddTestToSampleDialog` and
 * `ReplicateTestsDialog` use — the sequential `T-NNN` ids are reserved for
 * the reissue / supplementary clones.
 */
const newTestId = (sampleId: string) =>
  `T-${sampleId.replace(/[^\w]/g, "") || "S"}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000)
    .toString(36)
    .padStart(2, "0")}`;

/** Builds the parameter rows for a catalogue entry. */
export function parametersFor(entry: CatalogueEntry): ParameterValue[] {
  // The MOCK shape — the entry already carries its per-parameter rows.
  if (entry.parameters.length > 0) {
    return entry.parameters.map((p) => {
      const { min, max, target } = limitFields(p.limitRange, p.limitType);
      return {
        id: newParamId(),
        name: p.name,
        value: "",
        unit: p.unit,
        min,
        max,
        target,
        limitType: p.limitType,
        method: p.methodReference || entry.methodType,
        reference: p.methodReference,
        mu: p.mu || undefined,
        status: "pending" as const,
      };
    });
  }

  // The API shape — the row IS one parameter. The catalogue's own `row`
  // carries the limit and the reference; the MU comes from the caller,
  // because `TestPickerRow` has no `mu` slot.
  const row = entry.row;
  if (!row.limitRange && !row.parameter) return [];

  const limitType = inferLimitType(row.limitRange);
  const { min, max, target } = limitFields(row.limitRange, limitType);

  return [
    {
      id: newParamId(),
      // Normalised: a few catalogue rows were seeded with the name stored
      // twice in one cell, and a new test row must not carry that
      // corruption — it would be written back to the server on the next
      // edit. See `@/shared/lib/doubled-name`.
      name: collapseDoubledName(row.parameter || row.name),
      value: "",
      unit: "",
      min,
      max,
      target,
      limitType,
      method: entry.methodType,
      reference: row.reference || undefined,
      mu: entry.mu || undefined,
      status: "pending" as const,
    },
  ];
}

/** The catalogue entry a line item matches, or `undefined`. */
function matchEntry(
  line: QuotationLineItem,
  catalogue: readonly CatalogueEntry[],
): CatalogueEntry | undefined {
  const norm = (s: string | undefined) => (s ?? "").trim().toLowerCase();

  const code = norm(line.specCode);
  if (code) {
    const byCode = catalogue.find((c) => norm(c.row.code) === code);
    if (byCode) return byCode;
  }

  const name = norm(line.name);
  if (name) {
    const byName = catalogue.find((c) => norm(c.row.name) === name);
    if (byName) return byName;

    const byParameter = catalogue.find(
      (c) => norm(c.row.parameter) === name,
    );
    if (byParameter) return byParameter;
  }

  return undefined;
}

/**
 * Resolve a quotation's line items into the test rows to add to a sample.
 *
 * One `Test` per line item, each carrying the parameters resolved from the
 * catalogue.
 *
 * @param quotation The quotation being copied.
 * @param catalogue The TEST LIST catalogue, normalised.
 * @param sampleId The sample the rows are being added to.
 * @param now The timestamp stamped on the new rows.
 */
export function resolveQuotationTests(
  quotation: Quotation,
  catalogue: readonly CatalogueEntry[],
  sampleId: string,
  now: string,
): ResolvedTest[] {
  return quotation.lineItems.map((line) => {
    const entry = matchEntry(line, catalogue);
    const parameters = entry ? parametersFor(entry) : [];

    const test: Test = {
      id: newTestId(sampleId),
      sampleId,
      name: line.name,
      category: "From Quotation",
      // The method is the catalogue's method when it resolved, and empty
      // otherwise — a line the catalogue knows nothing about has no method
      // to claim.
      method: entry?.methodType ?? "",
      assignedTo: null,
      reviewStatus: "draft",
      parameters,
      reviewHistory: [],
      approvals: { lab_supervisor: null, tech_manager: null, qa: null },
      createdAt: now,
      updatedAt: now,
    };

    return { test, unresolved: !entry };
  });
}
