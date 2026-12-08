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
import { useMenuCatalogue } from "@/presentation/hooks/useMenuCatalogue";
import { usePermissions } from "@/presentation/hooks/usePermissions";
import { isApiEnabled } from "@/infrastructure/api/api";
import type { ToggleableRole } from "@/infrastructure/mock/data/rolePermissions";
import type { NavNode } from "@/presentation/lib/navCatalogue";
import { buildSidebarRows, type SidebarRowSpec } from "@/presentation/lib/sidebarRows";

/**
 * The sidebar.
 *
 * ── It is DATA-DRIVEN now ────────────────────────────────────────────────
 * The `NavItem[]` literal that used to live here is GONE. The structure
 * comes from the server's menu catalogue (`GET /admin/menu-keys` in API
 * mode, the local `MENU_REGISTRY` in mock mode), and the labels, hrefs,
 * order, groups and sub-menu structure all come with it.
 *
 * That is what makes "add a menu item without a code change" possible
 * (ADR 0012): a key inserted into `menu_keys` reaches the sidebar with no
 * frontend change and no rebuild.
 *
 * ── The three filters a node must pass ────────────────────────────────────
 *
 *  1. **THE MATRIX** (`useEffectiveMenuVisibility`) — the PRIMARY filter.
 *     "May this role SEE the item?" The server resolves the role × menu
 *     matrix (`GET /auth/me/menus`) plus the per-user overrides.
 *
 *  2. **THE PERMISSION** (`usePermissions`) — the SECONDARY, ADDITIVE
 *     filter. "May this role USE what the item links to?" A node whose
 *     `required_permission` the user does not hold is HIDDEN, even when the
 *     matrix grants it.
 *
 *     The two are deliberately NOT merged. They answer different questions,
 *     and merging them would either widen the sidebar (showing an item
 *     whose API the user cannot call) or narrow the API (denying a call the
 *     matrix permits). Keeping them apart lets an admin grant access
 *     without granting a link, and vice versa.
 *
 *  3. **THE GLOBAL KILL-SWITCH** — inside the matrix hook; a platform-wide
 *     "hide this menu everywhere" that wins over everything else.
 *
 * ── The icon is the one local thing ───────────────────────────────────────
 * A `LucideIcon` is a React component and cannot cross the wire, so the
 * server publishes an icon NAME and `resolveIcon` maps it to a component.
 * That is the SPA's entire remaining "rendering hint" role.
 */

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
 *
 * ── The heading variant ────────────────────────────────────────────────────
 *
 * A row can render as a HEADING: a non-interactive label that groups the
 * granted children beneath it. It happens when the parent's own capability
 * was denied but one of its children was granted — the grouping survives,
 * the link does not.
 *
 * A heading must NOT be an `<a href>`. It names a page the user was not
 * granted, so linking to it would offer a route the router will refuse.
 */
