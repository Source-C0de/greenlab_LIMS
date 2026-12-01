/**
 * Labels for the Profile vertical — the "Personal Information" section of
 * the Settings page.
 *
 * Only the SIGNATURE block lives here for now. The rest of the Settings
 * page still carries its own hardcoded English strings; migrating them is
 * a separate piece of work, and mixing the two here would blur which
 * strings are guaranteed bilingual.
 */
export const profileLabels = {
  // --- Signature block ---
  signatureTitle: "Signature",
  signatureDescription:
    "Add a signature image that is used when you approve or sign laboratory documents. PNG, JPEG or WEBP, up to 2 MB.",
  signatureChoose: "Choose image",
  signatureChange: "Replace image",
  signatureRemove: "Remove signature",
  signatureUploading: "Uploading…",
  signatureRemoving: "Removing…",
  signatureUploaded: "Signature uploaded.",
  signatureRemoved: "Signature removed.",
  signatureLoadFailed: "The signature could not be loaded.",
  signatureTooLarge: "The file is too large. The maximum size is 2 MB.",
  signatureBadType: "Only PNG, JPEG and WEBP images are accepted.",
  signatureAlt: "Your uploaded signature",
} as const;

/**
 * Widen the literal string types to `string`.
 *
 * Without this, `typeof profileLabels` pins every value to its exact
 * literal, and the Arabic table — which must supply DIFFERENT text for the
 * same keys — would not type-check against it.
 */
type Widen<T> = {
  [K in keyof T]: T[K] extends string ? string : Widen<T[K]>;
};

export type ProfileLabels = Widen<typeof profileLabels>;
