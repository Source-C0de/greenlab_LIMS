// EN source of truth for the specifications vertical. The AR table is typed
// `typeof` this file, so a missing key in `specifications.ar.ts` is a compile
// error rather than a runtime "undefined" in the UI.
//
// These labels REPLACE the inline `isRtl ? "..." : "..."` ternaries that used
// to live on the specification pages. The specification pages are being
// rewritten to read through the `SpecificationRepository` port, so their
// strings move into a namespace at the same time.
//
// NOTE: the workspace PUKU.md hard rule is "Bilingual EN/AR pairs are mandatory
// for every user-facing string" — the per-vertical layout in
// `shared/i18n/types.ts` is described there as a migration target, but the
// pairing itself is the rule.

export const specificationsLabels = {
  // --- list page ---
  title: "Specification Management",
  subtitle: "Configure and manage product specifications and test standards",
  addSpecification: "Add Specification",
  filter: "Filter",
  export: "Export",
  totalSpecs: "Total Specs",
  totalParameters: "Total Parameters",
  totalTests: "Total Tests",
  searchPlaceholder: "Search specifications...",
  columnCode: "Spec Code",
  columnName: "Specification Name",
  columnIssuanceDate: "Issuance Date",
  columnParameters: "Parameters",
  columnTests: "Tests",
  columnActions: "Actions",
  view: "View",
  edit: "Edit",
  delete: "Delete",
  close: "Close",
  cancel: "Cancel",

  // --- view dialog ---
  issuanceDate: "Issuance Date",
  /** `{{count}}` is the number of parameters. */
  parametersCount: "Parameters ({{count}})",
  noParameters: "No parameters",
  /** `{{count}}` is the number of tests. */
  testsCount: "Tests ({{count}})",

  // --- delete dialog ---
  confirmDelete: "Confirm Delete",
  confirmDeleteBody:
    "Are you sure you want to delete specification {{code}}? This action cannot be undone.",
  deleteFailed: "Failed to delete specification {{code}}.",
  deletedSuccessfully: "Specification {{code}} deleted.",

  // --- form page ---
  editTitle: "Edit Specification: {{code}}",
  addTitle: "Add New Specification",
  editSubtitle: "Update the basic information for this specification",
  addSubtitle: "Create a new quality standard for products and materials",
  basicInformation: "Basic Information",
  basicInformationHelp: "Specification code, name, and issuance date.",
  fieldCode: "Specification Code",
  fieldName: "Specification Name",
  fieldIssuanceDate: "Issuance Date",
  namePlaceholder: "e.g. Drinking Water Standard",
  parametersAndTestsTitle: "Test Parameters and Tests",
  parametersAndTestsBody:
    "Test parameters and tests are managed in the Test List. Link this specification to tests from the test edit screen.",
  save: "Save",
  fillRequiredFields: "Please fill in all required fields.",
  saveFailed: "Failed to save specification {{code}}.",
  savedSuccessfully: "Specification {{code}} saved successfully.",
  updatedSuccessfully: "Specification {{code}} updated successfully.",
  loadFailed: "Failed to load specification.",

  // --- approval queue ---
  approvalTitle: "Specification Approval Queue",
  approvalSubtitle:
    "Review and authorize new or updated product specifications",
  approvalSearchPlaceholder: "Search pending requests...",
  columnProduct: "Product",
  columnDate: "Date",
  approve: "Approve",
  reject: "Reject",
  approvedSuccessfully: "Specification {{code}} approved.",
  rejectedSuccessfully: "Specification {{code}} rejected.",
  decideFailed: "Failed to update specification {{code}}.",

  // --- shared ---
  loading: "Loading...",
};

/**
 * Keys are structural; values widen to `string`.
 *
 * Using `typeof specificationsLabels` directly would pin each value to its
 * English *literal*, and the Arabic table could never satisfy it. The
 * recursive `Widen` keeps the compile-time guarantee we actually want — every
 * key must exist — while letting each language supply its own text.
 */
type Widen<T> = {
  [K in keyof T]: T[K] extends string ? string : Widen<T[K]>;
};

export type SpecificationsLabels = Widen<typeof specificationsLabels>;
