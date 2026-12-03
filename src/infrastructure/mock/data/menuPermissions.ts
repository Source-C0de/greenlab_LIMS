import {
  LayoutDashboard,
  FlaskConical,
  GitCommit,
  Users,
  FileText,
  Package,
  Receipt,
  BarChart3,
  Settings,
  ShieldCheck,
  Building2,
  FolderKanban,
  Calculator,
  ClipboardCheck,
  ClipboardList,
  UserCog,
  type LucideIcon,
} from "lucide-react";

/**
 * ── THE MOCK-MODE MENU CATALOGUE ────────────────────────────────────────────
 *
 * GENERATED FILE — do not hand-edit.
 *
 * Source of truth: `backend/app/domains/roles/menu_catalogue.py`
 * Regenerate with: `python scripts/sync_menu_catalogue.py` (from the backend repo)
 *
 * ── Why the direction is inverted ───────────────────────────────────────────
 *
 * The catalogue used to be authored in THIS file and transcribed into the
 * backend. That made "add a menu item without a code change" impossible:
 * a new menu had to be typed into a TypeScript file before the server could
 * publish it.
 *
 * ADR 0012 (decision D7) inverts it — the backend's `menu_catalogue.py` is
 * the authoring source, and this file is the MOCK-MODE mirror of it. A menu
 * item added on the server reaches the sidebar with no frontend change and
 * no rebuild; this file exists so the app also works with no server.
 *
 * ── What the SPA still owns ────────────────────────────────────────────────
 *
 * Exactly one thing: the icon NAME → COMPONENT map.
 *
 * A `LucideIcon` is a React component and cannot cross the wire, so the
 * server publishes a NAME (`menu_keys.icon_name`). The `icon:` field below
 * is the SPA's rendering hint — the only per-key value that has no server
 * equivalent.
 *
 * Everything else (labels, href, group, order, parent, required permission)
 * is generated from the backend catalogue.
 */

/**
 * The menu key.
 *
 * WIDENED from a closed union (the same widening `Role` got in ADR 0010).
 * The catalogue is SERVER-owned now, so a key the SPA has no constant for
 * is a legitimate input: a server-added menu must render, and an admin must
 * be able to grant it to a role.
 *
 * `(string & {})` — not a plain `string` — preserves autocomplete for the
 * known literals while accepting any string.
 */
export type MenuKey = (string & {});

/** The sidebar group. WIDENED for the same reason as `MenuKey`. */
export type MenuGroup = (string & {});

export interface MenuEntry {
  key: MenuKey;
  labelEn: string;
  labelAr: string;
  /**
   * The icon COMPONENT.
   *
   * Not generated — a React component cannot be published by the server.
   * The `iconName` field below is the generated half; this field is the
   * SPA's local resolution of that name.
   */
  icon: LucideIcon;
  href: string;
  group: MenuGroup;
  /**
   * The sort order within the catalogue.
   *
   * Mirrors the backend's `menu_keys.display_order` — the same numbers, so
   * mock mode and API mode render the sidebar in the same order.
   */
  displayOrder: number;
  /**
   * The ICON NAME the server publishes for this key.
   *
   * Mirrors the backend's `menu_keys.icon_name`. The registry carries the
   * COMPONENT (a React value, which cannot cross the wire), and the server
   * carries the NAME. Both are kept so the mock catalogue can be handed to
   * the same code path as the server's.
   */
  iconName: string;
  /**
   * The parent catalogue key, for a sub-menu entry.
   *
   * Mirrors the backend's `menu_keys.parent_key`. Makes the sub-menu
   * structure server-owned in API mode and identical in mock mode.
   */
  parentKey?: MenuKey;
  /**
   * The permission a user must hold for this item to be shown.
   *
   * Mirrors the backend's `menu_keys.required_permission` — the same
   * policy the backend's `REQUIRED_PERMISSION_BY_KEY` publishes. It is a
   * SECONDARY, ADDITIVE filter: the role × menu matrix remains the PRIMARY
   * sidebar filter, and a missing permission VETOES an item the matrix
   * grants.
   */
  requiredPermission?: string;
}

/**
 * The icon NAME → COMPONENT map.
 *
 * This is the SPA's remaining rendering hint about the menu. A name the
 * server publishes that is not in this map falls back to the group's
 * default (see `resolveIcon` in `@/presentation/lib/navCatalogue`), so a
 * server-added key with a new icon still renders.
 */
