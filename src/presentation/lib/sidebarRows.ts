/**
 * The sidebar's render rows — the flat, VISIBILITY-FILTERED view of the nav
 * tree.
 *
 * ── The problem this solves ────────────────────────────────────────────────
 *
 * The nav tree (`buildNav`) is the CATALOGUE's structure: what exists and how
 * it nests. It says nothing about who may see what.
 *
 * The sidebar used to combine the two in one pass: it filtered each parent by
 * its own visibility, and then `return null`ed the whole subtree when the
 * parent was denied. That made the PARENT a hard gate on its children — so a
 * role granted "Sample Receiving" but not "Samples" saw NEITHER. The grant
 * existed in the matrix and was simply not rendered.
 *
 * Nothing in the resolution chain wanted that. `resolveVisibility`
 * (`presentation/hooks/menuVisibility.ts`) decides each key independently, and
 * the backend's `get_effective_menus()` does the same. The coupling lived
 * only in this renderer.
 *
 * ── The rule ───────────────────────────────────────────────────────────────
 *
 * Each key is decided on its OWN merits. A parent that is denied but has
 * granted children is still shown — as a **heading**, not a link. The
 * grouping survives; the capability does not.
 *
 *   Samples              ← granted: a link
 *   ├─ Samples List      ← denied:  absent
 *   └─ Sample Receiving  ← granted: a link
 *
 *   Samples              ← DENIED: shown as a heading (not a link)
 *   └─ Sample Receiving  ← granted: a link
 *
 * ── Why this is a separate module ──────────────────────────────────────────
 *
 * It is PURE: no fetching, no React, no DOM. So it can be reasoned about and
 * tested without a browser — which matters, because the jsdom/localStorage
 * combination the component tests rely on is fragile (see the header note in
 * `Sidebar.submenu.test.tsx`).
 */

import type { LucideIcon } from "lucide-react";

import type { NavNode } from "@/presentation/lib/navCatalogue";

/**
 * One row the sidebar renders.
 */
export interface SidebarRowSpec {
  /** The catalogue key — the identity the visibility matrix is keyed on. */
  key: string;
  /** The route the row links to. Empty for a heading row. */
  href: string;
  labelEn: string;
  labelAr: string;
  /** The resolved icon component. */
  icon: LucideIcon;
  /** `0` for a top-level row, `1` for a sub-menu child. */
  depth: 0 | 1;
  /**
   * The catalogue key of the parent this row hangs under.
   *
   * `null` for a top-level row. A CHILD always names its parent — even when
   * the parent was denied and is rendered as a heading.
   */
  parentKey: string | null;
  /**
   * True when the row's PARENT was denied and this row survived on its own.
   *
   * A promoted parent is a HEADING: it labels the group but links nowhere,
   * because the capability it names was not granted.
   */
  isPromoted: boolean;
  /**
   * True when the row is a non-interactive label.
   *
   * A heading row is rendered as text — never as an `<a href>`. It must not
   * offer a link to a page the user is not allowed to open.
   */
  isHeading: boolean;
}

/**
 * The inputs this module needs to decide what a role may see.
 */
export interface SidebarRowOptions {
  /**
   * May this role / user SEE the key?
   *
   * This is the primary filter — the role × menu matrix plus any per-user
   * override, already composed by `useEffectiveMenuVisibility`.
   */
  isVisible: (key: string) => boolean;
  /**
   * May this role / user USE what the key links to?
   *
   * The secondary, additive filter — the `required_permission` the server
   * published for the key. A node with no requirement passes.
   */
  isPermitted: (node: NavNode) => boolean;
}

/**
 * Flatten the nav tree into the rows the sidebar renders.
 *
 * ── The order ──────────────────────────────────────────────────────────────
 *
 * The TREE's order is preserved: a parent, then its children, then the next
 * parent. `buildNav` already sorted the tree by `displayOrder`, so the rows
 * come out in the order the sidebar expects.
 *
 * ── What is dropped ────────────────────────────────────────────────────────
 *
 * A parent with no granted children and no grant of its own contributes
 * nothing — there is no heading to show for an empty group.
 */
export function buildSidebarRows(
  items: readonly NavNode[],
  opts: SidebarRowOptions,
): SidebarRowSpec[] {
  const rows: SidebarRowSpec[] = [];

  for (const item of items) {
    const parentVisible =
      opts.isVisible(item.key) && opts.isPermitted(item);

    // The children carry their own keys, so each one is filtered on its own
    // merits — a parent may be visible while one of its children is not, and
    // a child may be visible while the parent is not.
    const children = (item.children ?? []).filter(
      (child) => opts.isVisible(child.key) && opts.isPermitted(child),
    );

    // Nothing to show: the parent is not granted and no child survived.
    if (!parentVisible && children.length === 0) continue;

    rows.push({
      key: item.key,
      href: item.href,
      labelEn: item.labelEn,
      labelAr: item.labelAr,
      icon: item.icon,
      depth: 0,
      parentKey: null,
      // The parent was denied, so it survives only as a label for the
      // children that were granted.
      isPromoted: !parentVisible,
      // A denied parent must not be a link — the capability it names was
      // not granted, so clicking it would lead to a page the user cannot
      // open.
      isHeading: !parentVisible,
    });

    for (const child of children) {
      rows.push({
        key: child.key,
        href: child.href,
        labelEn: child.labelEn,
        labelAr: child.labelAr,
        icon: child.icon,
        depth: 1,
        parentKey: item.key,
        isPromoted: !parentVisible,
        isHeading: false,
      });
    }
  }

  return rows;
}
