import type { Language } from "@/shared/lib/types";
import { profileLabels, type ProfileLabels } from "./profile.en";
import { profileLabelsAr } from "./profile.ar";

/** Barrel for the profile vertical — the only import surface pages should use. */
export const profileLabelsByLanguage = {
  en: profileLabels,
  ar: profileLabelsAr,
} as const satisfies Readonly<Record<Language, ProfileLabels>>;

export type { ProfileLabels } from "./profile.en";
