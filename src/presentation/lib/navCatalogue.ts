/**
 * Building the sidebar's nav tree from the server's menu catalogue.
 *
 * ── The shape of the problem ───────────────────────────────────────────────
 * The sidebar used to be a hardcoded `NavItem[]` literal. Everything about
 * it — labels, hrefs, order, groups, sub-menu structure — was written in
 * the SPA, and the backend held a generated copy of the same thing. Two
 * copies, one direction of drift.
 *
 * The catalogue has INVERTED (ADR 0012): the backend owns it, and this
 * module turns the server's flat list into the tree the sidebar renders.
 *
 * ── What is PURE and what is NOT ───────────────────────────────────────────
 * This module is PURE: given a catalogue and an icon resolver, it returns a
 * tree. It performs no fetching and holds no state, so it can be reasoned
 * about (and tested) without a network or a React tree.
 *
 * The one thing it cannot do is resolve an ICON — a `LucideIcon` is a React
 * component, and a component cannot cross the wire. The server publishes an
 * icon NAME; `ICON_BY_NAME` below maps that name to the component. That map
 * is the SPA's remaining "rendering hint" and the ONLY thing it still owns
 * about the menu.
 */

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

import type { MenuCatalogueEntry } from "@/infrastructure/api/clients/menuCatalogueApi";

/**
 * The icon NAME → component map.
 *
 * The server publishes the name (`icon_name`); this resolves it. A name
 * that is not in the map falls back to the group's default, so a server
 * that adds a key with a new icon still renders — with a reasonable icon
 * rather than a crash.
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
 * The fallback icon for a group — used when the server publishes no icon
 * name, or a name the SPA does not know.
 */
const GROUP_FALLBACK_ICON: Record<string, LucideIcon> = {
  lab: FlaskConical,
  client: Building2,
  accounting: Calculator,
  admin: ShieldCheck,
};

const DEFAULT_FALLBACK_ICON: LucideIcon = FileText;

/**
 * Resolve an icon name to a component.
 *
 * The GROUP is a fallback hint: a key with no icon name in a known group
 * gets that group's icon rather than a generic one. So a server-added key
 * with no icon still renders as something plausible.
 */
export function resolveIcon(
  iconName: string | null | undefined,
  group: string,
): LucideIcon {
  if (iconName) {
    const found = ICON_BY_NAME[iconName];
    if (found) return found;
  }
  return GROUP_FALLBACK_ICON[group] ?? DEFAULT_FALLBACK_ICON;
}

/**
 * One node of the sidebar's nav tree.
 *
 * A node is either a TOP-LEVEL item (no `parentKey`) or a CHILD of one.
 */
export interface NavNode {
  /** The catalogue key — the identity the visibility matrix is keyed on. */
  key: string;
  labelEn: string;
  labelAr: string;
  /** The route the item links to. */
  href: string;
  /** The sidebar group. */
  group: string;
  /** The sort order within the catalogue. */
  displayOrder: number;
  /** The resolved icon component. */
  icon: LucideIcon;
  /**
   * The permission the user must hold for this item to be shown.
   *
   * `null` means the server published no requirement. This is the
   * SECONDARY, ADDITIVE filter — the role × menu matrix remains the
   * PRIMARY one.
   */
  requiredPermission: string | null;
  /** The child items, when this node is a parent. */
  children?: NavNode[];
}

/**
 * Build the sidebar's nav tree from the server's flat catalogue.
 *
 * ── The rules ──────────────────────────────────────────────────────────────
 *
 *  1. **ORDER** — by `displayOrder`, then by key. The key tiebreak keeps the
 *     order STABLE across catalogue reads, so the sidebar does not reshuffle
 *     when two keys share an order.
 *
 *  2. **PARENTING** — a row with a `parentKey` becomes a child of that key.
 *     A child whose parent is NOT in the catalogue is promoted to a
 *     top-level item: it must remain reachable. Dropping it would make a
 *     server-added key invisible because of a half-configured parent.
 *
 *  3. **THE PARENT IS THE LINK** — a parent with children still links to
 *     its OWN `href`. The children are additional entries beneath it. (The
 *     sidebar renders the parent as a link AND its children, matching the
 *     pre-inversion behaviour.)
 *
 *  4. **AN ORPHAN PARENT** — a catalogue key that is named as a `parentKey`
 *     but has no row of its own does not appear. There is nothing to render
 *     for it: no label, no href, no icon.
 */
export function buildNav(
  catalogue: readonly MenuCatalogueEntry[],
): NavNode[] {
  // Index by key so the parenting pass is O(n) rather than O(n²).
  const byKey = new Map<string, MenuCatalogueEntry>();
  for (const entry of catalogue) {
    byKey.set(entry.key, entry);
  }

  const childrenOf = new Map<string, MenuCatalogueEntry[]>();
  const roots: MenuCatalogueEntry[] = [];

  for (const entry of catalogue) {
    const parentKey = entry.parentKey;
    if (parentKey && byKey.has(parentKey)) {
      const siblings = childrenOf.get(parentKey);
      if (siblings) siblings.push(entry);
      else childrenOf.set(parentKey, [entry]);
    } else {
      // No parent, or the parent is not in the catalogue — either way this
      // is a top-level item.
      roots.push(entry);
    }
  }

  const toNode = (entry: MenuCatalogueEntry): NavNode => ({
    key: entry.key,
    labelEn: entry.labelEn,
    labelAr: entry.labelAr,
    href: entry.href,
    group: entry.group,
    displayOrder: entry.displayOrder,
    icon: resolveIcon(entry.iconName, entry.group),
    requiredPermission: entry.requiredPermission,
  });

  const byOrder = (a: MenuCatalogueEntry, b: MenuCatalogueEntry) =>
    a.displayOrder - b.displayOrder || a.key.localeCompare(b.key);

  roots.sort(byOrder);

  return roots.map((entry) => {
    const node = toNode(entry);
    const children = childrenOf.get(entry.key);
    if (!children || children.length === 0) return node;
    children.sort(byOrder);
    return {
      ...node,
      children: children.map(toNode),
    };
  });
}
