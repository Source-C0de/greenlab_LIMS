/**
 * Users & Roles API — typed client for `docs/api/users.md`.
 *
 * All calls flow through `apiFetch` (Bearer auth, JSON envelopes,
 * structured ApiError). Activated via `VITE_USE_API=true`; the consuming
 * hooks gate on `isApiEnabled()` so the rest of the app stays mock-only.
 */

import { apiFetch, fetchEnvelope } from "@/infrastructure/api/api";
import {
  getSuperadminToken,
  getToken,
  type TokenFamily,
} from "@/infrastructure/api/auth";
import {
  getApiErrorCode as sharedGetApiErrorCode,
  unwrapData,
  unwrapPage,
  type Pagination as WirePagination,
  type SuccessEnvelope,
} from "@/infrastructure/api/response";

// ---------------------------------------------------------------------------
// Types — mirror docs/api/users.md §5
// ---------------------------------------------------------------------------

/**
 * A user's role — a SLUG, not an enum member.
 *
 * The backend stores `users.role` as a free-form `VARCHAR` and validates
 * it against the `roles` registry (ADR 0010), so a tenant-defined custom
 * role (`qa_reviewer`, …) is a legal value here. The named members are
 * the built-ins and exist only so an editor autocompletes them.
 *
 * The `(string & {})` tail keeps the union from collapsing to `string`,
 * so `role: UserRole` still autocompletes the known slugs while
 * accepting any other string.
 *
 * NOTE: this is deliberately NOT the same type as
 * `shared/lib/types.ts::Role`. That one is a closed union driving
 * exhaustive nav and route guards; this one is only ever an
 * assignment target or a cast.
 */
export type UserRole =
  | "admin"
  | "lab_manager"
  | "analyst"
  | "reviewer"
  | "client"
  | "accountant"
  | "receptionist"
  | (string & {});

export type UserStatus = "active" | "trial" | "suspended" | "disabled";

export interface User {
  id: string; // UUID
  email: string;
  username: string;
  fullName: string;
  fullNameAr: string | null;
  /** Free-text job designation. Null when the admin has not set one. */
  positionTitle: string | null;
  role: UserRole;
  isActive: boolean;
  status: UserStatus;
  clientId: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Only present on POST 201 (one-time password). */
  tempPassword?: string | null;
}

/** Snake-case shape that FastAPI actually emits for `User`.
 *  `normalizeUser` (below) promotes it to the camelCase `User` above. */
interface RawUser extends Partial<User> {
  full_name?: string;
  full_name_ar?: string | null;
  position_title?: string | null;
  is_active?: boolean;
  client_id?: string | null;
  last_login_at?: string | null;
  created_at?: string;
  updated_at?: string;
  temp_password?: string | null;
}

export interface UserCreate {
  email: string;
  username: string;
  fullName: string;
  fullNameAr?: string | null;
  positionTitle?: string | null;
  role: UserRole;
  isActive?: boolean;
}

export interface UserUpdate {
  email?: string;
  username?: string;
  fullName?: string;
  fullNameAr?: string | null;
  positionTitle?: string | null;
  role?: UserRole;
  isActive?: boolean;
  status?: UserStatus;
}

export interface ListUsersFilters {
  q?: string;
  role?: UserRole;
  status?: UserStatus;
  page?: number;
  pageSize?: number;
}

/**
 * The pagination window, as the backend reports it.
 *
 * This is the shared wire type (`{limit, offset, total}`) re-exported under
 * a local name so the presentation layer can keep using `Page<T>` without
 * importing the whole response module.
 */
export type Pagination = WirePagination;

/**
 * A page of results: the items plus the window they were taken from.
 */
export interface Page<T> {
  items: T[];
  pagination: Pagination;
}

/**
 * A lab technician, as the ASSIGNMENT picker needs to see them.
 *
 * ── WHY THIS IS NOT A `User` ─────────────────────────────────────────────
 *
 * `GET /admin/users` is the full DIRECTORY: it carries `email`,
 * `username`, `lastLoginAt`, `status`, `clientId`, `createdAt` — personal
 * data. The backend guards it with `users.directory.write`, which only
 * `admin` holds.
 *
 * The "Assign technician" picker used to read that directory, so a
 * `lab_manager` got 403 and the picker rendered EMPTY — for exactly the
 * role that assigns the work.
 *
 * `/lab-staff` is the narrow replacement: the same people, a THIN
 * projection, guarded by `tests.write`. There is deliberately NO email
 * here; the picker disambiguates same-named staff by position title and
 * role instead.
 */
