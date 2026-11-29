// EN source of truth for the client-requests vertical. The AR table below is
// typed `typeof` this file, so a missing key in `client-requests.ar.ts` is a
// compile error rather than a runtime "undefined" in the UI.
//
// These labels REPLACE the duplicated `STAGE_LABEL_EN` / `STAGE_LABEL_AR`
// records that used to live in `pages/client-requests/index.tsx` and
// `pages/client-requests/[id].tsx`. Those two copies had already drifted —
// `te_pending` read "TE Pending" in one and "TE Pending Approval" in the
// other — so a single source was needed.

export const clientRequestsLabels = {
  // --- page headers ---
  title: "Client Requests",
  subtitle: "Pre-sample client request pipeline.",
  newRequest: "New Client Request",

  // --- stage catalogue ---
  stages: {
    client_requested: "Client Requested",
    csr_drafting: "CSR Drafting TE",
    te_pending: "TE Pending Approval",
    te_approved: "TE Approved",
    te_rejected: "TE Rejected",
    quotation_drafting: "Quotation Drafting",
    sales_order_pending: "Sales Order Pending",
    sales_order_confirmed: "Sales Order Confirmed",
    ready_for_receiving: "Ready for Receiving",
  },

  // --- received via ---
  receivedVia: {
    email: "Email",
    phone: "Phone",
    in_person: "In-Person",
    portal: "Portal",
  },

  // --- test-row status ---
  testStatus: {
    applicable: "Applicable",
    not_applicable: "Not Applicable",
    applicable_need_samples: "Applicable (need samples)",
    applicable_two_samples_per_day: "Applicable (2 samples per day)",
    applicable_need_requirements: "Applicable (need some requirements)",
    outsource: "Outsource",
  },

  // --- list page ---
  searchPlaceholder: "Search by ID, client, AOF no.",
  allStages: "All stages",
  noRequests: "No client requests.",
  columnId: "ID",
  columnClient: "Client",
  columnSample: "Sample",
  columnAof: "AOF No.",
  columnStage: "Stage",
  columnRequested: "Requested",
  columnActions: "Actions",
  startTeDraft: "Start TE draft",
  teDraftStarted: "TE draft started for {{id}}",
  edit: "Edit",
  editRequest: "Edit request",
  editDescription:
    "Update the request's details. The pipeline stage is not editable here — it moves only through the stage transitions.",
  editSave: "Save changes",
  editSaved: "Request {{id}} updated.",
  editFailed: "Failed to update the request.",
  editClientRequired: "A client name is required.",

  // --- detail page ---
  requestInfo: "Request info",
  tests: "Tests",
  attachments: "Attachments",
  stageHistory: "Stage history",
  notFound: "Work order not found.",
  sendToTe: "Send to TE",
  sentToTe: "Sent to TE for review.",
  stageAdvanced: "Stage advanced.",
  startTeDraftLong: "Start TE draft",
  rejectionReason: "Rejection reason:",
  noTestsYet:
    "No tests yet. The required tests will be added during Technical Evaluation.",
  preparedBy: "Prepared by",
  checkedBy: "Checked by",
  goToTechnicalEvaluation: "Go to Technical Evaluation →",
  teFollowUpNote:
    "Once TE approves, CSR proceeds to build the quotation.",

  // --- detail fields ---
  fieldClient: "Client",
  fieldSampleType: "Sample type",
  fieldSampleName: "Sample name",
  fieldDescription: "Description",
  fieldRequestedBy: "Requested by",
  fieldAofNumber: "AOF No.",
  fieldReceivedVia: "Received via",
  fieldRequestedAt: "Requested at",

  // --- new-request form ---
  newTitle: "New Client Request",
  clientAndSample: "Client & Sample",
  requestMetadata: "Request Info",
  signatures: "Signatures",
  fieldPreparedByName: "Prepared by (name)",
  fieldPreparedByPosition: "Position",
  fieldCheckedByName: "Checked by (name)",
  fieldCheckedByPosition: "Position",
  attachmentsHelp:
    "Attach the documents the client sent with the request (e.g. the request letter or sample photos).",
  saveAsRequest: "Save as Request",
  saveAndStartTeDraft: "Save & Start TE Draft",
  fillClientAndSample: "Please fill in client and sample name.",
  requestedByRequired: "Please fill in the 'Requested by' field.",
  createFailed: "Failed to create request.",
  created: "Request {{id}} created.",

  // --- attachment picker / list ---
  attachmentDropHere: "Drop files here or click to browse",
  attachmentFormats: "PDF, DOC, DOCX, XLS, XLSX, TXT, CSV, JPG, PNG",
  attachmentBrowse: "Browse files",
  attachmentRemove: "Remove",
  /** `{{count}}` is the number of picked files. */
  attachmentCount: "{{count}} file(s) attached",
  attachmentEmpty: "No files attached yet.",
  attachmentTooLarge: "File size exceeds the 10 MB limit",
  attachmentBadType: "Unsupported file type",
  attachmentDuplicate: "This file has already been added",
  attachmentNoAttachments: "No attachments",
  attachmentDownload: "Download",
  attachmentDownloadFailed: "Failed to download the attachment.",
  attachmentView: "View",
  attachmentViewFailed: "Failed to load the attachment for preview.",
  attachmentPreviewUnsupported:
    "Preview is not available for this file type. Please download it.",
  attachmentPreviewLoading: "Loading preview…",
  attachmentPreviewClose: "Close",
  attachmentPreviewSize: "Size",
  attachmentUploadFailed: "Failed to upload the attachment.",
  attachmentUploading: "Uploading attachments…",
  attachmentUploaded: "Attachments uploaded.",

  // --- errors ---
  notAuthorized: "Not authorized.",
  notAuthorizedToView: "Not authorized to view this page.",
  notAuthorizedToCreate: "Not authorized to create client requests.",
};

/**
 * Keys are structural; values widen to `string`.
 *
 * Using `typeof clientRequestsLabels` directly would pin each value to its
 * English *literal* ("Client Requests"), and the Arabic table could never
 * satisfy it. The recursive `Widen` below keeps the compile-time guarantee
 * we actually want — every key must exist, including the nested
 * `stages` / `receivedVia` / `testStatus` maps — while letting each language
 * supply its own text.
 *
 * A plain mapped type (`{ [K in keyof T]: string }`) would NOT work here: it
 * collapses the nested objects into `string` too, which is why the nested
 * maps are widened separately.
 */
type Widen<T> = {
  [K in keyof T]: T[K] extends string ? string : Widen<T[K]>;
};

export type ClientRequestsLabels = Widen<typeof clientRequestsLabels>;
