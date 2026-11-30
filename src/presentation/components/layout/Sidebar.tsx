import { Link, useLocation } from "wouter";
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
import { useAppContext, type Role } from "@/presentation/providers/AppContext";
import { useAuth } from "@/presentation/providers/AuthContext";
import { useRolePermissions } from "@/presentation/hooks/useRolePermissions";
import { useEffectiveMenuVisibility } from "@/presentation/hooks/useEffectiveMenuVisibility";
import { isApiEnabled } from "@/infrastructure/api/api";
import { MENU_REGISTRY, type MenuKey } from "@/infrastructure/mock/data/menuPermissions";
import type { ToggleableRole } from "@/infrastructure/mock/data/rolePermissions";

/**
 * A sub-menu entry AS AUTHORED in the nav data.
 *
 * The icon is NOT written here — it is resolved from `MENU_REGISTRY` when
 * the nav tree is built (see `ResolvedNavChild`), so a child row and its
 * registry entry can never disagree about the icon.
 */
interface NavChild {
  href: string;
  labelEn: string;
  labelAr: string;
  key: MenuKey;
}

/**
 * A sub-menu entry AFTER the icon has been resolved from the registry.
 */
interface ResolvedNavChild extends NavChild {
  icon: LucideIcon;
}

interface NavItem {
  href: string;
  labelEn: string;
  labelAr: string;
  icon: LucideIcon;
  /**
   * The roles this item belongs to by default.
   *
   * This is a DEFAULT, not a ceiling. An item is a candidate for a role
   * when the role is listed here **or** when the role × menu matrix
   * enables its key — so an admin can grant a menu to a role that did not
   * have it by default. The matrix is what actually decides; see
   * `useEffectiveMenuVisibility`.
   */
  roles: string[];
  key: MenuKey;
  /**
   * The authored sub-menu entries. `getNavItems()` resolves each child's
   * icon from the registry and returns `NavItem`s whose children are
   * `ResolvedNavChild`s.
   */
  children?: NavChild[];
}

/**
 * A `NavItem` after the nav tree has been built — its children (if any)
 * carry a resolved icon.
 */
interface ResolvedNavItem extends Omit<NavItem, "children"> {
  children?: ResolvedNavChild[];
}

interface SidebarProps {
  isOpen: boolean;
}

/**
 * How deep a nav row sits: 0 = top-level, 1 = child of a top-level row.
 */
type NavDepth = 0 | 1;

interface NavRow {
  href: string;
  depth: NavDepth;
}

/**
 * Stable identity for a nav row: its href plus its depth in the tree.
 *
 * The depth is part of the identity because a parent and one of its
 * children can share an href — `samples` is both `/samples`.
 */
function rowKey(href: string, depth: NavDepth): string {
  return `${depth}:${href}`;
}

/**
 * Does `href` cover the current `location`?
 *
 * A link is "current" when the browser path IS the link target, or when it
 * is a nested route UNDER the link target (`/samples` covers `/samples/ABC`).
 * The trailing-slash form stops `/samples` from swallowing a sibling that
 * merely shares a textual prefix.
 *
 * Shared by the parent row and the child row so the two can never drift.
 */
function pathMatches(location: string, href: string): boolean {
  if (location === href) return true;
  return location.startsWith(`${href}/`);
}

/**
 * The key of the SINGLE nav row that owns the current location, or null.
 *
 * Longest-match wins: among every row whose href covers the location, the
 * one with the LONGEST href is the most specific and is the one that lights
 * up. Ties (a parent and its child sharing an href — `/samples` is both)
 * are broken by DEPTH, so the child wins: the parent is a category label
 * and the child names the page you are actually on.
 *
 * Exactly one row in the sidebar is ever highlighted.
 */
function pickActiveRowKey(location: string, rows: NavRow[]): string | null {
  let best: NavRow | null = null;
  for (const row of rows) {
    if (!pathMatches(location, row.href)) continue;
    if (
      !best ||
      row.href.length > best.href.length ||
      (row.href.length === best.href.length && row.depth > best.depth)
    ) {
      best = row;
    }
  }
  return best ? rowKey(best.href, best.depth) : null;
}

interface SidebarRowProps {
  href: string;
  labelEn: string;
  labelAr: string;
  icon: LucideIcon;
  isActive: boolean;
  isRtl: boolean;
  /** 0 = top-level row, 1 = child row. */
  depth: NavDepth;
}

