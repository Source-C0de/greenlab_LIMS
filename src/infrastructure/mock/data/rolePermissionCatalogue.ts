/**
 * The MOCK-MODE permission seed.
 *
 * ── Why this file exists ───────────────────────────────────────────────────
 * The SPA is mock-first: with `VITE_USE_API` unset, every page reads from
 * the mock repositories. `usePermissions` needs a permission set for the
 * signed-in user in that mode, and the server's answer is not available.
 *
 * So this is the mock mirror of the backend's
 * `app/domains/roles/permissions_catalogue.py` — the same 29 permission
 * keys and the same per-role default sets.
 *
 * ── The contract between the two ───────────────────────────────────────────
 * These are the SAME POLICY expressed twice, and they can drift. The
 * backend's `tests/test_permission_catalogue.py` pins the matrix; this
 * file is the frontend's copy of it.
 *
 * THE RULE: the mock seed is a FALLBACK, never an override. While the
 * server read is pending or has failed, the mock seed is used so the UI
 * stays usable offline. Once the server HAS answered, its answer is final —
 * a stale local grant can never resurrect a server-denied permission.
 *
 * That mirrors `useEffectiveMenuVisibility` exactly: same fallback rule,
 * same "the server's answer wins" rule.
 */

/**
 * The default permission set per role slug — the mock mirror of the
 * backend's `DEFAULT_ROLE_PERMISSIONS`.
 *
 * `admin` holds EVERY permission EXCEPT `signature.hold`: the old signature
 * rule was a DENY-list ("every role except `admin` may hold a signature"),
 * so the permission transposes it into a grant that everyone except `admin`
 * holds.
 */
export const DEFAULT_ROLE_PERMISSIONS: Record<string, readonly string[]> = {
  admin: [
    "dashboard.access",
    "samples.read",
    "samples.write",
    "samples.reverse",
    "sample_types.manage",
    "tests.read",
    "tests.write",
    "test_list.manage",
    "test_parameter.manage",
    "tests.specification.write",
    "quotations.write",
    "client_requests.write",
    "client_requests.te_decide",
    "specifications.write",
    "users.manage",
    "users.directory.write",
    "clients.manage",
    "clients.link_portal_user",
    "clients.access",
    "reports.access",
    "inventory.access",
    "analytics.access",
    "accounting.access",
    "billing.access",
    "portal.access",
    "settings.access",
    "test_approvals.access",
    // `scope.own_client` is DELIBERATELY ABSENT. It says "this role's
    // records are scoped to its own client", which is the OPPOSITE of
    // what an administrator is: `admin` sees the whole laboratory. It
    // used to be granted to every role and enforced at no site, so the
    // SPA read it as "am I row-scoped?" and got "yes" for everybody —
    // every internal user then saw the client portal's affordances.
    // The server now enforces it; see the backend's
    // `permission_resolution.is_row_scoped`.
    // `signature.hold` is DELIBERATELY ABSENT — see above.
  ],
  lab_manager: [
    "dashboard.access",
    "samples.read",
    "samples.write",
    "tests.read",
    // `tests.write` lets the lab manager record a parameter's result on the
    // sample's test list (the Edit action on a parameter row).
    //
    // NOTE: the BACKEND enforces test writes by ROLE, not by this
    // permission string — `PATCH /tests/{id}` requires `admin` or
    // `analyst` (`app/domains/tests/service_result.py`). So in API mode a
    // lab manager sees the Edit button and the save comes back 403. That is
    // deliberate: the frontend gate matches the operator's intent, and the
    // backend's refusal is surfaced honestly rather than hidden.
    "tests.write",
    "test_parameter.manage",
    // The lab manager may also correct a parameter's SPECIFICATION — its
    // limit, unit, MU and reference — through the per-row
    // `PATCH /tests/{id}/parameters/{parameter_id}`. That endpoint is
    // guarded by THIS key alone, so the grant is what actually lets the
    // role through.
    "tests.specification.write",
    "quotations.write",
    "client_requests.write",
    "client_requests.te_decide",
    "specifications.write",
    "reports.access",
    "inventory.access",
    "analytics.access",
    "clients.access",
    "settings.access",
    "test_approvals.access",
    "signature.hold",
  ],
  analyst: [
    "dashboard.access",
    "samples.read",
    "samples.write",
    "tests.read",
    "tests.write",
    "reports.access",
    "analytics.access",
    "settings.access",
    "signature.hold",
  ],
  reviewer: [
    "samples.read",
    "tests.read",
    "reports.access",
    "signature.hold",
  ],
  client: [
    "samples.read",
    "tests.read",
    "clients.access",
    "portal.access",
    "settings.access",
    // The ONE built-in role that IS row-scoped: it is linked to a client
    // through `ClientUser`, so it sees only that client's records.
    "scope.own_client",
    "signature.hold",
    // `clients.access` is the READ half of `clients.manage`. It is NOT the
    // "Clients" sidebar item — that is the MENU matrix, and the `client`
    // role deliberately has no "Clients" menu (a portal user has its own
    // portal page, not the laboratory's client directory). The backend's
    // `GET /clients` is portal-SCOPED to the linked client, so the grant
    // buys the portal user exactly ONE client: its own.
  ],
  accountant: [
    "accounting.access",
    "billing.access",
    "settings.access",
    "signature.hold",
  ],
  receptionist: [
    "dashboard.access",
    "samples.read",
    "samples.write",
    "client_requests.write",
    "clients.access",
    "reports.access",
    "inventory.access",
    "settings.access",
    "signature.hold",
  ],
};

