/**
 * `SampleTestRepository` adapters — the HTTP one and the mock one.
 *
 * Implements the port declared in `domain/sample/ports.ts` against the
 * backend's `/api/v1/samples/{id}/tests` surface, and against the
 * in-memory mock store.
 *
 * WHY THE PORT EXISTS: the test list has its own endpoints, its own
 * permission and its own lifecycle. The lab workflow's `SampleRepository`
 * is MOCK-ONLY — the backend's `samples` table carries no test list — so
 * a REAL sample has no `Sample` row and therefore no `tests[]`. Modelling
 * the list as a field of `Sample` made "add a test to a real sample"
 * silently impossible: there was nothing to write to.
 *
 * ## WHAT THE BACKEND HOLDS, AND WHAT IT DOES NOT
 *
 * The backend holds the SCIENTIFIC content: the name, the method, the
 * result, the specification and the PARAMETERS (the analytical limits the
 * TEST LIST catalogue resolved). It does NOT hold the approval workflow —
 * the status, the review history, the three sign-off slots and the
 * analyst list have no column, and are the SPA's own record
 * (`domain/sample/model.ts:201-213` says so explicitly).
 *
 * So on READ, a server row is mapped to a domain `Test` with the
 * workflow fields at their documented defaults: `reviewStatus: "draft"`
 * (a test that has not entered the approval chain), an empty review
 * history, null approvals, and the analyst list derived from the single
 * `analyst_user_id` the backend does store.
 *
 * That is an HONEST partial mapping, not a claim that the workflow
 * persisted: a test that the SPA has advanced to "awaiting QA" still reads
 * back as "draft" from the server, because the server never saw that
 * decision.
 */

import type { SampleTestRepository } from "@/domain/sample/ports";
import type { Test, ParameterValue } from "@/domain/sample/model";
import { Err, Ok, notFound } from "@/domain/shared/result";
import type { Result } from "@/domain/shared/result";

import {
  createSampleTest,
  listSampleTests,
  updateSampleTest,
  type ParameterWire,
  type TestCreateWire,
  type TestWire,
} from "@/infrastructure/api/clients/testsApi";
// The HTTP failure → domain error mapping is NOT re-implemented here: it
// already exists in `sampleReceivingRepository.ts`, and one implementation
// with two consumers is what stops the two adapters from drifting on what
// a 404 means.
import { toRepositoryError } from "@/infrastructure/api/repositories/sampleReceivingRepository";
import {
  findSample,
  findTestById,
  notifyStoreChanged,
} from "@/infrastructure/mock/repositories/sampleStore";

// ---------------------------------------------------------------------------
// Wire → domain mapping
// ---------------------------------------------------------------------------

/**
 * A wire parameter → the domain's `ParameterValue`.
 *
 * The backend stores the set as untyped JSON, so the conversion is this
 * module's job: the domain's `ParameterStatus` is a closed set, and a row
 * written by another client could carry anything.
 */
function mapParameter(wire: ParameterWire): ParameterValue {
  return {
    id: wire.id,
    name: wire.name,
    value: wire.value ?? "",
    unit: wire.unit ?? "",
    min: wire.min ?? null,
    max: wire.max ?? null,
    target: wire.target ?? null,
    limitType: wire.limitType,
    mu: wire.mu ?? undefined,
    method: wire.method ?? undefined,
    reference: wire.reference ?? undefined,
    status:
      wire.status === "pass" || wire.status === "fail" ? wire.status : "pending",
    note: wire.note ?? undefined,
  };
}

/** A domain parameter → the wire's own shape. */
function toWireParameter(p: ParameterValue): ParameterWire {
  return {
    id: p.id,
    name: p.name,
    value: p.value,
    unit: p.unit,
    min: p.min,
    max: p.max,
    target: p.target ?? null,
    limitType: p.limitType,
    mu: p.mu ?? null,
    method: p.method ?? undefined,
    reference: p.reference ?? undefined,
    status: p.status,
    note: p.note ?? null,
  };
}

/**
 * A wire test → the domain's `Test`.
 *
 * The workflow fields are filled with their documented defaults, because
 * the backend does not store them. See the module docstring.
 */
