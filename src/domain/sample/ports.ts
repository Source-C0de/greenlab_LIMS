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
import type { Sample, SamplePriority } from "./model";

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