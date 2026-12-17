/**
 * Sample repository port.
 *
 * The `Page<T>` shape (see `domain/shared/pagination.ts`) deliberately is the
 * return type of every `list` method, NOT a bare `Sample[]`. Two adapters —
 * `infrastructure/mock/repositories/sampleRepository.ts` (in-memory) and
 * `infrastructure/api/repositories/sampleRepository.ts` (HTTP) — both
 * implement this interface. The presentation layer depends only on the port,
 * so a future backend swap is a single container swap (Phase 4).
 */
import type { PageRequest, Page } from "@/domain/shared/pagination";
import type { Result } from "@/domain/shared/result";
import type { Sample, SamplePriority, Test, ParameterValue } from "./model";

export interface SampleQuery extends PageRequest {
  readonly search?: string;
  readonly clientId?: string;
  readonly status?: string;
  readonly priority?: string;
  readonly assignedAnalyst?: string;
  /** Inclusive lower bound for `receivedDate` (YYYY-MM-DD). */
  readonly fromDate?: string;
  /** Inclusive upper bound for `receivedDate` (YYYY-MM-DD). */
  readonly toDate?: string;
}

export interface SampleRepository {
  list(query?: SampleQuery): Promise<Result<Page<Sample>>>;
  get(id: string): Promise<Result<Sample>>;
  /** Returns the new id. Used by the sample-registration form. */
  create(input: Omit<Sample, "id">): Promise<Result<{ id: string }>>;
  update(id: string, patch: Partial<Sample>): Promise<Result<Sample>>;
  remove(id: string): Promise<Result<void>>;
}

// ---------------------------------------------------------------------------
// The receiving desk
// ---------------------------------------------------------------------------

/**
 * The reception desk's view of a sample — a NARROWER shape than the lab
 * workflow's `Sample`.
 *
 * WHY A SEPARATE PORT: the lab workflow's `Sample` carries `tests[]`,
 * `assignedAnalyst`, `priority` and `description`, and its `update()`
 * writes the test list back. The backend's `samples` table carries none of
 * those, and `PATCH /samples/{id}` accepts only `sample_type_id`. The two
 * features therefore need two shapes — and two adapters — over one table.
 */
export interface ReceivingSample {
  /** The organised number, e.g. `FD-2026-0001`. Server-allocated. */
  id: string;
  clientId: string;
  clientName: string;
  sampleTypeId: string;
  sampleTypeName: string;
  referenceNo: string;
  productName: string;
  productQty: string;
  storageCondition: string;
  batchNo: string;
  /** `""` when the sample has no such date ("NA"). */
  mfgDate: string;
  expiryDate: string;
  priority: SamplePriority;
  /** The free-text note the receptionist writes about the sample. */
  description: string;
  receivedDate: string;
  status: string;
}

export interface SampleReceivingQuery extends PageRequest {
  readonly search?: string;
  readonly clientId?: string;
  readonly status?: string;
  readonly sampleTypeId?: string;
  /** Inclusive lower bound for `receivedDate` (YYYY-MM-DD). */
  readonly fromDate?: string;
  /** Inclusive upper bound for `receivedDate` (YYYY-MM-DD). */
  readonly toDate?: string;
}

export interface SampleReceivingRepository {
  list(query?: SampleReceivingQuery): Promise<Result<Page<ReceivingSample>>>;
  get(id: string): Promise<Result<ReceivingSample>>;
  /** Returns the server-allocated number as the new id. */
  create(
    input: Omit<ReceivingSample, "id" | "status" | "receivedDate">,
  ): Promise<Result<{ id: string }>>;
  update(
    id: string,
    patch: Partial<ReceivingSample>,
  ): Promise<Result<ReceivingSample>>;
}

// ---------------------------------------------------------------------------
// The sample's TEST LIST
// ---------------------------------------------------------------------------

/**
 * A sample's tests — a first-class concern, not a field of the sample.
 *
 * WHY A SEPARATE PORT: the test list has its own endpoints, its own
 * permission (`tests.read` / `tests.write`) and its own lifecycle. The
 * backend owns it in the `tests` table, addressed by the sample's
 * organised number.
 *
 * WHY IT MATTERS: the lab workflow's `SampleRepository` is MOCK-ONLY —
 * the backend's `samples` table carries no test list. So a REAL sample
 * (one the samples list page shows, which reads the reception port) has
 * no `Sample` row and therefore no `tests[]`. Modelling the list as a
 * field of `Sample` made "add a test to a real sample" silently
 * impossible: there was nothing to write to.
 *
 * With this port the test list is read and written on its own, so the
 * same code path serves a mock sample and a real one.
 */
export interface SampleTestRepository {
  /**
   * The sample's tests, oldest first.
   *
   * `sampleId` is the organised number (`FD-2026-0001`) — the identity the
   * SPA displays — or the UUID.
   */
  list(sampleId: string): Promise<Result<Test[]>>;
  /** Add one test to the sample. */
  create(sampleId: string, test: Test): Promise<Result<Test>>;
  /** Patch a test's content (result value, method, parameters…). */
  update(testId: string, patch: Partial<Test>): Promise<Result<Test>>;
  /**
   * Delete ONE test and its attachments.
   *
   * The unit is the TEST, not one parameter row — the table renders a row
   * per parameter, but deleting removes the whole test.
   */
  remove(testId: string): Promise<Result<void>>;
  /**
   * Patch ONE row of a test's parameter list.
   *
   * Why this exists alongside `update(testId, { parameters })`: that one
   * replaces the WHOLE array, so two operators editing different rows of
   * the same test overwrote each other. This one touches a single row and
   * leaves its siblings alone.
   *
   * ABSENT ≠ NULL. A field absent from `patch` is left alone; an explicit
   * `null` (or `""` for the string fields the row always carries) clears it.
   * Send only what the operator actually changed.
   *
   * `parameterId` is the stored row's own id (`"P-1"`), not a UUID. An id
   * that matches no row is an error — the adapter NEVER appends a new row.
   */
  updateParameter(
    testId: string,
    parameterId: string,
    patch: Partial<ParameterValue>,
  ): Promise<Result<Test>>;
}