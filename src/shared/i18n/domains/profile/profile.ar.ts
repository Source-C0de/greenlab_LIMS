import type { ProfileLabels } from "./profile.en";

/**
 * The Arabic table for the Profile vertical.
 *
 * Typed against the EN source, so a key missing here (or a typo in a key
 * name) is a COMPILE error rather than a runtime `undefined`.
 */
export const profileLabelsAr: ProfileLabels = {
  signatureTitle: "التوقيع",
  signatureDescription:
    "أضف صورة توقيع تُستخدم عند اعتمادك أو توقيعك على مستندات المختبر. بصيغة PNG أو JPEG أو WEBP، بحد أقصى 2 ميجابايت.",
  signatureChoose: "اختر صورة",
  signatureChange: "استبدال الصورة",
  signatureRemove: "إزالة التوقيع",
  signatureUploading: "جارٍ الرفع…",
  signatureRemoving: "جارٍ الإزالة…",
  signatureUploaded: "تم رفع التوقيع.",
  signatureRemoved: "تمت إزالة التوقيع.",
  signatureLoadFailed: "تعذّر تحميل التوقيع.",
  signatureTooLarge: "حجم الملف كبير جدًا. الحد الأقصى هو 2 ميجابايت.",
  signatureBadType: "يُقبل فقط ملفات PNG وJPEG وWEBP.",
  signatureAlt: "التوقيع الذي رفعته",
};
