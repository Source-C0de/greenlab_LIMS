/**
 * In-memory `WorkOrderRepository` adapter.
 *
 * Implements the port declared in `domain/workOrder/ports.ts` against the
 * mutable work-order store that the client-request and technical-evaluation
 * pages have used since before the ports existed.
 *
 * The store stays where it is (`infrastructure/mock/data/workOrderStore.ts`)
 * and this adapter *wraps* it — the same arrangement the sample repository
 * uses. The store lives in infrastructure rather than presentation precisely
 * so this adapter is possible: infrastructure may not depend on presentation,
 * and the layering guard refuses the import.
 *
 * The adapter is the mock mode's implementation of the same contract the HTTP
 * adapter implements, so the two stay behaviourally comparable: both honour
 * the same filters, the same pagination and the same stage machine.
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
import {
  WORK_ORDER_STAGES,
  WORK_ORDER_TRANSITIONS,
  TE_DECISION_STAGES,
  WORK_ORDER_TEST_STATUSES,
} from "@/domain/workOrder/model";
import { Err, Ok, notFound, validationFailed } from "@/domain/shared/result";
import type { Result } from "@/domain/shared/result";
import { paginate } from "@/domain/shared/pagination";
import type { Page } from "@/domain/shared/pagination";

import {
  workOrdersStore,
  notifyWorkOrdersChanged,
  nextWorkOrderId,
} from "@/infrastructure/mock/data/workOrderStore";

// ---------------------------------------------------------------------------
// Filtering
// ---------------------------------------------------------------------------

/**
 * Case-insensitive substring match across the fields the client-requests
 * list page actually searches. Kept here (not in the page) so the HTTP
 * adapter can reproduce identical semantics against the server's `q`
 * parameter.
 */