function mapTest(wire: TestWire): Test {
  return {
    id: wire.id,
    sampleId: wire.sample_id,
    name: wire.name,
    // The backend has no `category` column; the SPA's own vocabulary for
    // a quotation-copied row is "From Quotation".
    category: "From Quotation",
    method: wire.method ?? "",
    // The backend stores ONE analyst (a nullable FK). The SPA's list is
    // its own record — but the single analyst it does know is worth
    // carrying, so the id lands in `assignedTo`.
    assignedTo: wire.analyst_user_id,
    assignedAnalysts: [],
    reviewStatus: "draft",
    parameters: (wire.parameters ?? []).map(mapParameter),
    reviewHistory: [],
    approvals: { lab_supervisor: null, tech_manager: null, qa: null },
    createdAt: wire.created_at,
    updatedAt: wire.updated_at,
  };
}

/**
 * The domain `Test` → the create payload.
 *
 * Only the fields the backend actually stores are sent. The workflow
 * fields (status, history, approvals, the analyst list) have no home
 * there — they stay in the SPA.
 */
function toCreateWire(test: Test): TestCreateWire {
  return {
    name: test.name,
    method: test.method || null,
    result_value: null,
    result_unit: null,
    specification: null,
    passed: null,
    parameters:
      test.parameters.length > 0 ? test.parameters.map(toWireParameter) : null,
  };
}

// ---------------------------------------------------------------------------
// The HTTP adapter
// ---------------------------------------------------------------------------

export const httpSampleTestRepository: SampleTestRepository = {
  async list(sampleId: string): Promise<Result<Test[]>> {
    try {
      const rows = await listSampleTests(sampleId);
      return Ok(rows.map(mapTest));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async create(sampleId: string, test: Test): Promise<Result<Test>> {
    try {
      const wire = await createSampleTest(sampleId, toCreateWire(test));
      return Ok(mapTest(wire));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async update(testId: string, patch: Partial<Test>): Promise<Result<Test>> {
    try {
      const wire = await updateSampleTest(testId, {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.method !== undefined ? { method: patch.method } : {}),
        ...(patch.parameters !== undefined
          ? {
              parameters:
                patch.parameters.length > 0
                  ? patch.parameters.map(toWireParameter)
                  : null,
            }
          : {}),
      });
      return Ok(mapTest(wire));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },
};

// ---------------------------------------------------------------------------
// The mock adapter
// ---------------------------------------------------------------------------

/**
 * The in-memory adapter — the mock store's own `tests[]`.
 *
 * It reads and writes the SAME array the lab workflow already uses
 * (`samplesStore`), so mock mode behaves exactly as it did before this
 * port existed: the seeded corpus keeps its tests, and an added test
 * survives a remount because the store is mutated in place and
 * `notifyStoreChanged()` fires the tick the page subscribes to.
 *
 * The `update` is scoped to the mock's own storage, which is what the
 * approval workflow mutates — the backend has no equivalent for the
 * workflow fields.
 */
export const mockSampleTestRepository: SampleTestRepository = {
  async list(sampleId: string): Promise<Result<Test[]>> {
    const sample = findSample(sampleId);
    if (!sample) {
      return Err(notFound(`Sample ${sampleId} not found`));
    }
    return Ok([...sample.tests]);
  },

  async create(sampleId: string, test: Test): Promise<Result<Test>> {
    const sample = findSample(sampleId);
    if (!sample) {
      return Err(notFound(`Sample ${sampleId} not found`));
    }
    sample.tests = [...sample.tests, test];
    notifyStoreChanged();
    return Ok(test);
  },

  async update(testId: string, patch: Partial<Test>): Promise<Result<Test>> {
    const found = findTestById(testId);
    if (!found) {
      return Err(notFound(`Test ${testId} not found`));
    }
    const { sample, testIndex } = found;
    const updated = { ...sample.tests[testIndex], ...patch };
    sample.tests = sample.tests.map((t, i) =>
      i === testIndex ? updated : t,
    );
    notifyStoreChanged();
    return Ok(updated);
  },
};