/**
 * The set a role created AT RUNTIME gets — the mock mirror of the backend's
 * `DEFAULT_CUSTOM_ROLE_PERMISSIONS`.
 *
 * It deliberately EXCLUDES every administrative capability, so a new custom
 * role can never be a tenant admin and never inherits the administrative
 * surface by accident. An admin grants those explicitly.
 *
 * It also EXCLUDES `scope.own_client`: a new role is a
 * laboratory-operations role, not an external portal user. A tenant admin
 * who wants a row-scoped role (an external auditor, say) grants that
 * permission explicitly — which is exactly what makes it a grantable
 * capability rather than a role flag.
 */
export const DEFAULT_CUSTOM_ROLE_PERMISSIONS: readonly string[] = [
  "dashboard.access",
  "samples.read",
  "samples.write",
  "tests.read",
  "test_approvals.access",
  "client_requests.write",
  "clients.access",
  "reports.access",
  "inventory.access",
  "analytics.access",
  "settings.access",
  "signature.hold",
];

/**
 * The mock permission set for a role slug.
 *
 * The same "zero rows ⇒ unconfigured ⇒ canonical defaults" contract the
 * server uses: a role the SPA has no constant for (a custom slug) gets the
 * custom-role defaults.
 */
export function mockPermissionsFor(role: string): readonly string[] {
  return (
    DEFAULT_ROLE_PERMISSIONS[role] ?? DEFAULT_CUSTOM_ROLE_PERMISSIONS
  );
}

// ---------------------------------------------------------------------------
// The MOCK-MODE catalogue — the bilingual labels the admin UI needs.
// ---------------------------------------------------------------------------

/**
 * One row of the permission catalogue, in the shape the admin UI consumes.
 *
 * The SAME shape as the server's `PermissionOut`
 * (`backend/app/domains/roles/schemas.py`), so the UI renders both modes
 * through one code path.
 */
export interface MockPermissionCatalogueEntry {
  key: string;
  labelEn: string;
  labelAr: string;
  descriptionEn: string;
  descriptionAr: string;
  group: string;
  isActive: boolean;
}

/**
 * The mock mirror of the backend's `PERMISSIONS` list.
 *
 * This is the MOCK-MODE catalogue. In API mode the admin UI reads the
 * server's `GET /admin/permissions` instead — the backend is the authoring
 * source (ADR 0012 / D7). This copy exists so the Roles page renders in
 * mock mode, where there is no server.
 *
 * The keys, groups and bilingual labels are the same as the backend's
 * `permissions_catalogue.py`. The backend's `test_permission_catalogue.py`
 * pins its own list; this file is the frontend's copy of it.
 */
