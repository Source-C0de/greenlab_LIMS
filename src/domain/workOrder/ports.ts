/**
 * Work-order (client request) repository port.
 *
 * The `Page<T>` shape (see `domain/shared/pagination.ts`) is the return type of
 * `list`, NOT a bare `WorkOrder[]` — the list is server-paginated, and a
 * client-side slice would silently hide the other rows.
 *
 * Two adapters implement this interface:
 *   - `infrastructure/mock/repositories/workOrderRepository.ts` (in-memory)
 *   - `infrastructure/api/repositories/workOrderRepository.ts` (HTTP)
 *
 * The presentation layer depends only on this port, so switching the data
 * source is a single container swap (see `infrastructure/di/container.ts`).
 */
import type { PageRequest, Page } from "@/domain/shared/pagination";
import type { Result } from "@/domain/shared/result";
import type {
  AttachmentContent,
  CreateWorkOrderInput,
  TransitionWorkOrderInput,
  UpdateWorkOrderInput,
  WorkOrder,
  WorkOrderAttachment,
  WorkOrderStageCatalogueEntry,
  WorkOrderStageEntry,
  WorkOrderTestRow,
  WorkOrderRowDraft,
} from "./model";

export interface WorkOrderQuery extends PageRequest {
  /** Case-insensitive substring over code, client, sample and AOF number. */
  readonly search?: string;
  readonly stage?: string;
  readonly clientId?: string;
  /** Inclusive lower bound for `requestedAt` (YYYY-MM-DD). */
  readonly fromDate?: string;
  /** Inclusive upper bound for `requestedAt` (YYYY-MM-DD). */
  readonly toDate?: string;
}

export interface WorkOrderRepository {
  list(query?: WorkOrderQuery): Promise<Result<Page<WorkOrder>>>;
  get(id: string): Promise<Result<WorkOrder>>;

  /**
   * Creates the work order and returns its new id.
   *
   * The backend creates the header and its child rows in separate calls, so
   * the adapter posts the header first and then the test rows and
   * attachments. A failure part-way through leaves an orphan header — the
   * adapter reports it as an error rather than pretending the create
   * succeeded.
   */
  create(input: CreateWorkOrderInput): Promise<Result<{ id: string }>>;

  /** Partial update of the header. `stage` is deliberately not updatable. */
  update(id: string, patch: UpdateWorkOrderInput): Promise<Result<WorkOrder>>;

  /**
   * Move the request to the next stage.
   *
   * The server owns the state machine: an illegal move returns 400 and an
   * unauthorised TE decision returns 403, both of which the adapter maps to
   * a `Result` error.
   */
  transition(
    id: string,
    input: TransitionWorkOrderInput,
  ): Promise<Result<WorkOrderStageEntry>>;

  /** The append-only stage log, oldest first. */
  listStageHistory(id: string): Promise<Result<WorkOrderStageEntry[]>>;

  listTestRows(id: string): Promise<Result<WorkOrderTestRow[]>>;
  addTestRow(
    id: string,
    row: WorkOrderRowDraft,
  ): Promise<Result<WorkOrderTestRow>>;
  updateTestRow(
    id: string,
    rowId: string,
    row: WorkOrderRowDraft,
  ): Promise<Result<WorkOrderTestRow>>;
  removeTestRow(id: string, rowId: string): Promise<Result<void>>;

  listAttachments(id: string): Promise<Result<WorkOrderAttachment[]>>;
  removeAttachment(id: string, attachmentId: string): Promise<Result<void>>;

  /**
   * Upload one or more files and attach them to the request.
   *
   * Every file travels in a SINGLE multipart request — the backend writes
   * the attachment rows in one transaction, so a failed upload leaves the
   * request without half its files rather than with a partial set.
   */
  uploadAttachments(
    id: string,
    files: File[],
  ): Promise<Result<WorkOrderAttachment[]>>;

  /**
   * Download an attachment's content.
   *
   * The endpoint is Bearer-authenticated, so a plain `<a href>` cannot be
   * used — the browser would not attach the `Authorization` header. The
   * adapter fetches the bytes and returns them as a blob URL.
   */
  downloadAttachment(
    id: string,
    attachmentId: string,
  ): Promise<Result<string>>;

  /**
   * Fetch an attachment's bytes for preview.
   *
   * Separate from `downloadAttachment`: the download flow wants an object
   * URL it can hand to an `<a download>`, while the preview flow needs the
   * MIME type to pick a renderer and the bytes themselves. Returning the
   * bytes also keeps object-URL creation and revocation in one place — the
   * presentation layer — instead of split across the adapter and its caller.
   */
  previewAttachment(
    id: string,
    attachmentId: string,
  ): Promise<Result<AttachmentContent>>;

  /** The fixed stage catalogue — the nine stages and their legal successors. */
  listStages(): Promise<Result<WorkOrderStageCatalogueEntry[]>>;
}
