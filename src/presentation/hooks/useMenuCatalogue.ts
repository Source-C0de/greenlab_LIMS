import { useMemo } from "react";
import { isApiEnabled } from "@/infrastructure/api/api";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import type { TokenFamily } from "@/infrastructure/api/auth";
import {
  listMenuCatalogue,
  type MenuCatalogueEntry,
} from "@/infrastructure/api/clients/menuCatalogueApi";
import { MENU_REGISTRY } from "@/infrastructure/mock/data/menuPermissions";
import { buildNav, type NavNode } from "@/presentation/lib/navCatalogue";

/**
 * The server's menu-key catalogue — the STRUCTURE of the sidebar.
 *
 * ── Two modes, two sources, ONE shape ─────────────────────────────────────
 *
 * **API mode** (`VITE_USE_API=true`) — `GET /admin/menu-keys`.
 *
 * The server owns the catalogue (ADR 0012), so a menu item added on the
 * server reaches the sidebar with no frontend change and no rebuild. That
 * is the whole point of the inversion.
 *
 * **Mock mode** — the local `MENU_REGISTRY`.
 *
 * The registry is the MOCK-MODE catalogue. It is GENERATED from the
 * backend's `menu_catalogue.py` (the authoring source, ADR 0012), so the
 * two modes agree about what exists.
 *
 * ── What the catalogue is authoritative for ────────────────────────────────
 *
 * | Field                 | Authoritative source            |
 * |-----------------------|---------------------------------|
 * | which items exist     | the catalogue                   |
 * | labels, href, group   | the catalogue                   |
 * | order, sub-menu tree  | the catalogue                   |
 * | required permission   | the catalogue                   |
 * | the ICON COMPONENT    | the local map (a React value)   |
 *
 * The icon is the only thing the SPA still resolves locally: a
 * `LucideIcon` is a React component and cannot cross the wire, so the
 * server publishes a NAME.
 *
 * ── The fallback rule ─────────────────────────────────────────────────────
 * In API mode, if the server read is pending or has failed, the LOCAL
 * registry is used so the sidebar is never empty. Once the server HAS
 * answered, its answer is final.
 *
 * The same rule as `useEffectiveMenuVisibility` and `usePermissions` — one
 * mental model for "the server decides, the local copy is the fallback".
 */
export function useMenuCatalogue(
  family: TokenFamily = "tenant",
): {
  /** The flat catalogue — the raw server rows, for the admin UI. */
  entries: readonly MenuCatalogueEntry[];
  /** The nav tree the sidebar renders. */
  nav: NavNode[];
  /** Whether the server has actually answered. */
  isResolved: boolean;
  /** Whether the catalogue came from the server (vs. the local mirror). */
  isFromServer: boolean;
} {
  const apiEnabled = isApiEnabled();

  const query = useQuery<MenuCatalogueEntry[]>({
    queryKey: ["api", "admin", "menu-keys", "catalogue", family],
    queryFn: () => listMenuCatalogue(family),
    enabled: apiEnabled,
    // The catalogue changes rarely, but a superadmin adding a menu item
    // should see it appear without a manual reload.
    refetchOnWindowFocus: true,
    staleTime: 5 * 60_000,
  });

  // The server's answer when there is one; the local mirror otherwise.
  const entries: readonly MenuCatalogueEntry[] =
    apiEnabled && query.data ? query.data : localCatalogue();

  /*
    The nav tree is MEMOISED: `buildNav` sorts and maps the whole
    catalogue, and the sidebar re-renders on every location change — so
    rebuilding the tree each time was pure waste. `localCatalogue()` is
    itself cached at module level, so the mock-mode entries keep a stable
    identity and this memo holds.
  */
  const nav = useMemo(() => buildNav(entries), [entries]);

  return {
    entries,
    nav,
    isResolved: !apiEnabled || query.data !== undefined,
    isFromServer: apiEnabled && query.data !== undefined,
  };
}

/**
 * The local mirror of the catalogue, in the server's shape.
 *
 * The mock `MENU_REGISTRY` carries the same 32 keys the backend's
 * `menu_catalogue.py` does, plus the display order, the icon name, the
 * parent key and the required permission — so the two modes hand the SAME
 * shape to `buildNav` and the sidebar renders identically in both.
 *
 * The one field the server cannot send is the icon COMPONENT; the registry
 * carries it and `resolveIcon` maps the published NAME to a component. The
 * registry's `iconName` is the same name the server publishes, so the
 * resolution path is identical in both modes.
 */
let localCache: MenuCatalogueEntry[] | null = null;

function localCatalogue(): MenuCatalogueEntry[] {
  if (localCache) return localCache;
  localCache = Object.values(MENU_REGISTRY).map((entry) => ({
    key: entry.key,
    labelEn: entry.labelEn,
    labelAr: entry.labelAr,
    group: entry.group,
    href: entry.href,
    displayOrder: entry.displayOrder,
    requiredPermission: entry.requiredPermission ?? null,
    iconName: entry.iconName,
    parentKey: entry.parentKey ?? null,
  }));
  return localCache;
}