function matchesSearch(wo: WorkOrder, needle: string): boolean {
  const hay = [
    wo.id,
    wo.clientName,
    wo.sampleName,
    wo.aofNumber,
    wo.description,
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(needle);
}

/**
 * Apply a `WorkOrderQuery` to the full store. Exported so the list page can
 * use the *same* filter predicate for its client-side passes without
 * duplicating the rules.
 */
export function filterWorkOrders(
  query: WorkOrderQuery,
  source: readonly WorkOrder[] = workOrdersStore,
): WorkOrder[] {
  const needle = query.search?.trim().toLowerCase() ?? "";

  return source.filter((wo) => {
    if (needle && !matchesSearch(wo, needle)) return false;
    if (query.stage && wo.stage !== query.stage) return false;
    if (query.clientId && wo.clientId !== query.clientId) return false;
    if (query.fromDate && wo.requestedAt < query.fromDate) return false;
    if (query.toDate && wo.requestedAt > query.toDate) return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// Id minting
// ---------------------------------------------------------------------------

let rowCounter = 100;
function nextRowId(): string {
  return `WOTR-${String(rowCounter++).padStart(3, "0")}`;
}

let attachmentCounter = 1;
function nextAttachmentId(): string {
  return `ATT-${String(attachmentCounter++).padStart(3, "0")}`;
}

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

export const mockWorkOrderRepository: WorkOrderRepository = {
  async list(query: WorkOrderQuery = {}): Promise<Result<Page<WorkOrder>>> {
    const matching = filterWorkOrders(query);
    return Ok(paginate(matching, query));
  },

  async get(id: string): Promise<Result<WorkOrder>> {
    const wo = workOrdersStore.find((w) => w.id === id);
    if (!wo) return Err(notFound(`Work order ${id} not found`));
    return Ok(wo);
  },

  async create(input: CreateWorkOrderInput): Promise<Result<{ id: string }>> {
    if (!input.clientName?.trim()) {
      return Err(validationFailed("A client name is required."));
    }

    const now = new Date().toISOString();
    // The defaults mirror the backend's `WorkOrderBase` schema, so a record
    // created in mock mode and one created through the API carry the same
    // values for the same input.
    const wo: WorkOrder = {
      id: nextWorkOrderId(),
      clientId: input.clientId ?? null,
      clientName: input.clientName,
      sampleType: input.sampleType ?? "",
      sampleName: input.sampleName ?? "",
      description: input.description ?? "",
      requestedBy: input.requestedBy ?? "",
      aofNumber: input.aofNumber ?? "NA",
      receivedVia: input.receivedVia ?? "email",
      requestedAt: input.requestedAt ?? now,
      stage: "client_requested",
      stageHistory: [
        {
          stage: "client_requested",
          byUserId: "R-001",
          byUserName: "CSR",
          byUserRole: "receptionist",
          at: now,
        },
      ],
      testRows: (input.testRows ?? []).map((r, index) => ({
        ...r,
        id: nextRowId(),
        position: index,
      })),
      attachments: (input.attachments ?? []).map((a) => ({
        ...a,
        id: nextAttachmentId(),
        addedAt: now,
      })),
      preparedByName: input.preparedByName ?? "",
      preparedByPosition: input.preparedByPosition ?? "",
      checkedByName: input.checkedByName ?? "",
      checkedByPosition: input.checkedByPosition ?? "",
    };

    workOrdersStore.push(wo);
    notifyWorkOrdersChanged();
    return Ok({ id: wo.id });
  },

  async update(
    id: string,
    patch: UpdateWorkOrderInput,
  ): Promise<Result<WorkOrder>> {
    const index = workOrdersStore.findIndex((w) => w.id === id);
    if (index === -1) return Err(notFound(`Work order ${id} not found`));
    const existing = workOrdersStore[index];
    // The store is mutated in place by design — `findWorkOrder` returns the
    // live object and callers hold references to it. Replacing the array slot
    // would break those references, so the existing object is patched
    // field-by-field and kept.
    //
    // `undefined` values are DROPPED first. `JSON.stringify` omits them, so
    // the HTTP adapter never puts one on the wire — but `Object.assign`
    // would happily set the field to `undefined`, wiping a value the caller
    // never meant to change. Filtering here keeps the two adapters
    // behaviourally comparable.
    Object.assign(
      existing,
      Object.fromEntries(
        Object.entries(patch).filter(([, value]) => value !== undefined),
      ),
    );
    notifyWorkOrdersChanged();
    return Ok(existing);
  },

  async transition(
    id: string,
    input: TransitionWorkOrderInput,
  ): Promise<Result<WorkOrderStageEntry>> {
    const index = workOrdersStore.findIndex((w) => w.id === id);
    if (index === -1) return Err(notFound(`Work order ${id} not found`));
    const wo = workOrdersStore[index];

    // The same rules the backend enforces, so the mock and the API behave
    // alike. The backend is the authority; this copy keeps mock mode honest.
    const allowed = WORK_ORDER_TRANSITIONS[wo.stage];
    if (!allowed.includes(input.toStage)) {
      return Err(
        validationFailed(
          `Cannot move a work order from ${wo.stage} to ${input.toStage}.`,
        ),
      );
    }
    if (input.toStage === "te_rejected" && !input.rejectionReason?.trim()) {
      return Err(validationFailed("A rejection reason is required."));
    }
    if (input.rejectionReason && input.toStage !== "te_rejected") {
      return Err(
        validationFailed(
          "A rejection reason is only accepted for the te_rejected stage.",
        ),
      );
    }

    const now = new Date().toISOString();
    const from = wo.stage;
    wo.stage = input.toStage;

    if (input.toStage === "te_rejected" && input.rejectionReason) {
      wo.rejectionReason = input.rejectionReason;
    }
    if (input.toStage === "te_approved") {
      wo.rejectionReason = undefined;
    }

    const entry: WorkOrderStageEntry = {
      stage: input.toStage,
      fromStage: from,
      byUserId: "R-001",
      byUserName: "Actor",
      byUserRole: "receptionist",
      at: now,
      note: input.note,
    };
    wo.stageHistory = [...wo.stageHistory, entry];

    notifyWorkOrdersChanged();
    return Ok(entry);
  },

  async listStageHistory(
    id: string,
  ): Promise<Result<WorkOrderStageEntry[]>> {
    const wo = workOrdersStore.find((w) => w.id === id);
    if (!wo) return Err(notFound(`Work order ${id} not found`));
    return Ok([...wo.stageHistory]);
  },

  async listTestRows(id: string): Promise<Result<WorkOrderTestRow[]>> {
    const wo = workOrdersStore.find((w) => w.id === id);
    if (!wo) return Err(notFound(`Work order ${id} not found`));
    return Ok([...wo.testRows]);
  },

  async addTestRow(
    id: string,
    row: WorkOrderRowDraft,
  ): Promise<Result<WorkOrderTestRow>> {
    const index = workOrdersStore.findIndex((w) => w.id === id);
    if (index === -1) return Err(notFound(`Work order ${id} not found`));
    const newRow: WorkOrderTestRow = {
      ...row,
      id: nextRowId(),
      position: workOrdersStore[index].testRows.length,
    };
    workOrdersStore[index].testRows = [
      ...workOrdersStore[index].testRows,
      newRow,
    ];
    notifyWorkOrdersChanged();
    return Ok(newRow);
  },

  async updateTestRow(
    id: string,
    rowId: string,
    row: WorkOrderRowDraft,
  ): Promise<Result<WorkOrderTestRow>> {
    const index = workOrdersStore.findIndex((w) => w.id === id);
    if (index === -1) return Err(notFound(`Work order ${id} not found`));
    let updated: WorkOrderTestRow | null = null;
    workOrdersStore[index].testRows = workOrdersStore[index].testRows.map(
      (r) => {
        if (r.id !== rowId) return r;
        updated = { ...row, id: r.id, position: r.position };
        return updated;
      },
    );
    if (!updated) return Err(notFound(`Test row ${rowId} not found`));
    notifyWorkOrdersChanged();
    return Ok(updated);
  },

  async removeTestRow(
    id: string,
    rowId: string,
  ): Promise<Result<void>> {
    const index = workOrdersStore.findIndex((w) => w.id === id);
    if (index === -1) return Err(notFound(`Work order ${id} not found`));
    const before = workOrdersStore[index].testRows.length;
    workOrdersStore[index].testRows = workOrdersStore[index].testRows.filter(
      (r) => r.id !== rowId,
    );
    if (workOrdersStore[index].testRows.length === before) {
      return Err(notFound(`Test row ${rowId} not found`));
    }
    notifyWorkOrdersChanged();
    return Ok(undefined as void);
  },

  async listAttachments(id: string): Promise<Result<WorkOrderAttachment[]>> {
    const wo = workOrdersStore.find((w) => w.id === id);
    if (!wo) return Err(notFound(`Work order ${id} not found`));
    return Ok([...(wo.attachments ?? [])]);
  },

  async removeAttachment(
    id: string,
    attachmentId: string,
  ): Promise<Result<void>> {
    const index = workOrdersStore.findIndex((w) => w.id === id);
    if (index === -1) return Err(notFound(`Work order ${id} not found`));
    const before = (workOrdersStore[index].attachments ?? []).length;
    workOrdersStore[index].attachments = (
      workOrdersStore[index].attachments ?? []
    ).filter((a) => a.id !== attachmentId);
    if ((workOrdersStore[index].attachments ?? []).length === before) {
      return Err(notFound(`Attachment ${attachmentId} not found`));
    }
    notifyWorkOrdersChanged();
    return Ok(undefined as void);
  },

  async uploadAttachments(
    id: string,
    files: File[],
  ): Promise<Result<WorkOrderAttachment[]>> {
    const index = workOrdersStore.findIndex((w) => w.id === id);
    if (index === -1) return Err(notFound(`Work order ${id} not found`));
    if (files.length === 0) return Ok([]);

    // The mock stores the metadata only — it has no object storage behind
    // it, exactly like the seeded attachments.
    const created = files.map((file) => ({
      id: nextAttachmentId(),
      name: file.name,
      size: file.size,
      contentType: file.type || null,
      storageBackend: "disk",
      addedAt: new Date().toISOString(),
    }));
    workOrdersStore[index].attachments = [
      ...(workOrdersStore[index].attachments ?? []),
      ...created,
    ];
    notifyWorkOrdersChanged();
    return Ok(created);
  },

  async downloadAttachment(
    id: string,
    attachmentId: string,
  ): Promise<Result<string>> {
    const wo = workOrdersStore.find((w) => w.id === id);
    if (!wo) return Err(notFound(`Work order ${id} not found`));
    const attachment = (wo.attachments ?? []).find(
      (a) => a.id === attachmentId,
    );
    if (!attachment) {
      return Err(notFound(`Attachment ${attachmentId} not found`));
    }
    // The mock has no bytes to serve — hand back an empty file so the
    // download flow still behaves the same way in mock mode.
    const blob = new Blob([], { type: attachment.contentType ?? undefined });
    return Ok(URL.createObjectURL(blob));
  },

  async previewAttachment(
    id: string,
    attachmentId: string,
  ): Promise<Result<AttachmentContent>> {
    const wo = workOrdersStore.find((w) => w.id === id);
    if (!wo) return Err(notFound(`Work order ${id} not found`));
    const attachment = (wo.attachments ?? []).find(
      (a) => a.id === attachmentId,
    );
    if (!attachment) {
      return Err(notFound(`Attachment ${attachmentId} not found`));
    }
    // The mock has no bytes to serve — hand back an empty file with the
    // right MIME type so the preview UI still picks the right renderer.
    const blob = new Blob([], { type: attachment.contentType ?? undefined });
    return Ok({
      blob,
      contentType: attachment.contentType ?? null,
      name: attachment.name,
      size: attachment.size,
    });
  },

  async listStages(): Promise<Result<WorkOrderStageCatalogueEntry[]>> {
    return Ok(
      WORK_ORDER_STAGES.map((stage, order) => ({
        value: stage,
        order,
        nextStages: WORK_ORDER_TRANSITIONS[stage],
        isTeDecision: (TE_DECISION_STAGES as readonly string[]).includes(stage),
      })),
    );
  },
};

export { WORK_ORDER_TEST_STATUSES };
