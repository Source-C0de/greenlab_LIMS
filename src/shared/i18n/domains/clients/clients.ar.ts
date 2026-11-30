// Arabic table for the clients vertical.
// Typed against the EN source so a missing or misspelled key fails the build.
import type { ClientsLabels } from "./clients.en";

export const clientsLabelsAr: ClientsLabels = {
  // --- page headers ---
  title: "دليل العملاء",
  subtitle: "إدارة عملاء المختبر وفواتيرهم",
  addClient: "إضافة عميل",

  // --- the client contact block ---
  // The canonical field labels — see `QuotationPreview.tsx`, which uses the
  // same wording for the printed quotation's customer block.
  mobile: "رقم الجوال",
  building: "المبنى",
  address: "العنوان",
  city: "المدينة",
  area: "المنطقة",
  postalCode: "الرمز البريدي",
  country: "الدولة",
  vatNo: "الرقم الضريبي للعميل",

  // --- the "add client" dialog ---
  addNewTitle: "إضافة عميل جديد",
  addNewDescription: "تسجيل عميل مؤسسي جديد لخدمات المختبر.",
  companyName: "اسم الشركة",
  contactPerson: "مسؤول التواصل",
  email: "البريد الإلكتروني",
  contactBlockHeading: "معلومات العميل",
  cancel: "إلغاء",
  creating: "جارٍ الحفظ...",
  createClient: "إضافة العميل",
  createdSuccessfully: "تم إضافة العميل بنجاح",

  // --- the "edit client" dialog ---
  // Opened from the "Edit Profile" button in the manage sheet.
  editTitle: "تعديل العميل",
  editDescription: "تحديث معلومات هذا العميل.",
  saving: "جارٍ الحفظ...",
  saveChanges: "حفظ التغييرات",
  updatedSuccessfully: "تم تحديث العميل بنجاح",

  // --- the clients table ---
  columnName: "اسم العميل",
  columnContact: "التواصل",
  columnLocation: "الموقع",
  columnActions: "",
  manage: "إدارة",
  notSpecified: "غير محدد",
  searchPlaceholder: "بحث في العملاء...",

  // --- the "manage client" sheet ---
  manageTitle: "إدارة العميل",
  manageDescription: "عرض وإدارة إعدادات حساب العميل.",
  accountInformation: "معلومات الحساب",
  contactEmail: "البريد الإلكتروني",
  editProfile: "تعديل",
  deactivate: "تعطيل",
};
