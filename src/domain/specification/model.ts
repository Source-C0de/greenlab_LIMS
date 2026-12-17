/**
 * Specification (quality standard) domain model.
 *
 * A **specification** is a laboratory quality standard — a named document
 * that says "for product X, parameter Y must be between A and B". The
 * backend models the same aggregate as `specifications` +
 * `specification_parameter`.
 *
 * WHY THESE TYPES LIVE IN THE DOMAIN AND NOT IN `infrastructure/mock/data/`:
 * the mock store used to own the shape, which meant a real backend would
 * have had to rewrite every consumer. The mock data file now *imports* from
 * here — infrastructure depends on domain, never the reverse.
 *
 * THIS IS NOT THE `test_parameter` CATALOGUE. That is one row per
 * *parameter*; a specification is one row per *document* with a nested
 * parameter set, a status, an issuance date and a price.
 */

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

/**
 * The lifecycle status of a specification.
 *
 * The BACKEND's wire values are lowercase (`"draft"`); these are the
 * title-cased literals the SPA renders. The HTTP adapter maps between them,
 * so the two vocabularies cannot drift silently — a test in
 * `src/infrastructure/api/repositories/__tests__/specificationRepository.test.ts`
 * pins the mapping, and a backend test pins the wire values.
 */
const SPECIFICATION_STATUSES = [
  "Draft",
  "Pending",
  "Approved",
  "Rejected",
] as const;

export type SpecificationStatus = (typeof SPECIFICATION_STATUSES)[number];

// ---------------------------------------------------------------------------
// Parameters
// ---------------------------------------------------------------------------

/**
 * How a parameter's acceptance limit is expressed.
 *
 * The BACKEND's wire values are snake_case (`"max_only"`); these are the
 * title-cased literals the SPA renders. The HTTP adapter maps between them.
 *
 * Exported as a VALUE (not just a type) because a test's stored parameter
 * rows carry the same title-cased vocabulary, and the parameter editor's
 * limit-type select must offer exactly these — transcribed rather than
 * re-typed, so the two cannot drift.
 */
export const SPEC_PARAMETER_LIMIT_TYPES = [
  "Range",
  "Max Only",
  "Min Only",
  "Exact Value",
  "Pass / Fail",
  "Text",
  "Not Detected",
] as const;

export type SpecParameterLimitType = (typeof SPEC_PARAMETER_LIMIT_TYPES)[number];

export interface SpecParameter {
  /** The catalogue parameter's code, e.g. `PM-001`. */
  parameterId: string;
  name: string;
  method: string;
  unit: string;
  mu?: string; // Measurement Uncertainty
  sopCode?: string;
  tests?: string;
  referenceNo?: string;
  limitRange?: string;
  min: string | number | null;
  max: string | number | null;
  target: string | number | null;
  limitType: SpecParameterLimitType;
  mandatory: boolean;
}

/**
 * A test attached to a specification.
 *
 * NOTE: this is a **phantom field** on the current backend — no record has
 * a `tests` array and the API has no tests child table. It is declared here
 * because the domain model and several consumers reference it; the HTTP
 * adapter maps it to `undefined`.
 */
export interface SpecTest {
  testId: string;
  testCode: string;
  testName: string;
  testParameter: string;
  methodType: string;
  methodReference: string;
  sampleType: string;
  referenceNo: string;
  sopCode: string;
  unit: string;
  limitRange: string;
  min: string | number | null;
  max: string | number | null;
  target: string | number | null;
  limitType: SpecParameterLimitType;
  mandatory: boolean;
}

// ---------------------------------------------------------------------------
// Specification
// ---------------------------------------------------------------------------

export interface Specification {
  /**
   * THE CODE — e.g. `"SPEC-DW-001"`.
   *
   * The backend's wire `id` field carries the code; the table's UUID never
   * crosses the wire. This is deliberate: the seeded `testMasterData` rows
   * reference specifications by this string, so a UUID id would break every
   * such cross-reference silently.
   */
  id: string;
  code: string;
  name: string;
  /**
   * Human-readable product name. `samples/index.tsx` matches the form's
   * `sampleType` against this; `specifications/approval.tsx` shows it.
   */
  productName: string;
  /** Approval state used by `specifications/approval.tsx`. */
  status: SpecificationStatus;
  /**
   * Free-text classification.
   *
   * The backend has NO category column — this field round-trips as `""` in
   * API mode. The UI no longer displays it anywhere; it stays in the model
   * because other consumers still read it.
   */
  category: string;
  issuanceDate: string;
  parameters: SpecParameter[];
  /**
   * How many acceptance parameters the specification has.
   *
   * The LIST route returns headers only — it does not ship every parameter
   * of every row — so the list page renders this count, not
   * `parameters.length`. The detail route (`get`) returns the full
   * parameter set, and the two agree.
   *
   * Optional because the mock store's seeded records do not carry it; the
   * mock adapter derives it from `parameters.length`.
   */
  parameterCount?: number;
  /**
   * When the record was created (ISO datetime).
   *
   * The backend's `SpecificationOut` carries `created_at`/`updated_at`. The
   * SPA's approval queue shows the creation date, so it is mapped through.
   * The mock store's seeded records do not carry it — it is optional.
   */
  createdAt?: string;
  /** Phantom — see `SpecTest`. */
  tests?: SpecTest[];
  /**
   * Default per-line price in SAR for the Quotation module.
   *
   * No form sets it today, so it is always absent in API mode.
   */
  defaultPrice?: number;
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export interface CreateSpecificationInput {
  code: string;
  name: string;
  productName?: string;
  status?: SpecificationStatus;
  issuanceDate: string;
  defaultPrice?: number | null;
  parameters?: SpecParameterInput[];
}

export interface UpdateSpecificationInput {
  name?: string;
  productName?: string;
  status?: SpecificationStatus;
  issuanceDate?: string;
  defaultPrice?: number | null;
  parameters?: SpecParameterInput[];
  /**
   * Free-text classification.
   *
   * The backend has no category column, so the HTTP adapter never sends
   * this. The mock adapter uses it to PRESERVE an existing value when the
   * patch omits it — sending an empty string instead would silently wipe
   * the record's category on every edit.
   */
  category?: string;
}

export interface SpecParameterInput {
  parameterId: string;
  name: string;
  method?: string;
  unit?: string;
  mu?: string;
  sopCode?: string;
  tests?: string;
  referenceNo?: string;
  limitRange?: string;
  min?: string | number | null;
  max?: string | number | null;
  target?: string | number | null;
  limitType?: SpecParameterLimitType;
  mandatory?: boolean;
}
