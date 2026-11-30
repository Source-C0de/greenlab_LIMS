// EN source of truth for the clients vertical. The AR table below is typed
// `typeof` this file, so a missing key in `clients.ar.ts` is a compile error
// rather than a runtime "undefined" in the UI.
//
// THE CONTACT-BLOCK LABELS ARE CANONICAL. They are copied verbatim from
// `presentation/components/features/quotations/QuotationPreview.tsx` — the
// printed quotation's CUSTOMER block — so the SPA's client form and the PDF
// a client receives describe the same company with the same words.
//
// `QuotationPreview.tsx` keeps its own local `LABELS` object on purpose: it
// is a print document with pinned EN/AR pairs and its own direction rules,
// and importing page i18n into it would couple two unrelated concerns. The
// two files point at each other so the wording cannot drift again.
//
// `ClientPicker.tsx` (the quotation wizard's inline "add new client" form)
// also collects these fields and now uses the same wording.

export const clientsLabels = {
  // --- page headers ---
  title: "Clients Directory",
  subtitle: "Manage laboratory clients and billing details",
  addClient: "Add Client",

  // --- the client contact block ---
  // The canonical field labels. `mobile` is the client's mobile number,
  // which the backend stores in `contact_phone`.
  mobile: "Mobile",
  building: "Building",
  address: "Address",
  city: "City",
  area: "Area",
  postalCode: "Post code",
  country: "Country",
  vatNo: "VAT Ref.",

  // --- the "add client" dialog ---
  addNewTitle: "Add New Client",
  addNewDescription:
    "Register a new corporate client for laboratory services.",
  companyName: "Company Name",
  contactPerson: "Contact Person",
  email: "Email",
  contactBlockHeading: "Client Information",
  cancel: "Cancel",
  creating: "Creating...",
  createClient: "Create Client",
  createdSuccessfully: "Client added successfully",

  // --- the "edit client" dialog ---
  // Opened from the "Edit Profile" button in the manage sheet. Same fields
  // as the add dialog, so the same canonical contact-block labels apply.
  editTitle: "Edit Client",
  editDescription: "Update this client's information.",
  saving: "Saving...",
  saveChanges: "Save Changes",
  updatedSuccessfully: "Client updated successfully",

  // --- the clients table ---
  columnName: "Client Name",
  columnContact: "Contact",
  columnLocation: "Location",
  columnActions: "",
  manage: "Manage",
  notSpecified: "Not specified",
  searchPlaceholder: "Search clients...",

  // --- the "manage client" sheet ---
  manageTitle: "Manage Client",
  manageDescription:
    "View and manage settings for this client account.",
  accountInformation: "Account Information",
  contactEmail: "Contact Email",
  editProfile: "Edit Profile",
  deactivate: "Deactivate",
};

/**
 * Keys are structural; values widen to `string`.
 *
 * Using `typeof clientsLabels` directly would pin each value to its English
 * *literal* ("Mobile"), and the Arabic table could never satisfy it. The
 * recursive `Widen` below keeps the compile-time guarantee we actually want
 * — every key must exist — while letting each language supply its own text.
 *
 * Copied from `client-requests.en.ts`, where the same reasoning applies.
 */
type Widen<T> = {
  [K in keyof T]: T[K] extends string ? string : Widen<T[K]>;
};

export type ClientsLabels = Widen<typeof clientsLabels>;