export interface LabStaff {
  id: string;
  fullName: string;
  fullNameAr: string | null;
  /** Free-text job designation. Null when the admin has not set one. */
  positionTitle: string | null;
  /** The role slug — a plain string, since a tenant may define its own. */
  role: string;
}

/** Snake-case shape that FastAPI emits for `LabStaff`. */
interface RawLabStaff extends Partial<LabStaff> {
  full_name?: string;
  full_name_ar?: string | null;
  position_title?: string | null;
}

/**
 * Response for `POST /admin/users/:id/reset-password`.
 *
 * The backend returns exactly `{ ok: true, message: "Password updated" }`
 * (`ResetPasswordResult`, `app/domains/users/schemas.py:148-166`). The admin
 * supplies the new password in the request body — the server never mints a
 * reset link, so there is no `mode`, `resetLink`, or `expiresAt` field.
 */
export interface ResetPasswordResponse {
  ok: boolean;
  /** Localizable success message — server may translate via Accept-Language. */
  message: string;
}

type MenuEffect = "grant" | "deny";

interface UserOverrideCell {
  menuKey: string;
  effect: MenuEffect;
}

/**
 * The wire shape of an override cell in a `PUT .../menu-overrides` body.
 *
 * The backend accepts both spellings during the rollout window
 * (`legacy_field("menu_key")` in `app/domains/roles/schemas.py`), but
 * snake_case is the documented Phase-B format — so that is what is sent.
 */
interface UserOverrideCellPut {
  menu_key: string;
  effect: MenuEffect;
}

export interface UserOverridesResponse {
  userId: string;
  overrides: UserOverrideCell[];
}

export interface UserOverridesReplace {
  overrides: UserOverrideCellPut[];
}

/** The shape the backend actually sends (snake_case). */
interface RawUserOverrideCell {
  menu_key: string;
  effect: MenuEffect;
}

/** The shape the backend actually sends (snake_case). */
interface RawUserOverridesResponse {
  user_id: string;
  overrides: RawUserOverrideCell[];
}

/**
 * Bridge the backend's snake_case override payload to this module's
 * camelCase type.
 *
 * Without this the per-user override screen read back
 * `overrides[].menuKey === undefined` and `userId === undefined` — the
 * backend never sends the camelCase spellings, and nothing translated
 * them. Every override therefore looked absent, so the matrix opened
 * blank and a save wrote an empty list back to the server.
 */
function normalizeUserOverrides(
  raw: RawUserOverridesResponse,
): UserOverridesResponse {
  return {
    userId: raw.user_id,
    overrides: (raw.overrides ?? []).map((c) => ({
      menuKey: c.menu_key,
      effect: c.effect,
    })),
  };
}

// ---------------------------------------------------------------------------
// Error body shape — spec §"Error codes"
// ---------------------------------------------------------------------------

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
  /** Only present under the `modern` contract; `enveloped` puts it in `meta`. */
  requestId?: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Fetch and unwrap the canonical envelope.
 *
 * `T` may be `null` (a DELETE returns `{"data": null}`) — that is a typed
 * null, not a missing payload.
 */
async function unwrap<T>(
  path: string,
  init: Parameters<typeof apiFetch>[1] | undefined,
  family: TokenFamily,
): Promise<T> {
  return fetchEnvelope<T>(path, {
    ...init,
    token: authToken(family),
  });
}

/**
 * The token the `/admin/users` routes must present.
 *
 * These routes are guarded by `require_admin_or_superadmin` (writes) and
 * `require_authenticated_or_superadmin` (reads)
 * (`backend/app/domains/users/router_admin.py`), which accept EITHER
 * token family — a tenant `access` token or a superadmin
 * `superadmin_access` token.
 *
 * ── Why the family is an explicit parameter ───────────────────────────────
 *
 * The family must follow the session that AUTHENTICATED the current view,
 * not "whichever token happens to be stored". The backend's
 * `require_admin_or_superadmin` checks `isinstance(current, SuperadminUser)`
 * FIRST and returns immediately for a platform principal, SKIPPING the
 * tenant `admin` role check (`backend/app/core/deps.py:288-291`).
 *
 * So if a laboratory `admin` who also has a superadmin token in storage
 * sent the superadmin token, their write would be executed as a platform
 * operator — the tenant-side authorization would be silently bypassed.
 * That is exactly what the two-family split (ADR 0007) exists to prevent,
 * and it must not be re-introduced by client-side token choice.
 *
 * The caller therefore states which session it is acting as. This mirrors
 * `rolesApi.ts`.
 *
 * The token is passed EXPLICITLY rather than left to `apiFetch`'s implicit
 * `getToken()` lookup, so the token family is unambiguous for `apiFetch`'s
 * 401 handler, which picks its refresher by the family of the token it
 * actually sent (`api.ts` → `tokenFamilyOf`).
 */
