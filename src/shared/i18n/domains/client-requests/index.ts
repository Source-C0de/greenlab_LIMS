import type { Language } from "@/shared/lib/types";
import { clientRequestsLabels } from "./client-requests.en";
import { clientRequestsLabelsAr } from "./client-requests.ar";

/** Barrel for the client-requests vertical — the only import surface pages should use. */
export const clientRequestsLabelsByLanguage = {
  en: clientRequestsLabels,
  ar: clientRequestsLabelsAr,
} as const satisfies Readonly<Record<Language, typeof clientRequestsLabels>>;

export type { ClientRequestsLabels } from "./client-requests.en";
