/**
 * Roles & Menu-Permissions API — typed client for `docs/api/users.md` §2.
 *
 * Sibling to `usersApi.ts` — same envelope, same bearer auth, same
 * `isApiEnabled()` gating strategy.
 *
 * WIRE FORMAT
 * -----------
 * The backend sends **snake_case** (`label_en`, `icon_name`, `is_active`,
 * `display_order`, `menu_key`) — see `app/domains/roles/schemas.py::RoleOut`.
 * This module's *public* types stay camelCase so the presentation layer is
 * unaffected; `normalizeRole` / `normalizeMenuKey` / `normalizeMenuCell`
 * bridge the two at the boundary, exactly as `usersApi.normalizeUser` already
 * does.
 *
 * TOKEN FAMILIES
 * --------------
 * These routes live on the TENANT prefix (`/api/v1/admin/roles`) but the
 * guard on each one depends on the OPERATION: the READS accept either
 * family, while every WRITE requires a superadmin token.
 *
 * The client therefore does not decide the family — the CALLER does. Every
 * function takes an explicit `family: TokenFamily`, and the caller states
 * which session it is acting as. See `authToken()` below for why.
 */

import { apiFetch } from "@/infrastructure/api/api";
import { getSuperadminToken, getToken } from "@/infrastructure/api/auth";
import { unwrapData, type SuccessEnvelope } from "@/infrastructure/api/response";
import type { TokenFamily } from "@/infrastructure/api/auth";

// ---------------------------------------------------------------------------
// Types — mirror docs/api/users.md §2 + §5
// ---------------------------------------------------------------------------

export type RoleIconName =
  | "ShieldCheck"
  | "Users"
  | "FlaskConical"
  | "Briefcase"
  | "Calculator"
  | "ClipboardList";

export interface Role {
  role: string; // slug
  labelEn: string;
  labelAr: string;
  descriptionEn: string;
  descriptionAr: string;
  iconName: RoleIconName;
  isActive: boolean;
  isCustom: boolean;
  updatedAt: string;
}

/** The shape the backend actually sends (snake_case). */
interface RawRole {
  role: string;
  label_en: string;
  label_ar: string;
  description_en: string;
  description_ar: string;
  icon_name: string;
  is_active: boolean;
  is_custom: boolean;
  updated_at: string;
}

export interface RoleUpdate {
  labelEn?: string;
  labelAr?: string;
  descriptionEn?: string;
  descriptionAr?: string;
  iconName?: RoleIconName;
}

export interface RoleCreate {
  slug: string;
  labelEn: string;
  labelAr: string;
  descriptionEn: string;
  descriptionAr: string;
  iconName: RoleIconName;
}

export interface RoleStatusUpdate {
  isActive: boolean;
}

export interface RoleMenuCell {
  menuKey: string;
  enabled: boolean;
}

/**
 * The wire shape of a cell in a `PUT /admin/roles/:role/menu-permissions`
 * body.
 *
 * The backend accepts BOTH spellings during the rollout window
 * (`legacy_field("menu_key")` in `app/domains/roles/schemas.py`), but
 * snake_case is the documented Phase-B format and the one every other role
 * route uses — so that is what the client sends.
 */
export interface RoleMenuCellPut {
  menu_key: string;
  enabled: boolean;
}

/** The shape the backend actually sends (snake_case). */
interface RawRoleMenuCell {
  menu_key: string;
  enabled: boolean;
}

export interface RoleMenuPermissions {
  role: string;
  cells: RoleMenuCell[];
}

/** The shape the backend actually sends (snake_case). */
interface RawRoleMenuPermissions {
  role: string;
  cells: RawRoleMenuCell[];
}

