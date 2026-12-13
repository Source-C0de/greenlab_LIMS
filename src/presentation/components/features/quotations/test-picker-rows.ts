/**
 * The Test List picker row shape for the Quotation module.
 *
 * The quotation's "Add from catalog" picker lists TESTS — the catalogue behind
 * `/specifications/test-master` — not specification documents. The app reads
 * that catalogue from two sources that disagree on almost every field name:
 *
 *   - mock mode : `TestMaster` (nested: testCode / testName / testParameter …)
 *   - API mode  : `TestListItem` (flat: code / parameter / reference …)
 *
 * So every consumer that needs "a test" must adapt first. This module is the
 * quotation module's copy of that adaptation.
 *
 * NOT the same as `CatalogRow` in `technical-evaluation/[id].tsx`: that row
 * carries a writable `TestMaster` because the TE page writes tests back into a
 * work order. This row is READ-ONLY — the quotation module never writes a
 * test, it only prices and names one.
 *
 * THERE IS NO `price` FIELD. The Test List has no price column, in either
 * source. A picked test lands on the quotation at unit price 0 and the BDM
 * types the price into the grid.
 */

import type { TestMaster } from "@/infrastructure/mock/data/specifications";
import type { TestListItem } from "@/infrastructure/api/clients/testListApi";
import { collapseDoubledName } from "@/shared/lib/doubled-name";

/** A read-only, source-agnostic view of one Test List record. */
export interface TestPickerRow {
  /** Stable identity within the current page of results. */
  readonly id: string;
  /** The test's own code — `TC-MB-001` in mock, `code` in API. */
  readonly code: string;
  /** The test's display name — `Salmonella Detection` in mock. */
  readonly name: string;
  /** The analyte/parameter — `Salmonella spp` in mock, `parameter` in API. */
  readonly parameter: string;
  /** Method reference — `ISO 6579-1` in mock, `reference` in API. */
  readonly reference: string;
  /** Specification tag — `SPEC-DW-001` in mock, `spec` in API. */
  readonly specTag: string;
  /** Acceptance limit, when known. */
  readonly limitRange: string;
}

/**
 * Read the first parameter row's `limitRange` out of a mock test's
 * `parameterDetails` JSON blob.
 *
 * Only the mock seeds carry this blob; API rows are already flat and never
 * store it. This is a local copy rather than an import from the Test List
 * page (`specifications/test-master.tsx`) because that page's equivalent
 * helper is deliberately unexported — keeping it local keeps that page out of
 * this module's import graph.
 */
function firstMockLimit(m: TestMaster): string {
  const raw = m.parameterDetails;
  if (!raw) return "";
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return "";
    const first = parsed[0];
    if (!first || typeof first !== "object") return "";
    const limit = (first as { limitRange?: unknown }).limitRange;
    return typeof limit === "string" ? limit : "";
  } catch {
    // A malformed blob must not break the picker — an unreadable limit is
    // simply shown as blank.
    return "";
  }
}

/**
 * Mock mode → picker row.
 *
 * The mock `TestMaster` is nested: it carries a test code, a test name, the
 * analyte it measures, the method and its reference, the sample type, and a
 * JSON blob of per-parameter details.
 */
export function mockToPickerRow(m: TestMaster): TestPickerRow {
  return {
    id: m.id,
    code: m.testCode,
    name: m.testName,
    parameter: m.testParameter,
    reference: m.methodReference,
    specTag: m.specificationId ?? "",
    limitRange: firstMockLimit(m),
  };
}

/**
 * API mode → picker row.
 *
 * The API `TestListItem` is flat: one record is one parameter measurement.
 * There is no separate "test name" column — `parameter` carries the analyte
 * and is the closest analogue to the mock's `testParameter`, so it is mapped
 * to BOTH `name` and `parameter` and the row reads sensibly in either
 * position.
 *
 * The name is NORMALISED on the way in: a few catalogue rows were seeded
 * with the name stored twice in one cell (see `@/shared/lib/doubled-name`),
 * and a picker row that echoes that corruption would carry it into every
 * quotation line built from it.
 */
export function apiToPickerRow(it: TestListItem): TestPickerRow {
  const name = collapseDoubledName(it.parameter);
  return {
    id: it.id,
    code: it.code,
    name,
    parameter: name,
    reference: it.reference ?? "",
    specTag: it.spec ?? "",
    limitRange: it.limit_value ?? "",
  };
}

/**
 * The fields a picker search matches against.
 *
 * The backend's own `search` parameter covers `code`, `parameter`, `spec`
 * and `reference`. The client applies the same containment test across all
 * five fields, so the behaviour is identical in mock mode and in API mode —
 * and so the picker's list does not depend on the server having been
 * re-deployed with the newer search.
 */
export function pickerRowMatches(row: TestPickerRow, query: string): boolean {
  const t = query.trim().toLowerCase();
  if (!t) return true;
  return (
    row.code.toLowerCase().includes(t) ||
    row.name.toLowerCase().includes(t) ||
    row.parameter.toLowerCase().includes(t) ||
    row.reference.toLowerCase().includes(t) ||
    row.specTag.toLowerCase().includes(t)
  );
}
