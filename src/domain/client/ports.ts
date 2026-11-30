import type { PageRequest, Page } from "@/domain/shared/pagination";
import type { Result } from "@/domain/shared/result";
import type { Client } from "./model";

export interface ClientQuery extends PageRequest {
  readonly search?: string;
  readonly city?: string;
  readonly sector?: string;
}

/**
 * The writable subset of a client — the fields the "Add Client" form collects.
 *
 * The backend's `ClientCreate` carries the same fields plus the legacy
 * `code` / `financial_account` columns; those are optional here because the
 * form does not collect them.
 */
export interface ClientDraft {
  readonly name: string;
  readonly contactEmail?: string;
  /** The client's mobile number — the form's "Mobile" field. */
  readonly contactPhone?: string;
  readonly contactPerson?: string;
  readonly address?: string;
  readonly code?: string;
  // --- The client contact block -------------------------------------------
  // The columns the backend added for the client information block. All
  // optional — a client created through the legacy customer-master export
  // carries none of them.
  readonly vatNo?: string;
  readonly building?: string;
  readonly area?: string;
  readonly city?: string;
  readonly postalCode?: string;
  readonly country?: string;
}

export interface ClientRepository {
  list(query?: ClientQuery): Promise<Result<Page<Client>>>;
  get(id: string): Promise<Result<Client>>;
  create(draft: ClientDraft): Promise<Result<Client>>;
}