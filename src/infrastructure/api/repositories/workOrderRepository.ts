/**
 * HTTP `WorkOrderRepository` adapter.
 *
 * Implements the port declared in `domain/workOrder/ports.ts` against the
 * backend's `/api/v1/client-requests` surface.
 *
 * WHY THIS ADAPTER RETURNS `Result` WHILE `authSession.ts` THROWS:
 * the port demands `Promise<Result<...>>`, and the domain's `Result` type is
 * the whole point of it — a caller cannot forget to handle the failure
 * branch. `authSession.ts` predates the ports and deliberately throws
 * `ApiError`, which is the right shape for "the session died, log out".
 * A repository's failures are ordinary operational outcomes (not found,
 * rejected transition, network down) that the caller is expected to render,
 * not to catch.
 *
 * The `ApiError` → `RepositoryError` mapping lives here, in the adapter, so
 * the domain never learns about HTTP status codes.
 */

import type {
  WorkOrderQuery,
  WorkOrderRepository,
} from "@/domain/workOrder/ports";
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
} from "@/domain/workOrder/model";
import { Err, Ok, notFound, validationFailed } from "@/domain/shared/result";
import type { RepositoryError, Result } from "@/domain/shared/result";
import type { Page } from "@/domain/shared/pagination";

import { ApiError } from "@/infrastructure/api/api";
import { getApiErrorCode } from "@/infrastructure/api/response";
import {
  createClientRequest,
  createClientRequestTestRow,
  deleteClientRequestAttachment,
  deleteClientRequestTestRow,
  downloadClientRequestAttachment,
  getClientRequest,
  listClientRequestAttachments,
  listClientRequestHistory,
  listClientRequests,
  listClientRequestStages,
  listClientRequestTestRows,
  transitionClientRequest,
  updateClientRequest,
  updateClientRequestTestRow,
  uploadClientRequestAttachments,
  type WorkOrderAttachmentWire,
  type WorkOrderDetailWire,
  type WorkOrderStageHistoryWire,
  type WorkOrderTestRowWire,
  type WorkOrderWire,
} from "@/infrastructure/api/clients/clientRequestsApi";

// ---------------------------------------------------------------------------
// Error mapping
// ---------------------------------------------------------------------------

/**
 * Map an HTTP failure onto the domain's coarse error vocabulary.
 *
 * The domain has seven codes and the backend has more; the mapping is
 * deliberately lossy because the domain only needs to know whether the
 * caller should retry, ask the user to fix something, or give up.
 */
function toRepositoryError(err: unknown): RepositoryError {
  if (err instanceof ApiError) {
    const code = getApiErrorCode(err);
    switch (err.status) {
      case 404:
        return notFound(err.message);
      case 400:
      case 422:
        return validationFailed(err.message);
      case 401:
        return { code: "unauthorized", message: err.message };
      case 403:
        return { code: "forbidden", message: err.message };
      case 409:
        return { code: "conflict", message: err.message };
      case 410:
        // The row survives but the stored object is gone — distinct from a
        // 404, which would say the attachment never existed.
        return notFound(err.message);
      default:
        break;
    }
    // The backend's own `code` vocabulary is more precise than the status
    // for some failures — `bad_request` means the state machine rejected
    // the transition, which the caller renders differently from a 422.
    if (code === "conflict") {
      return { code: "conflict", message: err.message };
    }
    if (err.status >= 500) {
      return { code: "network", message: err.message };
    }
    return { code: "unknown", message: err.message };
  }
  return {
    code: "network",
    message:
      err instanceof Error ? err.message : "Unexpected error talking to the API.",
  };
}

// ---------------------------------------------------------------------------
// Wire → domain mapping
// ---------------------------------------------------------------------------

function mapTestRow(wire: WorkOrderTestRowWire): WorkOrderTestRow {
  return {
    id: wire.id,
    testRequired: wire.test_required,
    techniqueInstrument: wire.technique_instrument,
    status: wire.status,
    reference: wire.reference,
    numberOfSamples: wire.number_of_samples,
    columnName: wire.column_name,
    std: wire.std,
    chemicalReagent: wire.chemical_reagent,
    timeFrame: wire.time_frame,
    position: wire.position,
  };
}

function mapAttachment(
  wire: WorkOrderAttachmentWire,
): WorkOrderAttachment {
  return {
    id: wire.id,
    name: wire.name,
    size: wire.size_bytes,
    addedAt: wire.added_at,
    contentType: wire.content_type,
    storageBackend: wire.storage_backend,
  };
}