export const MOCK_PERMISSION_CATALOGUE: readonly MockPermissionCatalogueEntry[] =
  [
    // --- navigation ---
    { key: "dashboard.access", labelEn: "Access dashboard", labelAr: "الوصول إلى لوحة القيادة", descriptionEn: "See the operational dashboard and its marketing report.", descriptionAr: "الاطلاع على لوحة القيادة التشغيلية وتقارير التسويق.", group: "nav", isActive: true },
    { key: "clients.access", labelEn: "Access clients", labelAr: "الوصول إلى العملاء", descriptionEn: "See the client directory.", descriptionAr: "الاطلاع على دليل العملاء.", group: "nav", isActive: true },
    { key: "reports.access", labelEn: "Access reports", labelAr: "الوصول إلى التقارير", descriptionEn: "See laboratory reports.", descriptionAr: "الاطلاع على تقارير المختبر.", group: "nav", isActive: true },
    { key: "inventory.access", labelEn: "Access inventory", labelAr: "الوصول إلى المخزون", descriptionEn: "See the inventory and consumables.", descriptionAr: "الاطلاع على المخزون والمستهلكات.", group: "nav", isActive: true },
    { key: "analytics.access", labelEn: "Access analytics", labelAr: "الوصول إلى التحليلات", descriptionEn: "See the analytics dashboards.", descriptionAr: "الاطلاع على لوحات التحليلات.", group: "nav", isActive: true },
    { key: "accounting.access", labelEn: "Access accounting", labelAr: "الوصول إلى المحاسبة", descriptionEn: "See the accounting module: journals, ledger and financial reports.", descriptionAr: "الاطلاع على وحدة المحاسبة: القيود والأستاذ والتقارير المالية.", group: "nav", isActive: true },
    { key: "billing.access", labelEn: "Access billing", labelAr: "الوصول إلى الفوترة", descriptionEn: "See invoices and billing.", descriptionAr: "الاطلاع على الفواتير والفوترة.", group: "nav", isActive: true },
    { key: "portal.access", labelEn: "Access client portal", labelAr: "الوصول إلى بوابة العميل", descriptionEn: "See the client-facing portal and the records linked to it.", descriptionAr: "الاطلاع على بوابة العميل والسجلات المرتبطة بها.", group: "nav", isActive: true },
    { key: "settings.access", labelEn: "Access settings", labelAr: "الوصول إلى الإعدادات", descriptionEn: "See the profile and application settings.", descriptionAr: "الاطلاع على الملف الشخصي وإعدادات التطبيق.", group: "nav", isActive: true },
    { key: "test_approvals.access", labelEn: "Access test approvals", labelAr: "الوصول إلى اعتماد الاختبارات", descriptionEn: "See the test approval queue and the user's own submissions.", descriptionAr: "الاطلاع على قائمة اعتماد الاختبارات وطلبات المستخدم.", group: "nav", isActive: true },
    // --- samples ---
    { key: "samples.read", labelEn: "View samples", labelAr: "عرض العينات", descriptionEn: "View samples and their history.", descriptionAr: "عرض العينات وسجلها.", group: "samples", isActive: true },
    { key: "samples.write", labelEn: "Manage samples", labelAr: "إدارة العينات", descriptionEn: "Create and update samples, and move them through the workflow.", descriptionAr: "إنشاء العينات وتحديثها ونقلها ضمن سير العمل.", group: "samples", isActive: true },
    { key: "samples.reverse", labelEn: "Reverse sample stages", labelAr: "التراجع عن مراحل العينة", descriptionEn: "Move a sample backwards through the workflow.", descriptionAr: "نقل العينة إلى مرحلة سابقة في سير العمل.", group: "samples", isActive: true },
    { key: "sample_types.manage", labelEn: "Manage sample types", labelAr: "إدارة أنواع العينات", descriptionEn: "Create and update the catalogue of sample types.", descriptionAr: "إنشاء وتحديث كتالوج أنواع العينات.", group: "samples", isActive: true },
    // --- tests ---
    { key: "tests.read", labelEn: "View test results", labelAr: "عرض نتائج الاختبار", descriptionEn: "View test results and their attachments.", descriptionAr: "عرض نتائج الاختبار ومرفقاتها.", group: "tests", isActive: true },
    { key: "tests.write", labelEn: "Manage test results", labelAr: "إدارة نتائج الاختبار", descriptionEn: "Create tests, record results, and submit them for review.", descriptionAr: "إنشاء الاختبارات وتسجيل النتائج وتقديمها للمراجعة.", group: "tests", isActive: true },
    { key: "test_list.manage", labelEn: "Manage the test list", labelAr: "إدارة سجل الاختبارات", descriptionEn: "Create and update the test catalogue.", descriptionAr: "إنشاء وتحديث كتالوج الاختبارات.", group: "tests", isActive: true },
    { key: "test_parameter.manage", labelEn: "Manage test parameters", labelAr: "إدارة معاملات الاختبار", descriptionEn: "Create and update the test-parameter catalogue.", descriptionAr: "إنشاء وتحديث كتالوج معاملات الاختبار.", group: "tests", isActive: true },
    { key: "tests.specification.write", labelEn: "Edit test parameter fields", labelAr: "تعديل حقول معامل الاختبار", descriptionEn: "Modify a test parameter's limit, unit, MU, reference and result on an existing test.", descriptionAr: "تعديل الحد والوحدة وعدم اليقين والمرجع والنتيجة لمعامل اختبار قائم.", group: "tests", isActive: true },
    // --- commercial ---
    { key: "quotations.write", labelEn: "Manage quotations", labelAr: "إدارة عروض الأسعار", descriptionEn: "Create, issue, approve and sign off quotations.", descriptionAr: "إنشاء عروض الأسعار وإصدارها واعتمادها.", group: "quotations", isActive: true },
    { key: "client_requests.write", labelEn: "Manage client requests", labelAr: "إدارة طلبات العملاء", descriptionEn: "Create client requests and update their technical evaluation.", descriptionAr: "إنشاء طلبات العملاء وتحديث تقييمها الفني.", group: "client_requests", isActive: true },
    { key: "client_requests.te_decide", labelEn: "Decide technical evaluations", labelAr: "الحكم على التقييم الفني", descriptionEn: "Approve or reject the technical evaluation of a client request.", descriptionAr: "اعتماد التقييم الفني لطلب العميل أو رفضه.", group: "client_requests", isActive: true },
    { key: "specifications.write", labelEn: "Manage specifications", labelAr: "إدارة المواصفات", descriptionEn: "Create, update and approve specifications.", descriptionAr: "إنشاء المواصفات وتحديثها واعتمادها.", group: "specifications", isActive: true },
    // --- administration ---
    { key: "users.manage", labelEn: "Manage laboratory users", labelAr: "إدارة مستخدمي المختبر", descriptionEn: "Create, update and deactivate laboratory users.", descriptionAr: "إنشاء مستخدمي المختبر وتحديثهم وتعطيلهم.", group: "users", isActive: true },
    { key: "users.directory.write", labelEn: "Manage the user directory", labelAr: "إدارة دليل المستخدمين", descriptionEn: "Create, update, suspend and activate users, and assign their roles.", descriptionAr: "إنشاء المستخدمين وتحديثهم وتعليقهم وتفعيلهم وتعيين أدوارهم.", group: "users", isActive: true },
    { key: "clients.manage", labelEn: "Manage clients", labelAr: "إدارة العملاء", descriptionEn: "Create, update and delete client records.", descriptionAr: "إنشاء سجلات العملاء وتحديثها وحذفها.", group: "clients", isActive: true },
    { key: "clients.link_portal_user", labelEn: "Link portal users to clients", labelAr: "ربط مستخدمي البوابة بالعملاء", descriptionEn: "Attach and detach portal user accounts from a client record.", descriptionAr: "ربط حسابات مستخدمي البوابة بسجل العميل وفصلها.", group: "clients", isActive: true },
    // --- scope & account ---
    { key: "scope.own_client", labelEn: "Restricted to own client", labelAr: "مقتصر على عميله", descriptionEn: "See only the records belonging to the user's own client.", descriptionAr: "الاطلاع على سجلات عميل المستخدم فقط.", group: "scope", isActive: true },
    { key: "signature.hold", labelEn: "Hold a signature", labelAr: "امتلاك توقيع", descriptionEn: "Hold and use an electronic signature on laboratory documents.", descriptionAr: "امتلاك واستخدام توقيع إلكتروني على مستندات المختبر.", group: "account", isActive: true },
  ];

/**
 * The bilingual group headings for the "Assign Permissions" modal.
 *
 * The GROUP ORDER is the order the groups appear in the modal — it follows
 * the pipeline (see the user first, then the work, then the money).
 */
export const PERMISSION_GROUP_LABELS: Record<
  string,
  { en: string; ar: string }
> = {
  nav: { en: "Navigation", ar: "التنقل" },
  samples: { en: "Samples", ar: "العينات" },
  tests: { en: "Tests", ar: "الاختبارات" },
  quotations: { en: "Quotations", ar: "عروض الأسعار" },
  client_requests: { en: "Client Requests", ar: "طلبات العملاء" },
  specifications: { en: "Specifications", ar: "المواصفات" },
  users: { en: "Users", ar: "المستخدمون" },
  clients: { en: "Clients", ar: "العملاء" },
  scope: { en: "Scope", ar: "النطاق" },
  account: { en: "Account", ar: "الحساب" },
};

export const PERMISSION_GROUP_ORDER: readonly string[] = [
  "nav",
  "samples",
  "tests",
  "quotations",
  "client_requests",
  "specifications",
  "users",
  "clients",
  "scope",
  "account",
];
