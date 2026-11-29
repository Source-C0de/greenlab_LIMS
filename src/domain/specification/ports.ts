/**
 * Specification repository port.
 *
 * The `Page<T>` shape (see `domain/shared/pagination.ts`) is the return type
 * of `list`, NOT a bare `Specification[]` — the list is server-paginated, and
 * a client-side slice would silently hide the other rows.
 *
 * Two adapters implement this interface:
 *   - `infrastructure/mock/repositories/specificationRepository.ts` (in-memory)
 *   - `infrastructure/api/repositories/specificationRepository.ts` (HTTP)
 *
 * The presentation layer depends only on this port, so switching the data
 * source is a single container swap (see `infrastructure/di/container.ts`).
 *
 * IDENTIFIERS: every method addresses a specification by its CODE (e.g.
 * `"SPEC-DW-001"`) — that is the backend's public identity, and it is what
 * the SPA already uses as `Specification.id`.
 */
import type { PageRequest, Page } from "@/domain/shared/pagination";
import type { Result } from "@/domain/shared/result";
import type {
  CreateSpecificationInput,
  Specification,
  SpecificationStatus,
  UpdateSpecificationInput,
} from "./model";

export interface SpecificationQuery extends PageRequest {
  /** Case-insensitive substring over code, name and product name. */
  readonly search?: string;
  readonly status?: SpecificationStatus;
}

export interface SpecificationRepository {
  list(query?: SpecificationQuery): Promise<Result<Page<Specification>>>;
  get(id: string): Promise<Result<Specification>>;
  create(input: CreateSpecificationInput): Promise<Result<Specification>>;
  update(
    id: string,
    patch: UpdateSpecificationInput,
  ): Promise<Result<Specification>>;
  delete(id: string): Promise<Result<void>>;
}