function mapHistoryEntry(
  wire: WorkOrderStageHistoryWire,
): WorkOrderStageEntry {
  return {
    id: wire.id,
    stage: wire.to_stage,
    fromStage: wire.from_stage,
    byUserId: wire.changed_by_user_id ?? "",
    byUserName: wire.changed_by_name ?? "",
    byUserRole: wire.changed_by_role ?? "",
    at: wire.changed_at,
    note: wire.note ?? undefined,
  };
}

/**
 * Map a header row onto the domain model.
 *
 * A list row carries no children — the backend's `WorkOrderOut` has no
 * `test_rows` / `stage_history` / `attachments`. The domain model requires
 * them, so they are seeded empty. The detail route supplies the real ones.
 */
function mapWorkOrder(wire: WorkOrderWire): WorkOrder {
  return {
    id: wire.code,
    clientId: wire.client_id,
    clientName: wire.client_name,
    sampleType: wire.sample_type,
    sampleName: wire.sample_name,
    description: wire.description,
    requestedBy: wire.requested_by,
    aofNumber: wire.aof_number,
    receivedVia: wire.received_via,
    requestedAt: wire.requested_at ?? wire.created_at,
    stage: wire.stage,
    stageHistory: [],
    testRows: [],
    attachments: [],
    preparedByName: wire.prepared_by_name ?? "",
    preparedByPosition: wire.prepared_by_position ?? "",
    checkedByName: wire.checked_by_name ?? "",
    checkedByPosition: wire.checked_by_position ?? "",
    rejectionReason: wire.rejection_reason,
    createdAt: wire.created_at,
    updatedAt: wire.updated_at,
  };
}

/** Map the detail aggregate, whose children are populated. */
function mapWorkOrderDetail(wire: WorkOrderDetailWire): WorkOrder {
  return {
    ...mapWorkOrder(wire),
    testRows: wire.test_rows.map(mapTestRow),
    stageHistory: wire.stage_history.map(mapHistoryEntry),
    attachments: wire.attachments.map(mapAttachment),
  };
}

// ---------------------------------------------------------------------------
// Input → wire mapping
// ---------------------------------------------------------------------------

function rowToWire(row: WorkOrderRowDraft) {
  return {
    test_required: row.testRequired,
    technique_instrument: row.techniqueInstrument,
    status: row.status,
    reference: row.reference,
    number_of_samples: row.numberOfSamples,
    column_name: row.columnName,
    std: row.std,
    chemical_reagent: row.chemicalReagent,
    time_frame: row.timeFrame,
  };
}

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