/**
 * One nav row.
 *
 * The parent row and the child row share this template ON PURPOSE: a child
 * is the SAME kind of thing as a parent — same icon, same type size, same
 * active highlight. The only difference is that a child carries no leading
 * padding of its own, because its container already indents it (the
 * vertical guide line it hangs from). Subordination is carried by POSITION,
 * not by a different format.
 *
 * One template, not two, because two hand-written templates is exactly how
 * the sub-menu ended up looking nothing like the main menu in the first
 * place.
 */
function SidebarRow({
  href,
  labelEn,
  labelAr,
  icon: Icon,
  isActive,
  isRtl,
  depth,
}: SidebarRowProps) {
  // A child sits inside the indented sub-menu container, which already
  // provides the leading offset (and the guide line). Giving the child
  // `px-3` as well would push its icon off the guide line, so the child
  // keeps its trailing padding only.
  const padding = depth === 0 ? "px-3" : "ps-0 pe-3";

  return (
    <Link
      href={href}
      className={`
        flex items-center ${padding} py-2.5 text-[15px] font-normal rounded-md transition-colors
        ${isActive
          ? 'bg-sidebar-active text-sidebar-active-foreground'
          : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground'
        }
      `}
    >
      {/*
        The gap between the icon and the label is a margin on the icon's
        END side (the icon is first in the DOM, the label second), so `me-3`
        mirrors automatically. A `ml-3`/`mr-3` ternary would be a second
        source of truth that can disagree with `dir="rtl"`.
      */}
      <Icon className={`h-5 w-5 me-3 ${isActive ? 'text-sidebar-active-foreground' : 'text-muted-foreground'}`} />
      {isRtl ? labelAr : labelEn}
    </Link>
  );
}