function SidebarRow({
  href,
  labelEn,
  labelAr,
  icon: Icon,
  isActive,
  isRtl,
  depth,
  isHeading = false,
}: SidebarRowProps & { isHeading?: boolean }) {
  // A child sits inside the indented sub-menu container, which already
  // provides the leading offset (and the guide line). Giving the child
  // `px-3` as well would push its icon off the guide line, so the child
  // keeps its trailing padding only.
  const padding = depth === 0 ? "px-3" : "ps-0 pe-3";

  const className = `
    flex items-center ${padding} py-2.5 text-[15px] font-normal rounded-md transition-colors
    ${isActive
      ? 'bg-sidebar-active text-sidebar-active-foreground'
      : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground'
    }
  `;

  // The icon-to-label gap is a margin on the icon's END side (the icon is
  // first in the DOM, the label second), so `me-3` mirrors automatically. A
  // `ml-3`/`mr-3` ternary would be a second source of truth that can
  // disagree with `dir="rtl"`.
  const iconClass = `h-5 w-5 me-3 ${isActive ? 'text-sidebar-active-foreground' : 'text-muted-foreground'}`;

  if (isHeading) {
    return (
      <div
        className={`${padding} py-2.5 text-[15px] font-normal text-muted-foreground`}
        data-testid={`sidebar-heading-${labelEn}`}
      >
        <Icon className={`${iconClass} opacity-60`} />
        {isRtl ? labelAr : labelEn}
      </div>
    );
  }

  return (
    <Link href={href} className={className}>
      <Icon className={iconClass} />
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

  // The server-resolved permission set — the SECONDARY filter.
  const permissions = usePermissions();

  // The catalogue — the STRUCTURE. Server-owned in API mode, the local
  // mirror in mock mode.
  const { nav } = useMenuCatalogue();

  // ── The platform console's own nav ─────────────────────────────────────
  //
  // The superadmin branch stays HAND-WRITTEN: the platform console is a
  // different surface with a different token family, and `SuperadminRole`
  // is out of scope for the permission matrix. It is deliberately NOT
  // derived from the tenant catalogue.
  //
  // It is built in the SAME shape as a `NavNode` so the rendering path
  // below is shared — one loop, no branching.
  const platformNavItems: NavNode[] = isSuperadmin
    ? [
        { key: "saas_admin", href: "/admin", labelEn: "SaaS Admin", labelAr: "إدارة النظام", icon: ShieldCheck, group: "admin", displayOrder: 10, requiredPermission: null },
        { key: "saas_admin_users", href: "/admin/users", labelEn: "Users", labelAr: "المستخدمون", icon: UserCog, group: "admin", displayOrder: 20, requiredPermission: null },
        { key: "saas_admin_roles", href: "/admin/roles", labelEn: "Role Permissions", labelAr: "صلاحيات الأدوار", icon: ShieldCheck, group: "admin", displayOrder: 30, requiredPermission: null },
        { key: "settings", href: "/admin/settings", labelEn: "Settings", labelAr: "الإعدادات", icon: Settings, group: "admin", displayOrder: 40, requiredPermission: null },
      ]
    : [];

  const navItems: NavNode[] = isSuperadmin
    ? platformNavItems
    : // ── The tenant's own admin entry ────────────────────────────────────
      //
      // The catalogue's `saas_admin` key points at `/admin` — the PLATFORM
      // console. That route is `platformOnly`, so a laboratory admin who
      // clicked it was bounced to `/superadmin`, a login screen they have
      // no credentials for. And the catalogue has no key for `/admin/users`,
      // which IS dual-family and IS the page a laboratory admin needs.
      //
      // So the `saas_admin` node is REPLACED for the tenant with the
      // dual-family "Users" entry, keyed `saas_admin` — the same key the
      // old hardcoded nav used, so the role × menu matrix still resolves it
      // the same way (`useEffectiveMenuVisibility` treats a key the server
      // never mentions as DENIED, and `saas_admin` is a real key).
      //
      // `/admin/roles` stays platform-only: every write on it is
      // superadmin-only server-side.
      //
      // The entry is gated on `users.directory.write`, the permission that
      // guards the directory's WRITES — so only a role that may manage
      // users sees the link, and a custom role must be granted it
      // explicitly.
      nav.map((item) =>
        item.key === "saas_admin"
          ? {
              ...item,
              href: "/admin/users",
              labelEn: "Users",
              labelAr: "المستخدمون",
              icon: UserCog,
              requiredPermission: "users.directory.write",
            }
          : item,
      );

  // ── The render rows ───────────────────────────────────────────────────
  //
  // The nav TREE is the catalogue's structure — what exists and how it
  // nests. It says nothing about who may see what. The RENDER ROWS are the
  // tree after each key has been decided on its OWN merits.
  //
  // This split matters because the old code dropped the whole subtree when
  // the parent was denied — so a role granted "Sample Receiving" but not
  // "Samples" saw neither. The grant existed in the matrix and was simply
  // not rendered. Nothing in the resolution chain wanted that: both
  // `resolveVisibility` and the backend's `get_effective_menus()` decide
  // each key independently.
  //
  // `buildSidebarRows` is PURE and lives in `presentation/lib/sidebarRows.ts`
  // so it can be tested without a DOM.
  const renderRows = buildSidebarRows(navItems, {
    isVisible: (key) => visibility.isEnabled(key, effectiveRole, user?.id),
    isPermitted: (node) =>
      !node.requiredPermission || permissions.has(node.requiredPermission),
  });

  // Resolve which row owns the current location ONCE, before the JSX.
  //
  // The parent and one of its children can share an href (`samples` is both
  // `/samples`), so "does this row match?" is not enough on its own — two
  // rows would light up at once. `pickActiveRowKey` picks the single most
  // specific row (longest href; deeper level breaks a tie), so exactly one
  // row in the sidebar is ever highlighted.
  //
  // The rows come from the SAME filtered list that will be rendered. When
  // they came from the raw tree instead, a promoted child (parent denied,
  // child granted) could be rendered at a depth the active-key calculation
  // knew nothing about — and would never light up.
  const navRows: NavRow[] = renderRows.map((row) => ({
    href: row.href,
    depth: row.depth,
  }));
  const activeKey = pickActiveRowKey(location, navRows);
  const isActiveRow = (href: string, depth: NavDepth) =>
    activeKey === rowKey(href, depth);

  // ── The sub-menu containers ────────────────────────────────────────────
  //
  // Both containers indent their rows the same way (`ms-8` + the `border-s`
  // guide line + `ps-2`), because a child is the same kind of thing in both
  // cases. Only the GATE differs, and it differs because the two parents
  // mean different things.
  //
  //  - A GRANTED parent owns a real page, so its sub-menu is part of that
  //    page's subtree: it opens anywhere under the parent's href.
  //
  //  - A DENIED parent is only a label — there is no page to open — so its
  //    granted children open on their OWN href. This is what keeps a
  //    promoted "Sample Receiving" from appearing on an unrelated page.
  const subMenuContainer = "ms-8 space-y-1 mt-1 border-s border-sidebar-border ps-2";

  /*
    The depth-1 rows, grouped by their parent key.

    Built ONCE instead of filtering `renderRows` inside each parent's
    branch — the sidebar renders one sub-menu per top-level row, so the
    old shape was O(rows × children) on every render.
  */
  const childrenByParent = new Map<string, SidebarRowSpec[]>();
  for (const row of renderRows) {
    if (row.depth !== 1 || !row.parentKey) continue;
    const bucket = childrenByParent.get(row.parentKey);
    if (bucket) bucket.push(row);
    else childrenByParent.set(row.parentKey, [row]);
  }

  /** The sub-menu container for one parent's children. */
  const subMenu = (parentKey: string) => {
    const children = childrenByParent.get(parentKey);
    if (!children || children.length === 0) return null;
    return (
      <div className={subMenuContainer}>
        {children.map((child) => (
          <SidebarRow
            key={child.key}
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
    );
  };

  const childrenOf = (parentKey: string) => {
    const parent = renderRows.find((row) => row.key === parentKey);
    if (!parent) return null;

    /*
      The visibility gate is UNCHANGED in behaviour: the old expression was
      `isActive || location.startsWith(item.href)`, and because `isActive`
      already included `location === item.href`, that was logically identical
      to `location.startsWith(item.href)` alone.

      It can no longer be written in terms of `isActive`, because `isActive`
      is now the SINGLE owner of the highlight: on `/samples` the child owns
      it and the parent does not — yet the sub-menu must still render there.
    */
    if (!location.startsWith(parent.href)) return null;

    return subMenu(parentKey);
  };

  const promotedChildren = (parentKey: string) => {
    /*
      A promoted child is ALWAYS rendered.

      ── Why there is no location gate here ─────────────────────────────────
      A promoted child is one whose parent was DENIED but which was
      granted on its own — "Sample Receiving" for a role that has no
      "Samples" page. It is a real, granted, clickable page.

      Gating it on the current location made it VANISH the moment the
      user opened any other menu, and since the parent's caption is a
      heading rather than a link, there was no way back to it. The grant
      existed in the matrix but was unreachable in practice.

      So the granted child is always in the sidebar. It is not "inside"
      a parent subtree — there is no parent page to be inside — and the
      indent is what carries the grouping, not the routing.

      The GRANTED-parent case (`childrenOf`) keeps its location gate: the
      sub-menu belongs to the parent's page, and showing it elsewhere
      would duplicate the parent's own children.
    */
    return subMenu(parentKey);
  };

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
          {renderRows.map((row) => {
            // A heading is a denied parent that still labels a group of
            // granted children. It is not a link, so it is never "active".
            if (row.isHeading) {
              return (
                <div key={row.key} className="space-y-1">
                  <SidebarRow
                    href={row.href}
                    labelEn={row.labelEn}
                    labelAr={row.labelAr}
                    icon={row.icon}
                    isActive={false}
                    isRtl={isRtl}
                    depth={0}
                    isHeading
                  />
                  {promotedChildren(row.key)}
                </div>
              );
            }

            if (row.depth === 0) {
              return (
                <div key={row.key} className="space-y-1">
                  <SidebarRow
                    href={row.href}
                    labelEn={row.labelEn}
                    labelAr={row.labelAr}
                    icon={row.icon}
                    isActive={isActiveRow(row.href, 0)}
                    isRtl={isRtl}
                    depth={0}
                  />
                  {childrenOf(row.key)}
                </div>
              );
            }

            // A depth-1 row renders inside its parent's sub-menu container,
            // which is emitted by the parent's own branch above.
            return null;
          })}
        </nav>
      </div>
    </aside>
  );
}
