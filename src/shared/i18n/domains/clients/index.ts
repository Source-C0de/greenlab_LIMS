import type { Language } from "@/shared/lib/types";
import { clientsLabels } from "./clients.en";
import { clientsLabelsAr } from "./clients.ar";

/** Barrel for the clients vertical — the only import surface pages should use. */
export const clientsLabelsByLanguage = {
  en: clientsLabels,
  ar: clientsLabelsAr,
} as const satisfies Readonly<Record<Language, typeof clientsLabels>>;

export type { ClientsLabels } from "./clients.en";
