import type { PageRequest, Page } from "@/domain/shared/pagination";
import type { Result } from "@/domain/shared/result";
import type { Quotation, QuotationStatus } from "./model";

export interface QuotationQuery extends PageRequest {
  readonly search?: string;
  readonly clientId?: string;
  readonly status?: QuotationStatus;
}

/**
 * The payload that creates a quotation.
 *
 * A create makes a DRAFT — the server allocates the draft number
 * (`QUO-YYYY-DNNNN`) and computes the money, so neither is sent.
 */
export interface CreateQuotationInput {
  readonly clientId?: string;
  readonly workOrderId?: string;
  readonly subject?: string;
  readonly notes?: string;
  readonly terms?: string;
  readonly paymentTerms?: string;
  /** The requirements the customer must provide, one per ruled line. */
  readonly clientRequirements?: readonly string[];
  readonly discountType?: "percent" | "fixed";
  readonly discountValue?: number;
  readonly vatRate?: number;
  readonly issueDate?: string;
  readonly validUntil?: string;
  readonly approvedBy?: string;
  readonly clientSnapshot?: Quotation["clientSnapshot"];
  readonly lineItems?: readonly Quotation["lineItems"][number][];
}

/**
 * The quotations port.
 *
 * DRAFTS ARE SERVER RECORDS. There is no `getDraft`/`saveDraft` pair any
 * more: a draft is a row with `status === "draft"`, addressed by its
 * organised number exactly like an issued one. The localStorage draft store
 * (`infrastructure/domain-support/quotation-storage.ts`) was retired when
 * this port was ported to the backend.
 *
 * `id` is the ORGANISED NUMBER, not the internal uid — `QUO-YYYY-NNNN` for
 * an issued quotation, `QUO-YYYY-DNNNN` for a draft. The backend's routes
 * accept either that number or the row's UUID, and the SPA only ever holds
 * the number.
 */
export interface QuotationRepository {
  list(query?: QuotationQuery): Promise<Result<Page<Quotation>>>;
  get(id: string): Promise<Result<Quotation>>;
  /** Creates a DRAFT. The server allocates the draft number. */
  create(input: CreateQuotationInput): Promise<Result<Quotation>>;
  /** Patches a DRAFT. An issued quotation is immutable. */
  update(id: string, patch: Partial<Quotation>): Promise<Result<Quotation>>;
  /** Issues a DRAFT. The server allocates the issued number. */
  issue(id: string): Promise<Result<Quotation>>;
  /** Deletes a DRAFT. An issued quotation cannot be deleted. */
  remove(id: string): Promise<Result<void>>;
}
