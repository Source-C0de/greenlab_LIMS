// Arabic table for the specifications vertical.
// Typed against the EN source so a missing or misspelled key fails the build.
import type { SpecificationsLabels } from "./specifications.en";

export const specificationsLabelsAr: SpecificationsLabels = {
  // --- list page ---
  title: "إدارة المواصفات",
  subtitle: "تكوين وإدارة مواصفات المنتجات ومعايير الاختبار",
  addSpecification: "إضافة مواصفة",
  filter: "تصفية",
  export: "تصدير",
  totalSpecs: "إجمالي المواصفات",
  totalParameters: "إجمالي المعلمات",
  totalTests: "إجمالي الاختبارات",
  searchPlaceholder: "البحث في المواصفات...",
  columnCode: "كود المواصفة",
  columnName: "اسم المواصفة",
  columnIssuanceDate: "تاريخ الإصدار",
  columnParameters: "عدد المعلمات",
  columnTests: "عدد الاختبارات",
  columnActions: "إجراءات",
  view: "عرض",
  edit: "تعديل",
  delete: "حذف",
  close: "إغلاق",
  cancel: "إلغاء",

  // --- view dialog ---
  issuanceDate: "تاريخ الإصدار",
  parametersCount: "المعلمات ({{count}})",
  noParameters: "لا توجد معلمات",
  testsCount: "الاختبارات ({{count}})",

  // --- delete dialog ---
  confirmDelete: "تأكيد الحذف",
  confirmDeleteBody:
    "هل تريد بالتأكيد حذف المواصفة {{code}}؟ لا يمكن التراجع عن هذا الإجراء.",
  deleteFailed: "تعذر حذف المواصفة {{code}}.",
  deletedSuccessfully: "تم حذف المواصفة {{code}}.",

  // --- form page ---
  editTitle: "تعديل المواصفة: {{code}}",
  addTitle: "إضافة مواصفة جديدة",
  editSubtitle: "تحديث المعلومات الأساسية لهذه المواصفة",
  addSubtitle: "إنشاء معيار جودة جديد للمنتجات والمواد",
  basicInformation: "المعلومات الأساسية",
  basicInformationHelp: "الكود والاسم وتاريخ الإصدار للمواصفة.",
  fieldCode: "كود المواصفة",
  fieldName: "اسم المواصفة",
  fieldIssuanceDate: "تاريخ الإصدار",
  namePlaceholder: "مثال: معيار مياه الشرب",
  parametersAndTestsTitle: "معلمات الاختبار والاختبارات",
  parametersAndTestsBody:
    "تُدار معلمات الاختبار والاختبارات في قسم الاختبارات. اربط هذه المواصفة بالاختبارات من شاشة تحرير الاختبار.",
  save: "حفظ",
  fillRequiredFields: "يرجى ملء جميع الحقول المطلوبة",
  saveFailed: "تعذر حفظ المواصفة {{code}}.",
  savedSuccessfully: "تم حفظ المواصفة {{code}} بنجاح",
  updatedSuccessfully: "تم تحديث المواصفة {{code}} بنجاح",
  loadFailed: "تعذر تحميل المواصفة.",

  // --- approval queue ---
  approvalTitle: "قائمة الاعتماد",
  approvalSubtitle: "مراجعة واعتماد المواصفات الجديدة أو المحدثة",
  approvalSearchPlaceholder: "البحث في الطلبات...",
  columnProduct: "المنتج",
  columnDate: "التاريخ",
  approve: "اعتماد",
  reject: "رفض",
  approvedSuccessfully: "تم اعتماد المواصفة {{code}}.",
  rejectedSuccessfully: "تم رفض المواصفة {{code}}.",
  decideFailed: "تعذر تحديث المواصفة {{code}}.",

  // --- shared ---
  loading: "جارٍ التحميل...",
};