export const ICON_BY_NAME: Record<string, LucideIcon> = {
  LayoutDashboard,
  FlaskConical,
  GitCommit,
  Users,
  FileText,
  Package,
  Receipt,
  BarChart3,
  Settings,
  ShieldCheck,
  Building2,
  FolderKanban,
  Calculator,
  ClipboardCheck,
  ClipboardList,
  UserCog,
};

/**
 * The group → icon fallback, for a key whose published icon name is unknown.
 */
export const GROUP_FALLBACK_ICON: Record<string, LucideIcon> = {
  lab: FlaskConical,
  client: Building2,
  accounting: Calculator,
  admin: ShieldCheck,
};

/**
 * The fallback icon for a key in a group the SPA does not know.
 */
export const DEFAULT_FALLBACK_ICON: LucideIcon = FileText;

export const MENU_REGISTRY: Record<string, MenuEntry> = {
  dashboard: {
    key: "dashboard",
    labelEn: "Dashboard",
    labelAr: "لوحة القيادة",
    icon: ICON_BY_NAME["LayoutDashboard"],
    href: "/dashboard",
    group: "lab",
    displayOrder: 10,
    requiredPermission: "dashboard.access",
    iconName: "LayoutDashboard",
  },
  samples: {
    key: "samples",
    labelEn: "Samples",
    labelAr: "العينات",
    icon: ICON_BY_NAME["FlaskConical"],
    href: "/samples",
    group: "lab",
    displayOrder: 20,
    requiredPermission: "samples.read",
    iconName: "FlaskConical",
  },
  samples_receiving: {
    key: "samples_receiving",
    labelEn: "Sample Receiving",
    labelAr: "استلام العينات",
    icon: ICON_BY_NAME["FlaskConical"],
    href: "/samples/receiving",
    group: "lab",
    displayOrder: 30,
    requiredPermission: "samples.write",
    iconName: "FlaskConical",
    parentKey: "samples",
  },
  workflow: {
    key: "workflow",
    labelEn: "Workflow",
    labelAr: "سير العمل",
    icon: ICON_BY_NAME["FolderKanban"],
    href: "/workflow",
    group: "lab",
    displayOrder: 40,
    requiredPermission: "samples.write",
    iconName: "FolderKanban",
  },
  clients: {
    key: "clients",
    labelEn: "Clients",
    labelAr: "العملاء",
    icon: ICON_BY_NAME["Users"],
    href: "/clients",
    group: "lab",
    displayOrder: 50,
    requiredPermission: "clients.access",
    iconName: "Users",
  },
  reports: {
    key: "reports",
    labelEn: "Reports",
    labelAr: "التقارير",
    icon: ICON_BY_NAME["FileText"],
    href: "/reports",
    group: "lab",
    displayOrder: 60,
    requiredPermission: "reports.access",
    iconName: "FileText",
  },
  inventory: {
    key: "inventory",
    labelEn: "Inventory",
    labelAr: "المخزون",
    icon: ICON_BY_NAME["Package"],
    href: "/inventory",
    group: "lab",
    displayOrder: 70,
    requiredPermission: "inventory.access",
    iconName: "Package",
  },
  analytics: {
    key: "analytics",
    labelEn: "Analytics",
    labelAr: "التحليلات",
    icon: ICON_BY_NAME["BarChart3"],
    href: "/analytics",
    group: "lab",
    displayOrder: 80,
    requiredPermission: "analytics.access",
    iconName: "BarChart3",
  },
  billing: {
    key: "billing",
    labelEn: "Billing",
    labelAr: "الفوترة",
    icon: ICON_BY_NAME["Receipt"],
    href: "/invoices",
    group: "lab",
    displayOrder: 90,
    requiredPermission: "billing.access",
    iconName: "Receipt",
  },
  quotations: {
    key: "quotations",
    labelEn: "Quotations",
    labelAr: "عروض الأسعار",
    icon: ICON_BY_NAME["FileText"],
    href: "/quotations",
    group: "lab",
    displayOrder: 100,
    requiredPermission: "quotations.write",
    iconName: "FileText",
  },
  client_requests: {
    key: "client_requests",
    labelEn: "Client Requests",
    labelAr: "طلبات العملاء",
    icon: ICON_BY_NAME["ClipboardList"],
    href: "/client-requests",
    group: "lab",
    displayOrder: 110,
    requiredPermission: "client_requests.write",
    iconName: "ClipboardList",
  },
  technical_evaluation: {
    key: "technical_evaluation",
    labelEn: "Technical Evaluation",
    labelAr: "التقييم الفني",
    icon: ICON_BY_NAME["ClipboardCheck"],
    href: "/technical-evaluation",
    group: "lab",
    displayOrder: 120,
    requiredPermission: "client_requests.te_decide",
    iconName: "ClipboardCheck",
  },
  accounting_dashboard: {
    key: "accounting_dashboard",
    labelEn: "Finance Dashboard",
    labelAr: "اللوحة المالية",
    icon: ICON_BY_NAME["LayoutDashboard"],
    href: "/accounting/dashboard",
    group: "accounting",
    displayOrder: 130,
    requiredPermission: "accounting.access",
    iconName: "LayoutDashboard",
  },
  accounting_journals: {
    key: "accounting_journals",
    labelEn: "General Journal",
    labelAr: "القيود اليومية",
    icon: ICON_BY_NAME["FileText"],
    href: "/accounting/journals",
    group: "accounting",
    displayOrder: 140,
    requiredPermission: "accounting.access",
    iconName: "FileText",
  },
  accounting_ledger: {
    key: "accounting_ledger",
    labelEn: "General Ledger",
    labelAr: "الأستاذ العام",
    icon: ICON_BY_NAME["GitCommit"],
    href: "/accounting/ledger",
    group: "accounting",
    displayOrder: 150,
    requiredPermission: "accounting.access",
    iconName: "GitCommit",
  },
  accounting_reports: {
    key: "accounting_reports",
    labelEn: "Financial Reports",
    labelAr: "التقارير المالية",
    icon: ICON_BY_NAME["BarChart3"],
    href: "/accounting/reports",
    group: "accounting",
    displayOrder: 160,
    requiredPermission: "accounting.access",
    iconName: "BarChart3",
  },
  chart_of_accounts: {
    key: "chart_of_accounts",
    labelEn: "Accounts Tree",
    labelAr: "شجرة الحسابات",
    icon: ICON_BY_NAME["Calculator"],
    href: "/accounting/chart-of-accounts",
    group: "accounting",
    displayOrder: 170,
    requiredPermission: "accounting.access",
    iconName: "Calculator",
  },
  specifications: {
    key: "specifications",
    labelEn: "Specifications",
    labelAr: "المواصفات",
    icon: ICON_BY_NAME["GitCommit"],
    href: "/specifications",
    group: "lab",
    displayOrder: 180,
    requiredPermission: "specifications.write",
    iconName: "GitCommit",
  },
  specifications_library: {
    key: "specifications_library",
    labelEn: "Test Parameters",
    labelAr: "معلمات الاختبار",
    icon: ICON_BY_NAME["GitCommit"],
    href: "/specifications/library",
    group: "lab",
    displayOrder: 190,
    requiredPermission: "specifications.write",
    iconName: "GitCommit",
    parentKey: "specifications",
  },
  specifications_tests: {
    key: "specifications_tests",
    labelEn: "Test List",
    labelAr: "سجل الاختبارات",
    icon: ICON_BY_NAME["GitCommit"],
    href: "/specifications/test-master",
    group: "lab",
    displayOrder: 200,
    requiredPermission: "specifications.write",
    iconName: "GitCommit",
    parentKey: "specifications",
  },
  specifications_approval: {
    key: "specifications_approval",
    labelEn: "Approval Queue",
    labelAr: "قائمة الاعتماد",
    icon: ICON_BY_NAME["ClipboardCheck"],
    href: "/specifications/approval",
    group: "lab",
    displayOrder: 210,
    requiredPermission: "specifications.write",
    iconName: "ClipboardCheck",
    parentKey: "specifications",
  },
  specifications_history: {
    key: "specifications_history",
    labelEn: "Version History",
    labelAr: "سجل الإصدارات",
    icon: ICON_BY_NAME["GitCommit"],
    href: "/specifications/history",
    group: "lab",
    displayOrder: 220,
    requiredPermission: "specifications.write",
    iconName: "GitCommit",
    parentKey: "specifications",
  },
  specifications_test_parameters: {
    key: "specifications_test_parameters",
    labelEn: "Test Parameter Catalogue",
    labelAr: "كتالوج معلمات الاختبار",
    icon: ICON_BY_NAME["GitCommit"],
    href: "/specifications/test-parameters",
    group: "lab",
    displayOrder: 230,
    requiredPermission: "test_parameter.manage",
    iconName: "GitCommit",
    parentKey: "specifications",
  },
  saas_admin: {
    key: "saas_admin",
    labelEn: "SaaS Admin",
    labelAr: "إدارة النظام",
    icon: ICON_BY_NAME["UserCog"],
    href: "/admin",
    group: "admin",
    displayOrder: 240,
    requiredPermission: "users.directory.write",
    iconName: "UserCog",
  },
  settings: {
    key: "settings",
    labelEn: "Settings",
    labelAr: "الإعدادات",
    icon: ICON_BY_NAME["Settings"],
    href: "/settings",
    group: "admin",
    displayOrder: 250,
    requiredPermission: "settings.access",
    iconName: "Settings",
  },
  client_portal: {
    key: "client_portal",
    labelEn: "My Portal",
    labelAr: "بوابتي",
    icon: ICON_BY_NAME["Building2"],
    href: "/client-portal",
    group: "client",
    displayOrder: 260,
    requiredPermission: "portal.access",
    iconName: "Building2",
  },
  my_samples: {
    key: "my_samples",
    labelEn: "My Samples",
    labelAr: "عيناتي",
    icon: ICON_BY_NAME["FlaskConical"],
    href: "/samples",
    group: "client",
    displayOrder: 270,
    requiredPermission: "portal.access",
    iconName: "FlaskConical",
  },
  my_reports: {
    key: "my_reports",
    labelEn: "My Reports",
    labelAr: "تقاريري",
    icon: ICON_BY_NAME["FileText"],
    href: "/reports",
    group: "client",
    displayOrder: 280,
    requiredPermission: "portal.access",
    iconName: "FileText",
  },
  my_invoices: {
    key: "my_invoices",
    labelEn: "My Invoices",
    labelAr: "فواتيري",
    icon: ICON_BY_NAME["Receipt"],
    href: "/invoices",
    group: "client",
    displayOrder: 290,
    requiredPermission: "portal.access",
    iconName: "Receipt",
  },
  test_approvals: {
    key: "test_approvals",
    labelEn: "Test Approvals",
    labelAr: "اعتماد الاختبارات",
    icon: ICON_BY_NAME["ClipboardCheck"],
    href: "/approvals",
    group: "lab",
    displayOrder: 300,
    requiredPermission: "test_approvals.access",
    iconName: "ClipboardCheck",
  },
  my_submissions: {
    key: "my_submissions",
    labelEn: "My Submissions",
    labelAr: "طلباتي",
    icon: ICON_BY_NAME["ClipboardCheck"],
    href: "/approvals/my-submissions",
    group: "lab",
    displayOrder: 310,
    requiredPermission: "test_approvals.access",
    iconName: "ClipboardCheck",
  },
  marketing_reports: {
    key: "marketing_reports",
    labelEn: "Marketing Reports",
    labelAr: "تقارير التسويق",
    icon: ICON_BY_NAME["LayoutDashboard"],
    href: "/dashboard/marketing",
    group: "lab",
    displayOrder: 320,
    requiredPermission: "dashboard.access",
    iconName: "LayoutDashboard",
    parentKey: "dashboard",
  },
  samples_list: {
    key: "samples_list",
    labelEn: "Samples List",
    labelAr: "قائمة العينات",
    icon: ICON_BY_NAME["FlaskConical"],
    href: "/samples",
    group: "lab",
    displayOrder: 330,
    requiredPermission: "samples.read",
    iconName: "FlaskConical",
    parentKey: "samples",
  },
  specifications_list: {
    key: "specifications_list",
    labelEn: "Specification List",
    labelAr: "قائمة المواصفات",
    icon: ICON_BY_NAME["GitCommit"],
    href: "/specifications",
    group: "lab",
    displayOrder: 340,
    requiredPermission: "specifications.write",
    iconName: "GitCommit",
    parentKey: "specifications",
  },

};

export const MENU_GROUP_LABELS: Record<string, { en: string; ar: string }> = {
  lab: { en: "Laboratory Operations", ar: "عمليات المختبر" },
  client: { en: "Client Portal", ar: "بوابة العميل" },
  accounting: { en: "Accounting & Finance", ar: "المحاسبة والمالية" },
  admin: { en: "Administration", ar: "الإدارة" },
};

/** Display order for the four menu groups. */
export const MENU_GROUP_ORDER: readonly MenuGroup[] = [
  "lab",
  "client",
  "accounting",
  "admin",
];

/** Every menu key, in declaration order. */
export const MENU_KEY_LIST: readonly MenuKey[] = Object.keys(
  MENU_REGISTRY,
) as MenuKey[];

/**
 * Is this a key the local registry knows about?
 *
 * NOTE: this is the MOCK-mode registry, so it is NOT the authority on what
 * menu keys exist — the server is (ADR 0012). A server-added key is
 * legitimately unknown here.
 */
export function isMenuKey(value: string): value is MenuKey {
  return Object.prototype.hasOwnProperty.call(MENU_REGISTRY, value);
}
