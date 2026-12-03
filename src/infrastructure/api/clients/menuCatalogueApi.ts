/**
 * `GET /admin/menu-keys` — the server's menu-key CATALOGUE.
 *
 * ── Why this client exists ────────────────────────────────────────────────
 * The sidebar used to be a hardcoded `NavItem[]` literal
 * (`presentation/components/layout/Sidebar.tsx`), with the labels, the hrefs,
 * the order, the groups and the sub-menu structure all written in the SPA.
 * Adding a menu item meant editing this app's source, then regenerating the
 * backend's copy of the catalogue, then deploying both.
 *
 * The catalogue has INVERTED (ADR 0012): the backend owns it
 * (`backend/app/domains/roles/menu_catalogue.py`), and the SPA reads it.
 * So a menu item can now be added with no frontend change at all.
 *
 * ── What the server owns vs. what the SPA still owns ──────────────────────
 *
 * | Field              | Owner | Why                                             |
 * |--------------------|-------|-------------------------------------------------|
 * | `key`              | server | the identity the matrix and the permissions use  |
 * | `label_en/ar`      | server | bilingual copy lives with the role that shows it|
 * | `group`            | server | the sidebar's grouping                          |
 * | `href`             | server | the route the item links to                     |
 * | `display_order`    | server | the order                                       |
 * | `required_permission` | server | the permission the item's backing API needs    |
 * | `parent_key`       | server | the sub-menu structure — server-owned            |
 * | `icon_name`        | server | a NAME — a `LucideIcon` is a React value, so it |
 * |                    |       | cannot cross the wire; the SPA maps the name    |
 *
 * The icon is the ONE piece the SPA must still resolve locally, because a
 * React component is not serialisable. That is the whole of the SPA's
 * remaining "rendering hint" role.
 *
 * ── Token family ──────────────────────────────────────────────────────────
 * The route is guarded by `get_current_user_or_superadmin` — it accepts
 * EITHER family. The family is therefore an explicit parameter, exactly as
 * in `rolesApi.ts`: the caller states which session it is acting as, so a
 * laboratory admin's request is never executed with platform authority.
 */

import { apiFetch, fetchEnvelope } from "@/infrastructure/api/api";
import { getSuperadminToken, getToken } from "@/infrastructure/api/auth";
import type { TokenFamily } from "@/infrastructure/api/auth";

/**
 * One catalogue row, in the SPA's camelCase shape.
 *
 * `key` is a plain `string`, not a closed union: a key the server adds must
 * render without a frontend change. That is the WHOLE POINT of the
 * inversion.
 */
export interface MenuCatalogueEntry {
  /** The catalogue key — the identity the matrix and the permissions use. */
  key: string;
  labelEn: string;
  labelAr: string;
  /** The sidebar group (`lab`, `client`, `accounting`, `admin`, …). */
  group: string;
  /** The route the item links to. */
  href: string;
  /** The sort order within the catalogue. */
  displayOrder: number;
  /**
   * The permission a user must hold for the item to be shown.
   *
   * A SECONDARY, ADDITIVE filter: the role × menu matrix remains the
   * PRIMARY sidebar filter, and a missing permission VETOES an item the
   * matrix grants. `null` means the server published no requirement for
   * this key.
   */
  requiredPermission: string | null;
  /**
   * The NAME of the icon — NOT a component. The SPA maps the name to a
   * `LucideIcon` locally (`presentation/lib/navCatalogue.ts`).
   */
  iconName: string | null;
  /**
   * The parent catalogue key, for a sub-menu entry.
   *
   * `null` for a top-level item. This makes the sub-menu structure
   * SERVER-OWNED: a key the SPA has never seen can still hang under a
   * parent.
   */
  parentKey: string | null;
}

/** The shape the backend actually sends (snake_case). */
interface RawMenuCatalogueEntry {
  key: string;
  label_en: string;
  label_ar: string;
  group: string;
  href: string;
  display_order: number;
  required_permission: string | null;
  icon_name: string | null;
  parent_key: string | null;
}

function normalizeCatalogueEntry(
  raw: RawMenuCatalogueEntry,
): MenuCatalogueEntry {
  return {
    key: raw.key,
    labelEn: raw.label_en,
    labelAr: raw.label_ar,
    group: raw.group,
    href: raw.href,
    displayOrder: raw.display_order,
    requiredPermission: raw.required_permission ?? null,
    iconName: raw.icon_name ?? null,
    parentKey: raw.parent_key ?? null,
  };
}

/**
 * The token a menu-keys request must present.
 *
 * The route accepts either family, so this mirrors `rolesApi.ts`'s
 * `authToken`: the caller states which session it is acting as.
 */
function authToken(family: TokenFamily): string | null {
  return family === "superadmin" ? getSuperadminToken() : getToken();
}

/** GET /admin/menu-keys — the server's menu-key catalogue. */
export async function listMenuCatalogue(
  family: TokenFamily = "tenant",
): Promise<MenuCatalogueEntry[]> {
  const raw = await fetchEnvelope<RawMenuCatalogueEntry[]>(
    "/admin/menu-keys",
    { token: authToken(family) },
  );
  return raw.map(normalizeCatalogueEntry);
}

/** Re-exported so callers do not need to reach into `api.ts` for the primitive. */
export { apiFetch };
