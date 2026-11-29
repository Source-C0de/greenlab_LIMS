import type { Language } from "@/shared/lib/types";
import { specificationsLabels } from "./specifications.en";
import { specificationsLabelsAr } from "./specifications.ar";

/** Barrel for the specifications vertical — the only import surface pages should use. */
export const specificationsLabelsByLanguage = {
  en: specificationsLabels,
  ar: specificationsLabelsAr,
} as const satisfies Readonly<Record<Language, typeof specificationsLabels>>;

export type { SpecificationsLabels } from "./specifications.en";