export const httpWorkOrderRepository: WorkOrderRepository = {
  async list(query: WorkOrderQuery = {}): Promise<Result<Page<WorkOrder>>> {
    try {
      const page = await listClientRequests({
        q: query.search,
        stage: query.stage,
        client_id: query.clientId,
        date_from: query.fromDate,
        date_to: query.toDate,
        limit: query.limit,
        offset: query.offset,
      });
      return Ok({
        items: page.items.map(mapWorkOrder),
        total: page.pagination.total,
        limit: page.pagination.limit,
        offset: page.pagination.offset,
      });
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async get(id: string): Promise<Result<WorkOrder>> {
    try {
      return Ok(mapWorkOrderDetail(await getClientRequest(id)));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async create(
    input: CreateWorkOrderInput,
  ): Promise<Result<{ id: string }>> {
    try {
      const header = await createClientRequest({
        client_id: input.clientId,
        client_name: input.clientName,
        sample_type: input.sampleType,
        sample_name: input.sampleName,
        description: input.description,
        requested_by: input.requestedBy,
        aof_number: input.aofNumber,
        received_via: input.receivedVia,
        requested_at: input.requestedAt,
        prepared_by_name: input.preparedByName,
        prepared_by_position: input.preparedByPosition,
        checked_by_name: input.checkedByName,
        checked_by_position: input.checkedByPosition,
      });

      // The backend creates children through their own endpoints. A failure
      // here leaves a header with no rows — the adapter reports the error
      // rather than pretending the create succeeded.
      for (const row of input.testRows ?? []) {
        await createClientRequestTestRow(header.id, rowToWire(row));
      }
      // The attachments travel in ONE multipart request — the route accepts
      // a list of files and writes the rows in a single transaction.
      const files = (input.attachments ?? [])
        .map((a) => a.file)
        .filter((f): f is File => f instanceof File);
      if (files.length > 0) {
        await uploadClientRequestAttachments(header.id, files);
      }

      return Ok({ id: header.code });
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async update(
    id: string,
    patch: UpdateWorkOrderInput,
  ): Promise<Result<WorkOrder>> {
    try {
      const wire = await updateClientRequest(id, {
        client_id: patch.clientId,
        client_name: patch.clientName,
        sample_type: patch.sampleType,
        sample_name: patch.sampleName,
        description: patch.description,
        requested_by: patch.requestedBy,
        aof_number: patch.aofNumber,
        received_via: patch.receivedVia,
        requested_at: patch.requestedAt,
        prepared_by_name: patch.preparedByName,
        prepared_by_position: patch.preparedByPosition,
        checked_by_name: patch.checkedByName,
        checked_by_position: patch.checkedByPosition,
      });
      return Ok(mapWorkOrder(wire));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async transition(
    id: string,
    input: TransitionWorkOrderInput,
  ): Promise<Result<WorkOrderStageEntry>> {
    try {
      const wire = await transitionClientRequest(id, {
        to_stage: input.toStage,
        note: input.note ?? null,
        rejection_reason: input.rejectionReason ?? null,
      });
      return Ok(mapHistoryEntry(wire));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async listStageHistory(
    id: string,
  ): Promise<Result<WorkOrderStageEntry[]>> {
    try {
      const rows = await listClientRequestHistory(id);
      return Ok(rows.map(mapHistoryEntry));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async listTestRows(
    id: string,
  ): Promise<Result<WorkOrderTestRow[]>> {
    try {
      const rows = await listClientRequestTestRows(id);
      return Ok(rows.map(mapTestRow));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async addTestRow(
    id: string,
    row: WorkOrderRowDraft,
  ): Promise<Result<WorkOrderTestRow>> {
    try {
      const wire = await createClientRequestTestRow(id, rowToWire(row));
      return Ok(mapTestRow(wire));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async updateTestRow(
    id: string,
    rowId: string,
    row: WorkOrderRowDraft,
  ): Promise<Result<WorkOrderTestRow>> {
    try {
      const wire = await updateClientRequestTestRow(id, rowId, rowToWire(row));
      return Ok(mapTestRow(wire));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async removeTestRow(
    id: string,
    rowId: string,
  ): Promise<Result<void>> {
    try {
      await deleteClientRequestTestRow(id, rowId);
      return Ok(undefined as void);
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async listAttachments(
    id: string,
  ): Promise<Result<WorkOrderAttachment[]>> {
    try {
      const rows = await listClientRequestAttachments(id);
      return Ok(rows.map(mapAttachment));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async removeAttachment(
    id: string,
    attachmentId: string,
  ): Promise<Result<void>> {
    try {
      await deleteClientRequestAttachment(id, attachmentId);
      return Ok(undefined as void);
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async uploadAttachments(
    id: string,
    files: File[],
  ): Promise<Result<WorkOrderAttachment[]>> {
    if (files.length === 0) return Ok([]);
    try {
      // Every file travels in ONE multipart request — the backend writes the
      // attachment rows in a single transaction, so a failure never leaves
      // the request with half its files attached.
      const rows = await uploadClientRequestAttachments(id, files);
      return Ok(rows.map(mapAttachment));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async downloadAttachment(
    id: string,
    attachmentId: string,
  ): Promise<Result<string>> {
    try {
      const blob = await downloadClientRequestAttachment(id, attachmentId);
      // The endpoint is Bearer-authenticated, so the bytes have to be
      // fetched here and handed to the browser as an object URL.
      return Ok(URL.createObjectURL(blob));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async previewAttachment(
    id: string,
    attachmentId: string,
  ): Promise<Result<AttachmentContent>> {
    try {
      const blob = await downloadClientRequestAttachment(id, attachmentId);
      // The blob's type is the server's echo of the stored MIME type. The
      // caller already holds the attachment row, which is the source of
      // truth for the name and the declared content type.
      return Ok({
        blob,
        contentType: blob.type || null,
        name: "",
        size: blob.size,
      });
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async listStages(): Promise<
    Result<WorkOrderStageCatalogueEntry[]>
  > {
    try {
      const rows = await listClientRequestStages();
      return Ok(
        rows.map((row) => ({
          value: row.value,
          order: row.order,
          nextStages: row.next_stages,
          isTeDecision: row.is_te_decision,
        })),
      );
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },
};