export interface RoleMenuPermissionsReplace {
  cells: RoleMenuCellPut[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function unwrap<T>(
  path: string,
  init: Parameters<typeof apiFetch>[1] | undefined,
  family: TokenFamily,
): Promise<T> {
  const env = await apiFetch<SuccessEnvelope<T>>(path, {
    ...init,
    token: authToken(family),
  });
  return unwrapData(env);
}

/**
 * The token a roles route must present.
 *
 * ── Why this exists ──────────────────────────────────────────────────────
 * The roles routes live on the TENANT prefix (`/api/v1/admin/roles`) but are
 * guarded by TWO different token families, split by operation
 * (`backend/app/domains/roles/router.py`):
 *
 *   | operation                        | guard                          | token        |
 *   |----------------------------------|--------------------------------|--------------|
 *   | GET roles / menu-keys / role     | `get_current_user_or_superadmin` | either    |
 *   | POST / PATCH / DELETE roles      | `require_superadmin_role`      | superadmin   |
 *   | GET / PUT menu-permissions       | `require_superadmin_role`      | superadmin   |
 *
 * The two families are mutually exclusive everywhere else
 * (`backend/app/core/deps.py`): `get_current_user` accepts a JWT with
 * `type == "access"` and `get_current_superadmin` accepts
 * `type == "superadmin_access"`. Presenting the wrong one yields 401
 * "Wrong token type".
 *
 * The Roles page is behind `<ProtectedRoute platformOnly>` (`App.tsx:141`),
 * so the caller is a **superadmin** and normally has NO tenant token — yet
 * this client used to send the tenant token on every call. Every request went
 * out unauthenticated and the role table rendered empty.
 *
 * ── Why the family is an explicit parameter ───────────────────────────────
 *
 * The family must follow the session that AUTHENTICATED the current view,
 * not "whichever token happens to be stored". Presenting the superadmin
 * token makes the backend treat the caller as a PLATFORM principal, and
 * every write here is guarded by `require_superadmin_role`
 * (`backend/app/domains/roles/router.py:133,160,183,212,233,259`) — a
 * platform principal skips the tenant checks entirely.
 *
 * So a laboratory admin who also has a superadmin token in storage must
 * NOT have that token presented on their behalf: their writes would be
 * executed with platform authority rather than under the tenant role check.
 * That is exactly what the two-family split (ADR 0007) exists to prevent.
 *
 * The caller therefore states which session it is acting as. This mirrors
 * `usersApi.ts`.
 */
function authToken(family: TokenFamily): string | null {
  return family === "superadmin" ? getSuperadminToken() : getToken();
}

/**
 * Bridge the backend's snake_case role row to this module's camelCase type.
 *
 * Without this the roles page renders empty labels — the backend never sent
 * `labelEn`, and nothing translated it.
 */
function normalizeRole(raw: RawRole): Role {
  return {
    role: raw.role,
    labelEn: raw.label_en,
    labelAr: raw.label_ar,
    descriptionEn: raw.description_en,
    descriptionAr: raw.description_ar,
    iconName: raw.icon_name as RoleIconName,
    isActive: raw.is_active,
    isCustom: raw.is_custom,
    updatedAt: raw.updated_at,
  };
}

/**
 * Bridge the backend's snake_case menu cell to this module's camelCase type.
 *
 * The backend emits `{"menu_key": "samples", "enabled": true}`
 * (`backend/app/domains/roles/schemas.py:98-104`), but this module declared
 * `RoleMenuCell` as `{ menuKey }` and read `c.menuKey` with no normalizer.
 * Every cell therefore read back as `undefined`:
 *
 *     backend sends (c.menu_key): ["samples","reports","test_approvals",...]
 *     frontend reads (c.menuKey):  [undefined, undefined, undefined, ...]
 *
 * The Roles page seeds its "Assign Menus" draft from those cells
 * (`pages/admin/roles.tsx:586-588`), so the modal opened with an EMPTY
 * selection — the role's real menu assignment was invisible, and saving it
 * wrote a wrong matrix back to the server.
 */
function normalizeMenuCell(raw: RawRoleMenuCell): RoleMenuCell {
  return {
    menuKey: raw.menu_key,
    enabled: raw.enabled,
  };
}

// ---------------------------------------------------------------------------
// Menu-keys catalogue — spec §2.1
// ---------------------------------------------------------------------------

/**
 * GET /admin/menu-keys — the backend's menu-key catalogue.
 *
 * The backend now serves the SAME 32 keys the SPA's `MENU_REGISTRY` uses
 * (`backend/app/domains/roles/menu_catalogue.py` is generated from it), so
 * there is no longer a second, 10-key vocabulary to reconcile. The old
 * `SEED_ADMIN_MENU_KEYS` constant in `@/shared/lib/adminMenuKeys` was
 * removed for exactly that reason — it had become a second, wrong source of
 * truth.
 */
export interface AdminMenuKeyResponse {
  key: string;
  labelEn: string;
  labelAr: string;
  group: "lab" | "client" | "accounting" | "admin";
  href: string;
  displayOrder: number;
}

/** The shape the backend actually sends (snake_case). */
interface RawMenuKey {
  key: string;
  label_en: string;
  label_ar: string;
  group: string;
  href: string;
  display_order: number;
}

function normalizeMenuKey(raw: RawMenuKey): AdminMenuKeyResponse {
  return {
    key: raw.key,
    labelEn: raw.label_en,
    labelAr: raw.label_ar,
    group: raw.group as AdminMenuKeyResponse["group"],
    href: raw.href,
    displayOrder: raw.display_order,
  };
}

/** GET /admin/menu-keys */
export async function listMenuKeys(
  family: TokenFamily = "tenant",
): Promise<AdminMenuKeyResponse[]> {
  const raw = await unwrap<RawMenuKey[]>(
    "/admin/menu-keys",
    undefined,
    family,
  );
  return raw.map(normalizeMenuKey);
}

// ---------------------------------------------------------------------------
// Role registry — spec §2.2-§2.7
// ---------------------------------------------------------------------------

/** GET /admin/roles */
export async function listRoles(
  family: TokenFamily = "tenant",
): Promise<Role[]> {
  const raw = await unwrap<RawRole[]>(
    "/admin/roles",
    undefined,
    family,
  );
  return raw.map(normalizeRole);
}

/** GET /admin/roles/:role */
export async function getRole(
  slug: string,
  family: TokenFamily = "tenant",
): Promise<Role> {
  const raw = await unwrap<RawRole>(
    `/admin/roles/${encodeURIComponent(slug)}`,
    undefined,
    family,
  );
  return normalizeRole(raw);
}

/** PATCH /admin/roles/:role — edit metadata. `if_match` for optimistic concurrency. */
export async function updateRole(
  slug: string,
  body: RoleUpdate,
  updatedAt?: string,
  family: TokenFamily = "tenant",
): Promise<Role> {
  // `if_match` is declared on the backend as a bare parameter — `if_match:
  // str | None = None` with NO `Header(...)` annotation
  // (`backend/app/domains/roles/router.py:124`) — so FastAPI binds it as a
  // QUERY parameter. The header this client used to send never reached the
  // handler, leaving the 412 stale-write guard inert. Send it as a query
  // param (the header is kept too, so the call keeps working if the backend
  // is later annotated with `Header(...)`).
  const q = updatedAt ? `?if_match=${encodeURIComponent(updatedAt)}` : "";
  const raw = await unwrap<RawRole>(
    `/admin/roles/${encodeURIComponent(slug)}${q}`,
    {
      method: "PATCH",
      body,
      headers: updatedAt ? { "If-Match": updatedAt } : undefined,
    },
    family,
  );
  return normalizeRole(raw);
}

/** PATCH /admin/roles/:role/status — archive / restore. */
export async function setRoleStatus(
  slug: string,
  body: RoleStatusUpdate,
  family: TokenFamily = "tenant",
): Promise<Role> {
  const raw = await unwrap<RawRole>(
    `/admin/roles/${encodeURIComponent(slug)}/status`,
    {
      method: "PATCH",
      body,
    },
    family,
  );
  return normalizeRole(raw);
}

/** POST /admin/roles — create custom role. */
export async function createRole(
  body: RoleCreate,
  family: TokenFamily = "tenant",
): Promise<Role> {
  const raw = await unwrap<RawRole>(
    "/admin/roles",
    { method: "POST", body },
    family,
  );
  return normalizeRole(raw);
}

/**
 * DELETE /admin/roles/:role — hard delete.
 *
 * ── Why this does not use `unwrap()` ─────────────────────────────────────
 * The backend answers **204 No Content with no envelope**
 * (`backend/app/domains/roles/router.py:197-211`). `apiFetch` returns
 * `undefined` for a 204, and `unwrapData(undefined)` THROWS "Expected a
 * success envelope". So a successful delete used to surface as a confusing
 * error toast and the mutation's `onSuccess` never fired — the row stayed on
 * screen.
 */
export async function deleteRole(
  slug: string,
  family: TokenFamily = "tenant",
): Promise<void> {
  await apiFetch<void>(`/admin/roles/${encodeURIComponent(slug)}`, {
    method: "DELETE",
    token: authToken(family),
  });
}

// ---------------------------------------------------------------------------
// Role menu permissions — spec §2.8-§2.9
// ---------------------------------------------------------------------------

/** GET /admin/roles/:role/menu-permissions */
export async function getRoleMenuPermissions(
  slug: string,
  family: TokenFamily = "tenant",
): Promise<RoleMenuPermissions> {
  const raw = await unwrap<RawRoleMenuPermissions>(
    `/admin/roles/${encodeURIComponent(slug)}/menu-permissions`,
    undefined,
    family,
  );
  return { role: raw.role, cells: raw.cells.map(normalizeMenuCell) };
}

/** PUT /admin/roles/:role/menu-permissions — atomic replace. */
export async function putRoleMenuPermissions(
  slug: string,
  body: RoleMenuPermissionsReplace,
  family: TokenFamily = "tenant",
): Promise<RoleMenuPermissions> {
  const raw = await unwrap<RawRoleMenuPermissions>(
    `/admin/roles/${encodeURIComponent(slug)}/menu-permissions`,
    { method: "PUT", body },
    family,
  );
  return { role: raw.role, cells: raw.cells.map(normalizeMenuCell) };
}
