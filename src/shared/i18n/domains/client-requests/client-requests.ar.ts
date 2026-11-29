// Arabic table for the client-requests vertical.
// Typed against the EN source so a missing or misspelled key fails the build.
import type { ClientRequestsLabels } from "./client-requests.en";

export const clientRequestsLabelsAr: ClientRequestsLabels = {
  // --- page headers ---
  title: "طلبات العملاء",
  subtitle: "إدارة طلبات العملاء قبل وصول العينة.",
  newRequest: "طلب جديد",

  // --- stage catalogue ---
  stages: {
    client_requested: "طلب العميل",
    csr_drafting: "مسودة فنية من خدمة العملاء",
    te_pending: "بانتظار الموافقة الفنية",
    te_approved: "اعتمدت التقييم الفني",
    te_rejected: "رفض التقييم الفني",
    quotation_drafting: "مسودة عرض السعر",
    sales_order_pending: "بانتظار أمر البيع",
    sales_order_confirmed: "تأكيد أمر البيع",
    ready_for_receiving: "جاهز للاستلام",
  },

  // --- received via ---
  receivedVia: {
    email: "بريد إلكتروني",
    phone: "هاتف",
    in_person: "حضور شخصي",
    portal: "بوابة إلكترونية",
  },

  // --- test-row status ---
  testStatus: {
    applicable: "منطبق",
    not_applicable: "غير منطبق",
    applicable_need_samples: "منطبق (يحتاج عينات)",
    applicable_two_samples_per_day: "منطبق (عينتان في اليوم)",
    applicable_need_requirements: "منطبق (يحتاج بعض المتطلبات)",
    outsource: "خارج المختبر",
  },

  // --- list page ---
  searchPlaceholder: "ابحث بالمعرّف أو العميل أو رقم AOF",
  allStages: "كل المراحل",
  noRequests: "لا توجد طلبات.",
  columnId: "المعرّف",
  columnClient: "العميل",
  columnSample: "العينة",
  columnAof: "رقم AOF",
  columnStage: "المرحلة",
  columnRequested: "تاريخ الطلب",
  columnActions: "إجراءات",
  startTeDraft: "بدء المسودة",
  teDraftStarted: "بدأت المسودة الفنية لـ {{id}}",
  edit: "تعديل",
  editRequest: "تعديل الطلب",
  editDescription:
    "تحديث بيانات الطلب. لا يمكن تعديل مرحلة المسار من هنا — فهي تتغير فقط عبر انتقالات المراحل.",
  editSave: "حفظ التغييرات",
  editSaved: "تم تحديث الطلب {{id}}.",
  editFailed: "فشل تحديث الطلب.",
  editClientRequired: "اسم العميل مطلوب.",

  // --- detail page ---
  requestInfo: "معلومات الطلب",
  tests: "الاختبارات",
  attachments: "المرفقات",
  stageHistory: "سجل المراحل",
  notFound: "أمر العمل غير موجود.",
  sendToTe: "إرسال للتقييم الفني",
  sentToTe: "تم إرسال الطلب للتقييم الفني.",
  stageAdvanced: "تم تحديث المرحلة.",
  startTeDraftLong: "بدء المسودة الفنية",
  rejectionReason: "سبب الرفض:",
  noTestsYet:
    "لا توجد اختبارات بعد. ستتم إضافة الاختبارات المطلوبة خلال التقييم الفني.",
  preparedBy: "أعد بواسطة",
  checkedBy: "راجع بواسطة",
  goToTechnicalEvaluation: "اذهب إلى التقييم الفني ←",
  teFollowUpNote:
    "بمجرد الاعتماد من التقييم الفني، تتابع CSR لإنشاء عرض السعر.",

  // --- detail fields ---
  fieldClient: "العميل",
  fieldSampleType: "نوع العينة",
  fieldSampleName: "اسم العينة",
  fieldDescription: "الوصف",
  fieldRequestedBy: "طالبة الاختبار",
  fieldAofNumber: "رقم AOF",
  fieldReceivedVia: "طريقة الاستلام",
  fieldRequestedAt: "تاريخ الطلب",

  // --- new-request form ---
  newTitle: "طلب عميل جديد",
  clientAndSample: "العميل والعينة",
  requestMetadata: "بيانات الطلب",
  signatures: "التوقيعات",
  fieldPreparedByName: "أعد بواسطة (الاسم)",
  fieldPreparedByPosition: "المنصب",
  fieldCheckedByName: "راجع بواسطة (الاسم)",
  fieldCheckedByPosition: "المنصب",
  attachmentsHelp:
    "أرفق المستندات التي أرسلها العميل مع الطلب (مثل خطاب الطلب أو صور العينات).",
  saveAsRequest: "حفظ كطلب",
  saveAndStartTeDraft: "حفظ وبدء المسودة الفنية",
  fillClientAndSample: "يرجى ملء العميل واسم العينة.",
  requestedByRequired: "يرجى ملء حقل «طالبة الاختبار».",
  createFailed: "فشل إنشاء الطلب.",
  created: "تم إنشاء الطلب {{id}}.",

  // --- attachment picker / list ---
  attachmentDropHere: "اسحب الملفات هنا أو انقر للاختيار",
  attachmentFormats: "PDF, DOC, DOCX, XLS, XLSX, TXT, CSV, JPG, PNG",
  attachmentBrowse: "اختر ملفات",
  attachmentRemove: "إزالة",
  attachmentCount: "{{count}} ملف مرفق",
  attachmentEmpty: "لم يتم إرفاق أي ملفات.",
  attachmentTooLarge: "حجم الملف يتجاوز 10 ميجابايت",
  attachmentBadType: "نوع الملف غير مدعوم",
  attachmentDuplicate: "هذا الملف مضاف بالفعل",
  attachmentNoAttachments: "لا توجد مرفقات",
  attachmentDownload: "تنزيل",
  attachmentDownloadFailed: "فشل تنزيل المرفق.",
  attachmentView: "عرض",
  attachmentViewFailed: "فشل تحميل المرفق للعرض.",
  attachmentPreviewUnsupported:
    "لا تتوفر معاينة لنوع الملف هذا. يرجى تنزيله.",
  attachmentPreviewLoading: "جارٍ تحميل المعاينة…",
  attachmentPreviewClose: "إغلاق",
  attachmentPreviewSize: "الحجم",
  attachmentUploadFailed: "فشل رفع المرفق.",
  attachmentUploading: "جارٍ رفع المرفقات…",
  attachmentUploaded: "تم رفع المرفقات.",

  // --- errors ---
  notAuthorized: "غير مصرح.",
  notAuthorizedToView: "غير مصرح بالوصول.",
  notAuthorizedToCreate: "غير مصرح بإنشاء طلبات العملاء.",
};