export function Sidebar({ isOpen }: SidebarProps) {
  // `location` reads the current path for active-link styling. We no
  // longer need `setLocation` here — logout moved to the header dropdown.
  const [location] = useLocation();
  const { currentRole, language } = useAppContext();
  // `user` is still read here for per-user menu overrides; `logout`
  // moved out with the footer (see `Header.tsx`).
  const { user, superadminUser } = useAuth();
  const rolePerms = useRolePermissions();
  const isRtl = language === "ar";

  // ── The platform identity ──────────────────────────────────────────────
  //
  // `currentRole` is a VIEW concern: only the TENANT auth paths write it
  // (`AuthContext.setCurrentRole`). A superadmin who signed in at
  // `/superadmin` never touches that slot, so it stays at the `"admin"`
  // fallback and the sidebar rendered the TENANT nav list (Dashboard,
  // Samples, Accounting, …) — every one of which bounced to `/login`,
  // because those routes are guarded by the tenant session the superadmin
  // does not have.
  //
  // The SESSION is the authoritative source for an access decision. The
  // platform session's own user carries the platform role, so the platform
  // nav is derived from it. `superadminUser` is non-null exactly when the
  // platform session is authenticated.
  const isSuperadmin = superadminUser !== null;

  // If a non-superadmin role was disabled by superadmin, fall back to "admin"
  // so the sidebar stays usable (the dropdown already hides the disabled role).
  //
  // In API mode this fallback is a FICTION and is deliberately skipped: the
  // server resolves the menu set from the user's REAL role
  // (`GET /auth/me/menus`), so rendering an "admin" sidebar to a disabled
  // analyst would show menus the server never granted. The role toggle is
  // a mock-mode affordance; in API mode the signed-in user's role is the
  // only one that exists.
  //
  // For a platform session this is `"superadmin"` — the platform nav branch
  // below returns before any tenant filter runs, so the value only decides
  // which branch is taken and the `useEffectiveMenuVisibility` superadmin
  // short-circuit, both of which handle `"superadmin"` correctly
  // (`menuVisibility.ts:51`, `useEffectiveMenuVisibility.ts:89`).
  const effectiveRole: Role = isSuperadmin
    ? "superadmin"
    : currentRole === "superadmin" ||
        rolePerms.isEnabled(currentRole as ToggleableRole)
      ? currentRole
      : isApiEnabled()
        ? currentRole
        : "admin";

  // The role is passed in so the role × menu matrix is read from the
  // server in API mode — without it, a menu assignment made on another
  // device would never reach this sidebar.
  const visibility = useEffectiveMenuVisibility(effectiveRole);

  const getNavItems = (): ResolvedNavItem[] => {
    // Superadmin gets a minimal sidebar: the platform console and its three
    // sub-screens. The `isEnabled` filter is bypassed for superadmin so they
    // can preview what the configured sidebar looks like for every other role.
    //
    // ALL FOUR routes are platform-guarded (`platformOnly`), so none of them
    // bounces a superadmin to the tenant login screen. `/admin/settings` is
    // the platform's OWN settings route — the tenant `/settings` stays
    // available to the laboratory roles that have it.
    if (isSuperadmin) {
      return [
        { href: "/admin", labelEn: "SaaS Admin", labelAr: "إدارة النظام", icon: ShieldCheck, roles: ["superadmin"], key: "saas_admin" },
        { href: "/admin/users", labelEn: "Users", labelAr: "المستخدمون", icon: UserCog, roles: ["superadmin"], key: "saas_admin" },
        { href: "/admin/roles", labelEn: "Role Permissions", labelAr: "صلاحيات الأدوار", icon: ShieldCheck, roles: ["superadmin"], key: "saas_admin" },
        { href: "/admin/settings", labelEn: "Settings", labelAr: "الإعدادات", icon: Settings, roles: ["superadmin"], key: "settings" },
      ];
    }

    const items: NavItem[] = [];

    // Dashboard - only for roles that need the general operational dashboard.
    items.push({
      href: "/dashboard",
      labelEn: "Dashboard",
      labelAr: "لوحة القيادة",
      icon: LayoutDashboard,
      roles: ["admin", "lab_manager", "analyst", "receptionist"],
      key: "dashboard",
      children: [
        { href: "/dashboard/marketing", labelEn: "Marketing Reports", labelAr: "تقارير التسويق", key: "marketing_reports" },
      ],
    });

    // Client Portal items.
    items.push(
      { href: "/client-portal", labelEn: "My Portal", labelAr: "بوابتي", icon: Building2, roles: ["client"], key: "client_portal" },
      { href: "/samples", labelEn: "My Samples", labelAr: "عيناتي", icon: FlaskConical, roles: ["client"], key: "my_samples" },
      { href: "/reports", labelEn: "My Reports", labelAr: "تقاريري", icon: FileText, roles: ["client"], key: "my_reports" },
      { href: "/invoices", labelEn: "My Invoices", labelAr: "فواتيري", icon: Receipt, roles: ["client"], key: "my_invoices" }
    );

    // Accounting items.
    items.push(
      { href: "/accounting/dashboard", labelEn: "Finance Dashboard", labelAr: "اللوحة المالية", icon: LayoutDashboard, roles: ["accountant", "admin"], key: "accounting_dashboard" },
      { href: "/accounting/journals", labelEn: "General Journal", labelAr: "القيود اليومية", icon: FileText, roles: ["accountant"], key: "accounting_journals" },
      { href: "/accounting/ledger", labelEn: "General Ledger", labelAr: "الأستاذ العام", icon: GitCommit, roles: ["accountant"], key: "accounting_ledger" },
      { href: "/accounting/reports", labelEn: "Financial Reports", labelAr: "التقارير المالية", icon: BarChart3, roles: ["accountant"], key: "accounting_reports" },
      { href: "/accounting/chart-of-accounts", labelEn: "Accounts Tree", labelAr: "شجرة الحسابات", icon: Calculator, roles: ["accountant"], key: "chart_of_accounts" }
    );

    // Laboratory items.
    items.push(
      { href: "/samples", labelEn: "Samples", labelAr: "العينات", icon: FlaskConical, roles: ["admin", "lab_manager", "analyst"], key: "samples",
        children: [
          { href: "/samples", labelEn: "Samples List", labelAr: "قائمة العينات", key: "samples" },
          { href: "/samples/receiving", labelEn: "Sample Receiving", labelAr: "استلام العينات", key: "samples_receiving" },
        ] },
      // { href: "/samples/receiving", labelEn: "Sample Receiving", labelAr: "استلام العينات", icon: FlaskConical, roles: ["receptionist"], key: "samples_receiving" },
      { href: "/workflow", labelEn: "Workflow", labelAr: "سير العمل", icon: FolderKanban, roles: ["admin", "lab_manager", "analyst"], key: "workflow" },
      { href: "/quotations", labelEn: "Quotations", labelAr: "عروض الأسعار", icon: FileText, roles: ["admin", "lab_manager"], key: "quotations" },
      { href: "/client-requests", labelEn: "Client Requests", labelAr: "طلبات العملاء", icon: ClipboardList, roles: ["admin", "lab_manager", "receptionist"], key: "client_requests" },
      { href: "/technical-evaluation", labelEn: "Technical Evaluation", labelAr: "التقييم الفني", icon: ClipboardCheck, roles: ["admin", "lab_manager"], key: "technical_evaluation" },
      { href: "/clients", labelEn: "Clients", labelAr: "العملاء", icon: Users, roles: ["admin", "lab_manager", "receptionist"], key: "clients" },
      { href: "/reports", labelEn: "Reports", labelAr: "التقارير", icon: FileText, roles: ["admin", "lab_manager", "analyst", "receptionist"], key: "reports" },
      { href: "/inventory", labelEn: "Inventory", labelAr: "المخزون", icon: Package, roles: ["admin", "lab_manager", "receptionist"], key: "inventory" },
      { href: "/analytics", labelEn: "Analytics", labelAr: "التحليلات", icon: BarChart3, roles: ["admin", "lab_manager"], key: "analytics" },
      { href: "/approvals", labelEn: "Test Approvals", labelAr: "اعتماد الاختبارات", icon: ClipboardCheck, roles: ["admin", "lab_manager"], key: "test_approvals" },
      { href: "/approvals/my-submissions", labelEn: "My Submissions", labelAr: "طلباتي", icon: ClipboardCheck, roles: ["admin", "lab_manager", "analyst"], key: "my_submissions" }
    );

    // Billing — shared by admin and accountant. The label comes from
    // `MENU_REGISTRY` so both the sidebar and the "Assign Menus" modal
    // show the same name for the same key.
    items.push(
      { href: "/invoices", labelEn: "Billing", labelAr: "الفوترة", icon: Receipt, roles: ["admin", "accountant"], key: "billing" }
    );

    // Administration.
    //
    // ONLY "Users" survives for a laboratory admin. `/admin` (the SaaS
    // console — tenant list, pricing, global feature flags) and
    // `/admin/roles` (the role matrix, whose every WRITE is
    // superadmin-only server-side) are PLATFORM-ONLY routes: they are
    // guarded by `platformOnly`, so a tenant admin would be bounced to
    // `/superadmin` — a login screen they have no credentials for.
    //
    // `/admin/users` is different: the backend guards it with
    // `require_admin_or_superadmin` / `require_authenticated_or_superadmin`
    // (in the backend's `app/core/deps.py`), which accept a tenant `admin`
    // token, and the route is now a dual-family route (`allowPlatform`).
    //
    // The `saas_admin` key is deliberately NOT split into a dedicated
    // `admin_users` key. The backend's menu catalogue is generated from
    // THIS registry (`backend/scripts/sync_menu_catalogue.py --check` is a
    // CI gate), the backend's legacy key map collapses `users`/`roles` into
    // `saas_admin` and "cannot be split again"
    // (`backend/app/domains/roles/menu_catalogue.py`), and
    // `useEffectiveMenuVisibility` treats a key the server never mentions
    // as DENIED — so a new key would hide the link in API mode.
    items.push(
      { href: "/admin/users", labelEn: "Users", labelAr: "المستخدمون", icon: UserCog, roles: ["admin"], key: "saas_admin" }
    );

    // Specifications.
    items.push({
      href: "/specifications",
      labelEn: "Specifications",
      labelAr: "المواصفات",
      icon: GitCommit,
      roles: ["admin", "lab_manager"],
      key: "specifications",
      children: [
        { href: "/specifications", labelEn: "Specification List", labelAr: "قائمة المواصفات", key: "specifications" },
        // { href: "/specifications/library", labelEn: "Test Parameters", labelAr: "معلمات الاختبار", key: "specifications_library" },
        { href: "/specifications/test-master", labelEn: "Test List", labelAr: "سجل الاختبارات", key: "specifications_tests" },
        { href: "/specifications/test-parameters", labelEn: "Test Parameter", labelAr: "كتالوج معلمات الاختبار", key: "specifications_test_parameters" },
        { href: "/specifications/approval", labelEn: "Approval Queue", labelAr: "قائمة الاعتماد", key: "specifications_approval" },
        { href: "/specifications/history", labelEn: "Version History", labelAr: "سجل الإصدارات", key: "specifications_history" },
      ]
    });

    items.push({ href: "/settings", labelEn: "Settings", labelAr: "الإعدادات", icon: Settings, roles: ["admin", "lab_manager", "analyst", "client", "accountant"], key: "settings" });

    // Step 1: candidate filter.
    //
    // An item is a candidate when the role is in its default `roles` list
    // OR when the permission layers enable its key. The second clause is
    // what lets an admin GRANT a menu to a role that did not have it by
    // default — the old code hard-filtered on `roles` alone, so the
    // matrix could only ever subtract.
    //
    // The user id is passed here too: a per-user "grant" must be able to
    // pull an item in, or the final filter below would never see it.
    const candidates = items.filter(
      (item) =>
        item.roles.includes(effectiveRole) ||
        visibility.isEnabled(item.key, effectiveRole, user?.id),
    );

    // Step 2: composited visibility filter — global kill-switch + role
    // default + per-user override. `useEffectiveMenuVisibility` already
    // returns a fresh closure on every change, so this re-runs whenever
    // any of the three stores mutate.
    // (superadmin is bypassed above by returning early)
    return candidates
      .filter((item) => visibility.isEnabled(item.key, effectiveRole, user?.id))
      .map((item): ResolvedNavItem => {
        // No authored children → no resolved children. `children` is
        // dropped rather than passed through, because the authored
        // `NavChild[]` carries no icon.
        if (!item.children) {
          const { children: _children, ...rest } = item;
          return rest;
        }
        const filteredChildren = item.children
          .filter((child) => visibility.isEnabled(child.key, effectiveRole, user?.id))
          // The icon comes from the registry — the SAME source the "Assign
          // Menus" modal reads — so a child row and its registry entry can
          // never disagree. `MenuKey` is a closed union, so this lookup is
          // exhaustive by construction and can never miss.
          .map((child): ResolvedNavChild => ({ ...child, icon: MENU_REGISTRY[child.key].icon }));
        return { ...item, children: filteredChildren.length > 0 ? filteredChildren : undefined };
      });
  };

  const navItems = getNavItems();

  // Resolve which row owns the current location ONCE, before the JSX.
  //
  // The parent and one of its children can share an href (`samples` is both
  // `/samples`), so "does this row match?" is not enough on its own — two
  // rows would light up at once. `pickActiveRowKey` picks the single most
  // specific row (longest href; deeper level breaks a tie), so exactly one
  // row in the sidebar is ever highlighted.
  const navRows: NavRow[] = navItems.flatMap((item) => [
    { href: item.href, depth: 0 as NavDepth },
    ...(item.children ?? []).map(
      (child): NavRow => ({ href: child.href, depth: 1 as NavDepth }),
    ),
  ]);
  const activeKey = pickActiveRowKey(location, navRows);
  const isActiveRow = (href: string, depth: NavDepth) =>
    activeKey === rowKey(href, depth);

  return (
    <aside className={`
      no-print
      fixed md:sticky top-0 z-40 h-screen w-64 bg-sidebar border-border
      transition-transform duration-300 ease-in-out flex flex-col
      ${isOpen ? 'translate-x-0' : isRtl ? 'translate-x-full md:translate-x-0' : '-translate-x-full md:translate-x-0'}
      ${isRtl ? 'border-l' : 'border-r'}
    `}>
      <div className="h-16 flex items-center px-6 border-b border-sidebar-border bg-sidebar-primary text-sidebar-primary-foreground">
        <FlaskConical className="h-6 w-6 mr-2 rtl:ml-2 rtl:mr-0" />
        <span className="font-bold text-lg tracking-tight">GreenLabLIMS <span className="font-light opacity-80">KSA</span></span>
      </div>

      <div className="flex-1 overflow-y-auto py-4">
        <nav className="space-y-1 px-3">
          {navItems.map((item) => {
            const isActive = isActiveRow(item.href, 0);

            return (
              <div key={item.href} className="space-y-1">
                <SidebarRow
                  href={item.href}
                  labelEn={item.labelEn}
                  labelAr={item.labelAr}
                  icon={item.icon}
                  isActive={isActive}
                  isRtl={isRtl}
                  depth={0}
                />

                {/*
                  The visibility gate is UNCHANGED in behaviour: the old
                  expression was `isActive || location.startsWith(item.href)`,
                  and because `isActive` already included
                  `location === item.href`, that was logically identical to
                  `location.startsWith(item.href)` alone.

                  It can no longer be written in terms of `isActive`,
                  because `isActive` is now the SINGLE owner of the
                  highlight: on `/samples` the child owns it and the parent
                  does not — yet the sub-menu must still render there.
                */}
                {item.children && location.startsWith(item.href) && (
                  <div className="ms-8 space-y-1 mt-1 border-s border-sidebar-border ps-2">
                    {item.children
                      .map((child: ResolvedNavChild) => (
                        <SidebarRow
                          key={child.href}
                          href={child.href}
                          labelEn={child.labelEn}
                          labelAr={child.labelAr}
                          icon={child.icon}
                          isActive={isActiveRow(child.href, 1)}
                          isRtl={isRtl}
                          depth={1}
                        />
                      ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}