function authToken(family: TokenFamily): string | null {
  return family === "superadmin" ? getSuperadminToken() : getToken();
}

function buildListQuery(filters: ListUsersFilters): string {
  const params = new URLSearchParams();
  if (filters.q && filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.role) params.set("role", filters.role);
  if (filters.status) params.set("status", filters.status);
  if (typeof filters.page === "number") params.set("page", String(filters.page));
  if (typeof filters.pageSize === "number") {
    // `/admin/users` declares `page_size` with **no** camelCase alias
    // (`app/domains/users/router_admin.py:87-88`). FastAPI silently discards
    // unknown query params, so a wrong name would quietly fall back to the
    // server's default page size of 25.
    params.set("page_size", String(filters.pageSize));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

// ---------------------------------------------------------------------------
// User CRUD — spec §1
// ---------------------------------------------------------------------------

/** GET /admin/users — list with optional filters + pagination.
 *
 * The response is the canonical paginated envelope: the rows are in `data`
 * and the window in `meta.pagination` (`{limit, offset, total}`).
 *
 * Each user row is also passed through `normalizeUser` so the
 * snake_case fields the backend actually emits (`full_name`, `is_active`,
 * `created_at`, etc.) become the camelCase fields the SPA's `User` type
 * declares. Without this, the table cells render empty because
 * `u.fullName` is `undefined` even when the server sent `full_name`.
 */
export async function listUsers(
  filters: ListUsersFilters = {},
  family: TokenFamily = "tenant",
): Promise<Page<User>> {
  const env = await apiFetch<SuccessEnvelope<RawUser[]>>(
    `/admin/users${buildListQuery(filters)}`,
    { token: authToken(family) },
  );
  const { items, pagination } = unwrapPage(env);
  return { items: items.map(normalizeUser), pagination };
}

/** GET /lab-staff — the technicians a test may be assigned to.
 *
 * ── WHY NOT `/admin/users` ──────────────────────────────────────────────
 *
 * `GET /admin/users` is guarded by `users.directory.write` — admin-only,
 * because it exposes personal data (emails, usernames, last logins). A
 * `lab_manager` got 403 there, so the "Assign technician" picker was
 * EMPTY for exactly the role that assigns the work.
 *
 * `/lab-staff` returns the same people with a THIN projection — id, name,
 * Arabic name, position title, role. No email, no username.
 *
 * The list is NOT paginated (a laboratory's assignable staff is a small,
 * bounded set), so it is unwrapped with `unwrapData`, not `unwrapPage`.
 */
export async function listLabStaff(
  family: TokenFamily = "tenant",
): Promise<LabStaff[]> {
  const env = await apiFetch<SuccessEnvelope<RawLabStaff[]>>("/lab-staff", {
    token: authToken(family),
  });
  return unwrapData(env).map(normalizeLabStaff);
}

/** Snake-case → camelCase adapter for `LabStaff`.
 *
 *  Same job as `normalizeUser`, but for the thin projection. */
export function normalizeLabStaff(raw: RawLabStaff): LabStaff {
  return {
    id: raw.id ?? "",
    fullName: raw.fullName ?? raw.full_name ?? "",
    fullNameAr: raw.fullNameAr ?? raw.full_name_ar ?? null,
    positionTitle: raw.positionTitle ?? raw.position_title ?? null,
    role: raw.role ?? "analyst",
  };
}

/** GET /admin/users/:id — fetch one. */
export function getUser(
  id: string,
  family: TokenFamily = "tenant",
): Promise<User> {
  return unwrap<RawUser | User>(
    `/admin/users/${encodeURIComponent(id)}`,
    undefined,
    family,
  ).then((u) => normalizeUser(u as RawUser));
}

/** Snake_case → camelCase adapter.
 *  The backend returns `{ full_name, full_name_ar, is_active, ... }` per
 *  FastAPI convention; the SPA's `User` type is camelCase. Tolerate both
 *  shapes — if the camelCase field is already present, keep it. */
export function normalizeUser(raw: RawUser): User {
  const now = new Date().toISOString();
  return {
    id: raw.id ?? "",
    email: raw.email ?? "",
    username: raw.username ?? "",
    fullName: raw.fullName ?? raw.full_name ?? "",
    fullNameAr: raw.fullNameAr ?? raw.full_name_ar ?? null,
    positionTitle: raw.positionTitle ?? raw.position_title ?? null,
    role: (raw.role ?? "admin") as UserRole,
    isActive: raw.isActive ?? raw.is_active ?? true,
    status: (raw.status ?? "active") as UserStatus,
    clientId: raw.clientId ?? raw.client_id ?? null,
    lastLoginAt: raw.lastLoginAt ?? raw.last_login_at ?? null,
    createdAt: raw.createdAt ?? raw.created_at ?? now,
    updatedAt: raw.updatedAt ?? raw.updated_at ?? now,
    tempPassword: raw.tempPassword ?? raw.temp_password ?? null,
  };
}

/** POST /admin/users — create. Returns the new user + one-time tempPassword. */
export function createUser(
  body: UserCreate,
  family: TokenFamily = "tenant",
): Promise<User> {
  return unwrap<RawUser | User>(
    "/admin/users",
    { method: "POST", body },
    family,
  ).then(normalizeUser);
}

/** PATCH /admin/users/:id — partial update. Pass `updatedAt` for `If-Match`. */
export function updateUser(
  id: string,
  body: UserUpdate,
  updatedAt?: string,
  family: TokenFamily = "tenant",
): Promise<User> {
  return unwrap<RawUser | User>(
    `/admin/users/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body,
      headers: updatedAt ? { "If-Match": updatedAt } : undefined,
    },
    family,
  ).then(normalizeUser);
}

/** DELETE /admin/users/:id?confirm=<username> — hard delete. */
export function deleteUser(
  id: string,
  confirm: string,
  family: TokenFamily = "tenant",
): Promise<void> {
  const qs = new URLSearchParams({ confirm }).toString();
  return unwrap<void>(
    `/admin/users/${encodeURIComponent(id)}?${qs}`,
    { method: "DELETE" },
    family,
  );
}

/** POST /admin/users/:id/reset-password.
 *
 * The body is `{ new_password: "..." }` — the admin supplies the new password
 * directly and the server sets it, returning `{ ok: true, message }`. The
 * backend requires the field (`ResetPasswordRequest`,
 * `app/domains/users/schemas.py:127-134`), so an empty body will 422.
 */
export function resetUserPassword(
  id: string,
  body: { new_password: string },
  family: TokenFamily = "tenant",
): Promise<ResetPasswordResponse> {
  return unwrap<ResetPasswordResponse>(
    `/admin/users/${encodeURIComponent(id)}/reset-password`,
    { method: "POST", body },
    family,
  );
}

/** POST /admin/users/:id/suspend — set status=suspended. */
export function suspendUser(
  id: string,
  updatedAt?: string,
  family: TokenFamily = "tenant",
): Promise<User> {
  return unwrap<RawUser | User>(
    `/admin/users/${encodeURIComponent(id)}/suspend`,
    {
      method: "POST",
      headers: updatedAt ? { "If-Match": updatedAt } : undefined,
    },
    family,
  ).then(normalizeUser);
}

/** POST /admin/users/:id/activate — set status=active. */
export function activateUser(
  id: string,
  updatedAt?: string,
  family: TokenFamily = "tenant",
): Promise<User> {
  return unwrap<RawUser | User>(
    `/admin/users/${encodeURIComponent(id)}/activate`,
    {
      method: "POST",
      headers: updatedAt ? { "If-Match": updatedAt } : undefined,
    },
    family,
  ).then(normalizeUser);
}

/** GET /admin/users/:id/menu-overrides — read overrides. */
export function getUserMenuOverrides(
  id: string,
  family: TokenFamily = "tenant",
): Promise<UserOverridesResponse> {
  return unwrap<RawUserOverridesResponse>(
    `/admin/users/${encodeURIComponent(id)}/menu-overrides`,
    undefined,
    family,
  ).then(normalizeUserOverrides);
}

/** PUT /admin/users/:id/menu-overrides — atomic replace. */
export function replaceUserMenuOverrides(
  id: string,
  body: UserOverridesReplace,
  family: TokenFamily = "tenant",
): Promise<UserOverridesResponse> {
  return unwrap<RawUserOverridesResponse>(
    `/admin/users/${encodeURIComponent(id)}/menu-overrides`,
    { method: "PUT", body },
    family,
  ).then(normalizeUserOverrides);
}

/** DELETE /admin/users/:id/menu-overrides — clear all. */
export function clearUserMenuOverrides(
  id: string,
  family: TokenFamily = "tenant",
): Promise<void> {
  return unwrap<void>(
    `/admin/users/${encodeURIComponent(id)}/menu-overrides`,
    { method: "DELETE" },
    family,
  );
}