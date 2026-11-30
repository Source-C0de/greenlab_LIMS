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

/**
 * A partial update to a client.
 *
 * EVERY field is optional, and a field that is ABSENT means "leave it alone"
 * — not "clear it". That distinction is the whole point of a PATCH, and the
 * backend enforces it with `exclude_unset=True`: a key the caller did not
 * send is never written. So an adapter must omit an unsupplied key from the
 * request body rather than sending `null` or `""` for it.
 *
 * `name` is optional here for the same reason it is in `ClientDraft` — a
 * PATCH need not rename the client.
 */
export type ClientPatch = Partial<Omit<ClientDraft, "name">> & {
  readonly name?: string;
};

export interface ClientRepository {
  list(query?: ClientQuery): Promise<Result<Page<Client>>>;
  get(id: string): Promise<Result<Client>>;
  create(draft: ClientDraft): Promise<Result<Client>>;
  /**
   * Apply a partial update.
   *
   * Fields the patch does not mention are left untouched. A client that does
   * not exist is `not_found`, not an exception.
   */
  update(id: string, patch: ClientPatch): Promise<Result<Client>>;
}