// =========================================================================
// Work-order pipeline hook types
// =========================================================================
// The domain types live in `@/domain/workOrder/model` — infrastructure and
// presentation both depend on the domain, never the reverse. This file only
// declares the *input* shapes the presentation hooks take.

import type {
  AttachmentDraft,
  WorkOrder,
  WorkOrderAttachment,
  WorkOrderReceivedVia,
  WorkOrderRole,
  WorkOrderRowDraft,
  WorkOrderStage,
  WorkOrderTestRow,
} from "@/domain/workOrder/model";

export interface CreateWorkOrderInput {
  /** The linked client, or `null` for a manually entered client. */
  clientId: string | null;
  /** Display name; the backend requires this so a request is never anonymous. */
  clientName?: string;
  sampleType: string;
  sampleName: string;
  description: string;
  requestedBy: string;
  aofNumber: string;
  receivedVia: WorkOrderReceivedVia;
  requestedAt: string;
  testRows: WorkOrderRowDraft[];
  /**
   * Files attached to the request. The draft carries the `File` itself —
   * the bytes are uploaded to storage on save.
   */
  attachments?: AttachmentDraft[];
  preparedByName: string;
  preparedByPosition: string;
  checkedByName: string;
  checkedByPosition: string;
}

export interface AdvanceWorkOrderInput {
  workOrderId: string;
  toStage: WorkOrderStage;
  note?: string;
  rejectionReason?: string;
}

export interface AddTestRowInput {
  workOrderId: string;
  row: WorkOrderRowDraft;
}

export interface UpdateTestRowInput {
  workOrderId: string;
  rowId: string;
  row: WorkOrderRowDraft;
}

export interface DeleteTestRowInput {
  workOrderId: string;
  rowId: string;
}

export interface WorkOrderActor {
  userId: string;
  userName: string;
  role: WorkOrderRole;
}

export type {
  WorkOrder,
  WorkOrderAttachment,
  WorkOrderReceivedVia,
  WorkOrderRole,
  WorkOrderRowDraft,
  WorkOrderStage,
  WorkOrderTestRow,
};
