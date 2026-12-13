/**
 * TanStack Query hooks for the backend.
 *
 * Each hook is gated by `isApiEnabled()` so the app stays 100% mock-data
 * driven by default. Flip `VITE_USE_API=true` in `.env.local` to enable.
 */

import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import { apiFetch, isApiEnabled, ApiError } from "@/infrastructure/api/api";
import { unwrapData, type SuccessEnvelope } from "@/infrastructure/api/response";
import type { TokenFamily } from "@/infrastructure/api/auth";
import {
  me as apiGetMe,
  updateMe as apiUpdateMe,
} from "@/infrastructure/api/auth";
import {
  normaliseUser,
  type RawAuthUser,
} from "@/infrastructure/api/repositories/authUserNormaliser";
import {
  uploadMySignature as apiUploadMySignature,
  deleteMySignature as apiDeleteMySignature,
  downloadMySignature as apiDownloadMySignature,
} from "@/infrastructure/api/clients/signatureApi";
import type { AuthUser as DomainAuthUser } from "@/domain/identity/model";
import {
  type ListFilters,
  type TestParameter,
  type TestParameterCreate,
  type TestParameterUpdate,
  createTestParameter as apiCreate,
  deleteTestParameter as apiDelete,
  listTestParameters as apiList,
  updateTestParameter as apiUpdate,
} from "@/infrastructure/api/clients/testParametersApi";
import {
  type User,
  type UserCreate,
  type UserUpdate,
  type ListUsersFilters,
  type Page,
  type ResetPasswordResponse,
  type UserOverridesResponse,
  type UserOverridesReplace,
  type LabStaff,
  listUsers,
  listLabStaff,
  createUser as apiCreateUser,
  getUser as apiGetUser,
  updateUser as apiUpdateUser,
  deleteUser as apiDeleteUser,
  resetUserPassword as apiResetPassword,
  suspendUser as apiSuspendUser,
  activateUser as apiActivateUser,
  getUserMenuOverrides as apiGetUserMenuOverrides,
  replaceUserMenuOverrides as apiReplaceUserMenuOverrides,
  clearUserMenuOverrides as apiClearUserMenuOverrides,
} from "@/infrastructure/api/clients/usersApi";
import {
  type TestListItem,
  type TestListCreate,
  type TestListUpdate,
  type TestListFilters,
  type Paginated,
  listTestList as apiListTestList,
  listAllTestListBySpec as apiListAllTestListBySpec,
  createTestListItem as apiCreateTestList,
  updateTestListItem as apiUpdateTestList,
  deleteTestListItem as apiDeleteTestList,
} from "@/infrastructure/api/clients/testListApi";
import {
  type Role,
  type RoleUpdate,
  type RoleCreate,
  type RoleStatusUpdate,
  type RoleMenuPermissions,
  type RoleMenuPermissionsReplace,
  type RolePermissions,
  type RolePermissionsReplace,
  type ResolvedRolePermissions,
  type PermissionCatalogueEntry,
  listRoles as apiListRoles,
  updateRole as apiUpdateRole,
  setRoleStatus as apiSetRoleStatus,
  createRole as apiCreateRole,
  deleteRole as apiDeleteRole,
  getRoleMenuPermissions as apiGetRoleMenuPermissions,
  putRoleMenuPermissions as apiPutRoleMenuPermissions,
  listPermissionCatalogue as apiListPermissionCatalogue,
  getRolePermissions as apiGetRolePermissions,
  getResolvedRolePermissions as apiGetResolvedRolePermissions,
  putRolePermissions as apiPutRolePermissions,
} from "@/infrastructure/api/clients/rolesApi";
import {
  type EffectiveMenus,
  getMyMenus as apiGetMyMenus,
} from "@/infrastructure/api/clients/myMenusApi";
import {
  type MyPermissions,
  getMyPermissions as apiGetMyPermissions,
} from "@/infrastructure/api/clients/permissionsApi";

interface HealthResponse {
  status: string;
  [key: string]: unknown;
}

/** GET /health — smoke-test ping used by the header status badge. */
export function useHealth(): UseQueryResult<HealthResponse> {
  return useQuery<HealthResponse>({
    queryKey: ["api", "health"],
    queryFn: () =>
      apiFetch<SuccessEnvelope<HealthResponse>>("/health").then(unwrapData),
    enabled: isApiEnabled(),
    refetchOnWindowFocus: false,
    retry: 1,
    staleTime: 30_000,
  });
}

// ---------------------------------------------------------------------------
// My menus — the current user's RESOLVED effective menu set
// ---------------------------------------------------------------------------

/**
 * Query keys for the current user's resolved menu set.
 *
 * The family is `["api", "auth", "menus"]` so that the whole thing can be
 * invalidated as a group when the signed-in user changes
 * (`AuthContext.tsx`) — the next user must never see the previous user's
 * menus.
 */
const myMenusKeys = {
  all: ["api", "auth", "menus"] as const,
};

/**
 * GET /auth/me/menus — the current user's resolved menu set.
 *
 * The server resolves the whole precedence chain (role matrix + per-user
 * overrides + the unconfigured-role default) and returns a flat, already
 * decided list, so the client does not re-implement the rules and cannot
 * drift from the server.
 *
 * `refetchOnWindowFocus` is what makes an admin's change reach a user who
 * is already logged in on another device: they refocus the window and the
 * sidebar updates without a manual reload.
 *
 * ── `enabled` override ────────────────────────────────────────────────────
 * The route is guarded by `get_current_user`, which accepts the TENANT
 * `access` token only (`backend/app/core/deps.py:64`). A platform session
 * holds a `superadmin_access` token, so this request can only ever come
 * back 401 ("Wrong token type" with the superadmin token, "Not
 * authenticated" with no token at all).
 *
 * `options.enabled === false` therefore turns the query off entirely. The
 * caller is `useEffectiveMenuVisibility`, which short-circuits a
 * `"superadmin"` role to full visibility WITHOUT consulting the server
 * answer — so the request would be pure noise that can only produce a 401.
 */
export function useMyMenus(options?: {
  enabled?: boolean;
}): UseQueryResult<EffectiveMenus> {
  return useQuery<EffectiveMenus>({
    queryKey: myMenusKeys.all,
    queryFn: () => apiGetMyMenus(),
    enabled: isApiEnabled() && options?.enabled !== false,
    retry: (failureCount, error) => {
      // 401 means "no session" — not a transient failure.
      if (error instanceof ApiError && error.status === 401) return false;
      return failureCount < 1;
    },
    refetchOnWindowFocus: true,
    staleTime: 60_000,
  });
}

// ---------------------------------------------------------------------------
// My permissions — the current user's RESOLVED permission set
// ---------------------------------------------------------------------------

/**
 * Query keys for the current user's resolved permission set.
 *
 * The family is `["api", "auth", "permissions"]` — a sibling of the menus
 * family, and invalidated as a group whenever the signed-in user changes
 * (`AuthContext.tsx`), so the next user never sees the previous user's
 * permissions.
 */
const myPermissionsKeys = {
  all: ["api", "auth", "permissions"] as const,
};

/**
 * GET /auth/me/permissions — the current user's resolved permission set.
 *
 * The server resolves the whole chain (the role × permission matrix, and
 * the canonical defaults for a role that was never configured) and returns a
 * flat, already-decided list, so the client does not re-implement the rules
 * and cannot drift from the server.
 *
 * `refetchOnWindowFocus` is what makes an admin's permission change reach a
 * user who is already logged in on another device — same reason the menus
 * query does it.
 *
 * ── `enabled` override ────────────────────────────────────────────────────
 * The route is guarded by `get_current_user`, which accepts the TENANT
 * `access` token only. A platform session holds a `superadmin_access`
 * token, so this request can only ever come back 401. `options.enabled ===
 * false` turns the query off entirely; the caller (`usePermissions`)
 * short-circuits a platform session to "everything" without consulting the
 * server answer.
 */
export function useMyPermissions(options?: {
  enabled?: boolean;
}): UseQueryResult<MyPermissions> {
  return useQuery<MyPermissions>({
    queryKey: myPermissionsKeys.all,
    queryFn: () => apiGetMyPermissions(),
    enabled: isApiEnabled() && options?.enabled !== false,
    retry: (failureCount, error) => {
      // 401 means "no session" — not a transient failure.
      if (error instanceof ApiError && error.status === 401) return false;
      return failureCount < 1;
    },
    refetchOnWindowFocus: true,
    staleTime: 60_000,
  });
}

// ---------------------------------------------------------------------------
// My profile — the signed-in user's own record
// ---------------------------------------------------------------------------

/**
 * Query keys for the current user's own profile.
 *
 * The family is `["api", "auth", "me"]` so it is invalidated as a group
 * whenever the signed-in user changes (`AuthContext.tsx` removes the whole
 * `["api", "auth", …]` family on every session change) — the next user must
 * never see the previous user's profile.
 */
const myProfileKeys = {
  all: ["api", "auth", "me"] as const,
};

/**
 * GET /auth/me — the signed-in user's own record.
 *
 * This is the SELF-SERVICE view (`ProfileOut` on the backend), not the
 * narrow `UserOut` the login payload carries: it carries the username,
 * the Arabic name, the position title, the status and the last-login
 * time — the fields the Profile screen renders.
 *
 * The wire shape is normalised to the domain `AuthUser` by the SAME
 * mapper the session adapter uses, so the Profile screen and the header
 * agree on what a user is.
 *
 * `retry: false` on a 401: an unauthenticated request is not a transient
 * failure, and retrying it just delays the redirect to the login screen.
 *
 * ── `enabled` override ────────────────────────────────────────────────────
 * The route is guarded by `get_current_user`, which accepts the TENANT
 * `access` token only (`backend/app/core/deps.py:64`). A platform session
 * holds a `superadmin_access` token, so this request can only ever come
 * back 401. `options.enabled === false` turns the query off entirely; the
 * caller (the Settings page) then falls back to the platform identity from
 * `superadminUser`.
 */
export function useProfile(options?: {
  enabled?: boolean;
}): UseQueryResult<DomainAuthUser> {
  return useQuery<DomainAuthUser>({
    queryKey: myProfileKeys.all,
    queryFn: () =>
      apiGetMe().then((raw) => normaliseUser(raw as RawAuthUser)),
    enabled: isApiEnabled() && options?.enabled !== false,
    retry: (failureCount, error) => {
      if (error instanceof ApiError && error.status === 401) return false;
      return failureCount < 1;
    },
    refetchOnWindowFocus: true,
    staleTime: 30_000,
  });
}

/**
 * PATCH /auth/me — update the signed-in user's own record.
 *
 * SELF-SERVICE fields only (`full_name`, `full_name_ar`,
 * `position_title`). `email` and `username` are not editable here — they
 * are the login identity and a unique key respectively, and belong to an
 * administrator.
 *
 * On success the profile query is invalidated so the form reflects the
 * server's version (the server is the authority on what was actually
 * stored — the client only guessed).
 */
export function useUpdateProfile(): UseMutationResult<
  DomainAuthUser,
  unknown,
  {
    full_name?: string;
    full_name_ar?: string | null;
    position_title?: string | null;
  }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) => apiUpdateMe(body).then((raw) => normaliseUser(raw as RawAuthUser)),
    onSuccess: (user) => {
      qc.setQueryData(myProfileKeys.all, user);
      qc.invalidateQueries({ queryKey: myProfileKeys.all });
    },
  });
}

// ---------------------------------------------------------------------------
// My signature — the signed-in user's signature image
// ---------------------------------------------------------------------------

const mySignatureKeys = {
  all: ["api", "auth", "me", "signature"] as const,
};

/**
 * GET /auth/me/signature/content — the signature BYTES.
 *
 * `queryFn` returns a Blob; the caller turns it into an object URL.
 *
 * `enabled` is driven by the caller: the bytes are only fetched when the
 * profile says a signature is on file, so a user without one never issues
 * the request.
 */
export function useMySignature(hasSignature: boolean): UseQueryResult<Blob> {
  return useQuery<Blob>({
    queryKey: mySignatureKeys.all,
    queryFn: () => apiDownloadMySignature(),
    enabled: isApiEnabled() && hasSignature,
    retry: (failureCount, error) => {
      if (error instanceof ApiError && error.status === 401) return false;
      return failureCount < 1;
    },
    staleTime: 60_000,
  });
}

/**
 * PUT /auth/me/signature — upload or replace the signature.
 *
 * On success the PROFILE query is updated, because the profile now
 * carries the (new) signature metadata.
 */
export function useUploadMySignature(): UseMutationResult<
  DomainAuthUser,
  unknown,
  File
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) =>
      apiUploadMySignature(file).then((raw) =>
        normaliseUser(raw as RawAuthUser),
      ),
    onSuccess: (user) => {
      qc.setQueryData(myProfileKeys.all, user);
      qc.invalidateQueries({ queryKey: myProfileKeys.all });
      qc.invalidateQueries({ queryKey: mySignatureKeys.all });
    },
  });
}

/**
 * DELETE /auth/me/signature — remove the signature.
 *
 * The signature query is REMOVED rather than invalidated: there is
 * nothing left to fetch, and invalidating would trigger a request that
 * answers 404.
 */
export function useDeleteMySignature(): UseMutationResult<
  DomainAuthUser,
  unknown,
  void
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiDeleteMySignature().then((raw) =>
        normaliseUser(raw as RawAuthUser),
      ),
    onSuccess: (user) => {
      qc.setQueryData(myProfileKeys.all, user);
      qc.invalidateQueries({ queryKey: myProfileKeys.all });
      qc.removeQueries({ queryKey: mySignatureKeys.all });
    },
  });
}

// ---------------------------------------------------------------------------
// Test Parameter Catalogue — docs/test_parameter_api.md
// ---------------------------------------------------------------------------

const testParameterKeys = {
  all: ["api", "test-parameters"] as const,
  list: (filters: ListFilters) =>
    [
      ...testParameterKeys.all,
      "list",
      {
        search: filters.search ?? "",
        spec: filters.spec ?? "",
        sop_code: filters.sop_code ?? "",
        is_active:
          typeof filters.is_active === "boolean" ? filters.is_active : null,
        limit: filters.limit ?? 50,
        offset: filters.offset ?? 0,
      },
    ] as const,
  detail: (id: string) => [...testParameterKeys.all, "detail", id] as const,
};

/** GET /test-parameters — list with filters.
 *
 *  `limit` / `offset` are passed straight through so the page can paginate.
 *  Only default `limit` when the caller didn't specify one at all. */
export function useTestParameters(
  filters: ListFilters = {},
): UseQueryResult<Awaited<ReturnType<typeof apiList>>> {
  return useQuery({
    queryKey: testParameterKeys.list(filters),
    queryFn: () =>
      apiList({
        ...filters,
        limit: filters.limit ?? 50,
        offset: filters.offset ?? 0,
      }),
    enabled: isApiEnabled(),
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
}

/** POST /test-parameters — create (admin). */
export function useCreateTestParameter(): UseMutationResult<
  TestParameter,
  unknown,
  TestParameterCreate
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TestParameterCreate) => apiCreate(body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: testParameterKeys.all });
    },
  });
}

/** PATCH /test-parameters/{id} — partial update (admin). */
export function useUpdateTestParameter(): UseMutationResult<
  TestParameter,
  unknown,
  { id: string; body: TestParameterUpdate }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }) => apiUpdate(id, body),
    onSuccess: (row) => {
      qc.invalidateQueries({ queryKey: testParameterKeys.all });
      qc.setQueryData(testParameterKeys.detail(row.id), row);
    },
  });
}

/** DELETE /test-parameters/{id} — hard delete (admin). */
export function useDeleteTestParameter(): UseMutationResult<
  void,
  unknown,
  string
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiDelete(id),
    onSuccess: (_void, id) => {
      qc.invalidateQueries({ queryKey: testParameterKeys.all });
      qc.removeQueries({ queryKey: testParameterKeys.detail(id) });
    },
  });
}

// ---------------------------------------------------------------------------
// Test List (Test Methods catalogue) — `/api/v1/test-list`
//
// One row per parameter measurement (flat shape). Differs from the mock
// `TestMaster`, which nests N parameters inside a single row via a JSON
// `parameterDetails` blob.
// ---------------------------------------------------------------------------

const testListKeys = {
  all: ["api", "test-list"] as const,
  list: (filters: TestListFilters) =>
    [
      ...testListKeys.all,
      "list",
      {
        search: filters.search ?? "",
        spec: filters.spec ?? "",
        is_active:
          typeof filters.is_active === "boolean" ? filters.is_active : null,
        limit: filters.limit ?? 50,
        offset: filters.offset ?? 0,
      },
    ] as const,
  detail: (id: string) => [...testListKeys.all, "detail", id] as const,
};

/** GET /test-list — list with filters + limit/offset pagination.
 *
 *  `limit` / `offset` are passed through so the page can paginate; only
 *  `limit` gets a default when the caller omitted it entirely.
 *
 *  This hook makes ONE request. It is the right choice for a page that
 *  filters server-side (the technical-evaluation catalogue searches as you
 *  type) — the server's `search` narrows the result before the backend's
 *  numeric sort runs, so the request cannot be broken by a malformed code.
 *
 *  For a page that wants the WHOLE catalogue, use `useTestListCatalogue`
 *  instead: an unfiltered request is exactly the one that 500s. */
export function useTestList(
  filters: TestListFilters = {},
): UseQueryResult<Paginated<TestListItem>> {
  return useQuery<Paginated<TestListItem>>({
    queryKey: testListKeys.list(filters),
    queryFn: () =>
      apiListTestList({
        ...filters,
        limit: filters.limit ?? 50,
        offset: filters.offset ?? 0,
      }),
    enabled: isApiEnabled(),
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
}

/**
 * GET /test-list — the WHOLE catalogue, in one flat array.
 *
 * Used by the catalogue PICKERS, which must be able to search every column —
 * including `reference`, which the backend's own `search` does NOT cover.
 * Because the endpoint caps `limit` at 200 and the catalogue is ~660 rows,
 * the rows are paged through server-side (see `listAllTestListBySpec`).
 *
 * The whole catalogue is cached under ONE key, so the pages are fetched once
 * and then every keystroke filters locally with no network at all.
 *
 * The rows are fetched ONE SPEC AT A TIME (`listAllTestListBySpec`) because
 * an UNFILTERED `GET /test-list` currently 500s — one catalogue row has a
 * `code` too short for the backend's numeric sort. Every per-spec request is
 * filtered, so the malformed row is never sorted.
 *
 * THE RETRY: a 401 means "no session", not a transient failure — retrying it
 * three times with backoff only delays the error the caller has to show by
 * ~7 seconds. The same rule `useMyPermissions` uses. Without it, a consumer
 * that disables a control while the catalogue loads stays disabled for the
 * whole retry window, with nothing on screen to explain why.
 */
export function useTestListCatalogue(): UseQueryResult<TestListItem[]> {
  return useQuery<TestListItem[]>({
    queryKey: [...testListKeys.all, "catalogue"],
    queryFn: () => apiListAllTestListBySpec(),
    enabled: isApiEnabled(),
    retry: (failureCount, error) => {
      if (error instanceof ApiError && error.status === 401) return false;
      return failureCount < 1;
    },
    refetchOnWindowFocus: false,
    staleTime: 5 * 60_000,
  });
}

/** POST /test-list — create (admin). */
export function useCreateTestListItem(): UseMutationResult<
  TestListItem,
  unknown,
  TestListCreate
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TestListCreate) => apiCreateTestList(body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: testListKeys.all });
    },
  });
}

/** PATCH /test-list/{id} — partial update (admin). */
export function useUpdateTestListItem(): UseMutationResult<
  TestListItem,
  unknown,
  { id: string; body: TestListUpdate }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }) => apiUpdateTestList(id, body),
    onSuccess: (row) => {
      qc.invalidateQueries({ queryKey: testListKeys.all });
      qc.setQueryData(testListKeys.detail(row.id), row);
    },
  });
}

/** DELETE /test-list/{id} — hard delete (admin). */
export function useDeleteTestListItem(): UseMutationResult<
  void,
  unknown,
  string
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiDeleteTestList(id),
    onSuccess: (_void, id) => {
      qc.invalidateQueries({ queryKey: testListKeys.all });
      qc.removeQueries({ queryKey: testListKeys.detail(id) });
    },
  });
}

// ---------------------------------------------------------------------------
// Users — docs/api/users.md §1
// ---------------------------------------------------------------------------

/**
 * The query keys for the user directory.
 *
 * ── WHY THE FAMILY IS PART OF THE KEY ──────────────────────────────────────
 *
 * The token family is not a display concern — it decides WHICH CREDENTIAL the
 * request presents, and the backend picks its authorization branch by the
 * IDENTITY that credential resolves to
 * (`backend/app/core/deps.py:288-291`): a superadmin token makes the request
 * skip the tenant `admin` role check entirely.
 *
 * A React Query key is what decides whether a `queryFn` RE-RUNS. If the
 * family is not in the key, then when the family changes — which it does on
 * the very first render of a platform-only session, because the superadmin
 * restore has not resolved yet and `useTokenFamily()` can only answer
 * "tenant" until it does — the key is UNCHANGED and the query does NOT
 * re-run. The request stays bound to the stale "tenant" closure, and the
 * platform-only superadmin's directory request goes out with the tenant
 * credential (or with none at all) and comes back 401.
 *
 * That is not a test artifact: it is the exact symptom the platform console
 * reported — an empty user directory behind a superadmin session.
 *
 * So the family is part of every key that can issue a request. The
 * alternative — a `useEffect` that refetches on a family change — would need
 * the same information in the key anyway, and would double-request.
 */
const userKeys = {
  all: ["api", "users"] as const,
  list: (filters: ListUsersFilters, family: TokenFamily = "tenant") =>
    [
      ...userKeys.all,
      "list",
      family,
      {
        q: filters.q ?? "",
        role: filters.role ?? "",
        status: filters.status ?? "",
        page: filters.page ?? 1,
        pageSize: filters.pageSize ?? 25,
      },
    ] as const,
  detail: (id: string, family: TokenFamily = "tenant") =>
    [...userKeys.all, "detail", family, id] as const,
  overrides: (id: string, family: TokenFamily = "tenant") =>
    [...userKeys.all, "overrides", family, id] as const,
  labStaff: (family: TokenFamily = "tenant") =>
    [...userKeys.all, "lab-staff", family] as const,
};

/**
 * GET /admin/users — list with filters.
 *
 * `family` selects the token family the request presents. It MUST follow
 * the session that authenticated the current view — see `usersApi.ts`'s
 * `authToken` for why presenting the wrong family silently changes which
 * server-side authorization branch runs.
 */
export function useUsers(
  filters: ListUsersFilters = {},
  family: TokenFamily = "tenant",
): UseQueryResult<Page<User>> {
  return useQuery<Page<User>>({
    queryKey: userKeys.list(filters, family),
    queryFn: () => listUsers(filters, family),
    enabled: isApiEnabled(),
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
}

/** GET /lab-staff — the technicians a test may be assigned to.
 *
 * The assignment picker's read path. It is deliberately NOT
 * `useUsers`: the directory route is admin-only (it exposes personal
 * data), so a `lab_manager` reading it got 403 and the picker rendered
 * empty. This route is guarded by `tests.write` — the capability the
 * picker actually needs.
 *
 * The list is not paginated, so the result is a plain array.
 */
export function useLabStaff(
  family: TokenFamily = "tenant",
): UseQueryResult<LabStaff[]> {
  return useQuery<LabStaff[]>({
    queryKey: userKeys.labStaff(family),
    queryFn: () => listLabStaff(family),
    enabled: isApiEnabled(),
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
}

/** GET /admin/users/:id — single. */
export function useUser(
  id: string | null,
  family: TokenFamily = "tenant",
): UseQueryResult<User> {
  return useQuery<User>({
    queryKey: userKeys.detail(id ?? "", family),
    queryFn: () => apiGetUser(id as string, family),
    enabled: isApiEnabled() && !!id,
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
}

/** POST /admin/users — create. */
export function useCreateUser(
  family: TokenFamily = "tenant",
): UseMutationResult<User, unknown, UserCreate> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UserCreate) => apiCreateUser(body, family),
    onSuccess: () => qc.invalidateQueries({ queryKey: userKeys.all }),
  });
}

/** PATCH /admin/users/:id — partial update. */
export function useUpdateUser(
  family: TokenFamily = "tenant",
): UseMutationResult<
  User,
  unknown,
  { id: string; body: UserUpdate; updatedAt?: string }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body, updatedAt }) =>
      apiUpdateUser(id, body, updatedAt, family),
    onSuccess: (row) => {
      qc.invalidateQueries({ queryKey: userKeys.all });
      qc.setQueryData(userKeys.detail(row.id, family), row);
    },
  });
}

/** DELETE /admin/users/:id — hard delete. */
export function useDeleteUser(
  family: TokenFamily = "tenant",
): UseMutationResult<void, unknown, { id: string; confirm: string }> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, confirm }) => apiDeleteUser(id, confirm, family),
    onSuccess: (_void, { id }) => {
      qc.invalidateQueries({ queryKey: userKeys.all });
      qc.removeQueries({ queryKey: userKeys.detail(id, family) });
    },
  });
}

/** POST /admin/users/:id/reset-password.
 *
 *  When `newPassword` is provided, the SPA sends it in the body and the
 *  backend is expected to set the user's password directly. When omitted,
 *  the legacy "mint reset link" semantics apply (server emails a link).
 */
export function useResetUserPassword(
  family: TokenFamily = "tenant",
): UseMutationResult<
  ResetPasswordResponse,
  unknown,
  { id: string; newPassword: string }
> {
  return useMutation({
    mutationFn: ({ id, newPassword }) =>
      apiResetPassword(id, { new_password: newPassword }, family),
  });
}

/** POST /admin/users/:id/suspend — set status=suspended. */
export function useSuspendUser(
  family: TokenFamily = "tenant",
): UseMutationResult<User, unknown, { id: string; updatedAt?: string }> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, updatedAt }) => apiSuspendUser(id, updatedAt, family),
    onSuccess: (row) => {
      qc.invalidateQueries({ queryKey: userKeys.all });
      qc.setQueryData(userKeys.detail(row.id, family), row);
    },
  });
}

/** POST /admin/users/:id/activate — set status=active. */
export function useActivateUser(
  family: TokenFamily = "tenant",
): UseMutationResult<User, unknown, { id: string; updatedAt?: string }> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, updatedAt }) => apiActivateUser(id, updatedAt, family),
    onSuccess: (row) => {
      qc.invalidateQueries({ queryKey: userKeys.all });
      qc.setQueryData(userKeys.detail(row.id, family), row);
    },
  });
}

// --- User menu overrides (per-user delta) -----------------------------

/** GET /admin/users/:id/menu-overrides */
export function useUserMenuOverridesApi(
  userId: string | null,
  family: TokenFamily = "tenant",
): UseQueryResult<UserOverridesResponse> {
  return useQuery<UserOverridesResponse>({
    queryKey: userKeys.overrides(userId ?? "", family),
    queryFn: () => apiGetUserMenuOverrides(userId as string, family),
    enabled: isApiEnabled() && !!userId,
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
}

/** PUT /admin/users/:id/menu-overrides */
export function useReplaceUserMenuOverrides(
  family: TokenFamily = "tenant",
): UseMutationResult<
  UserOverridesResponse,
  unknown,
  { id: string; body: UserOverridesReplace }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }) =>
      apiReplaceUserMenuOverrides(id, body, family),
    onSuccess: (data, { id }) => {
      qc.setQueryData(userKeys.overrides(id, family), data);
      // The affected user's RESOLVED menu set changed on the server.
      // Invalidate it so any mounted consumer (the admin's own sidebar,
      // and the target user's session on another device) refetches.
      qc.invalidateQueries({ queryKey: myMenusKeys.all });
    },
  });
}

/** DELETE /admin/users/:id/menu-overrides */
export function useClearUserMenuOverrides(
  family: TokenFamily = "tenant",
): UseMutationResult<
  void,
  unknown,
  string
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiClearUserMenuOverrides(id, family),
    onSuccess: (_void, id) => {
      qc.invalidateQueries({ queryKey: userKeys.overrides(id) });
      // The affected user's RESOLVED menu set changed on the server.
      qc.invalidateQueries({ queryKey: myMenusKeys.all });
    },
  });
}

// ---------------------------------------------------------------------------
// Menu-keys catalogue — spec §2.1
// ---------------------------------------------------------------------------

const menuKeyKeys = {
  all: ["api", "admin", "menu-keys"] as const,
  list: (family: TokenFamily = "tenant") =>
    [...menuKeyKeys.all, "list", family] as const,
};

// ---------------------------------------------------------------------------
// Roles — spec §2
// ---------------------------------------------------------------------------

/**
 * The query keys for the role registry.
 *
 * The family is part of every key for the same reason it is part of
 * `userKeys` — the key is what decides whether the `queryFn` RE-RUNS, and a
 * family change (the platform-only session resolving after the first
 * render) must re-issue the request with the correct credential.
 */
const roleKeys = {
  all: ["api", "admin", "roles"] as const,
  list: (family: TokenFamily = "tenant") =>
    [...roleKeys.all, "list", family] as const,
  detail: (slug: string, family: TokenFamily = "tenant") =>
    [...roleKeys.all, "detail", family, slug] as const,
  matrix: (slug: string, family: TokenFamily = "tenant") =>
    [...roleKeys.all, "matrix", family, slug] as const,
  /**
   * The role × PERMISSION matrix — the capability counterpart of
   * `matrix` above.
   *
   * It is a separate key from the menu matrix on purpose: the two
   * matrices are INDEPENDENT resources with independent endpoints, and
   * invalidating one must not silently discard the other's cached
   * draft state.
   */
  permissions: (slug: string, family: TokenFamily = "tenant") =>
    [...roleKeys.all, "permissions", family, slug] as const,
  /**
   * The role's RESOLVED permission set.
   *
   * A separate key from `permissions` because it is a DIFFERENT resource:
   * `permissions` is the raw configuration, this is the resolved effect
   * after the "unconfigured ⇒ canonical defaults" rule.
   */
  resolvedPermissions: (slug: string, family: TokenFamily = "tenant") =>
    [...roleKeys.all, "resolved-permissions", family, slug] as const,
  /** The permission catalogue — reference data, one entry for the whole app. */
  catalogue: (family: TokenFamily = "tenant") =>
    [...roleKeys.all, "permission-catalogue", family] as const,
};

/**
 * GET /admin/roles
 *
 * `family` selects the token family the request presents. It MUST follow
 * the session that authenticated the current view — see `rolesApi.ts`'s
 * `authToken` for why presenting the wrong family silently changes which
 * server-side authorization branch runs.
 */
export function useRoles(
  family: TokenFamily = "tenant",
): UseQueryResult<Role[]> {
  return useQuery<Role[]>({
    queryKey: roleKeys.list(family),
    queryFn: () => apiListRoles(family),
    enabled: isApiEnabled(),
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
}

/** GET /admin/roles/:role */

/** PATCH /admin/roles/:role */
export function useUpdateRole(
  family: TokenFamily = "tenant",
): UseMutationResult<
  Role,
  unknown,
  { slug: string; body: RoleUpdate; updatedAt?: string }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ slug, body, updatedAt }) =>
      apiUpdateRole(slug, body, updatedAt, family),
    onSuccess: (row, { slug }) => {
      qc.invalidateQueries({ queryKey: roleKeys.all });
      qc.setQueryData(roleKeys.detail(slug, family), row);
    },
  });
}

/** PATCH /admin/roles/:role/status */
export function useSetRoleStatus(
  family: TokenFamily = "tenant",
): UseMutationResult<
  Role,
  unknown,
  { slug: string; body: RoleStatusUpdate }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ slug, body }) => apiSetRoleStatus(slug, body, family),
    onSuccess: (row, { slug }) => {
      qc.invalidateQueries({ queryKey: roleKeys.all });
      qc.setQueryData(roleKeys.detail(slug, family), row);
    },
  });
}

/** POST /admin/roles */
export function useCreateRole(
  family: TokenFamily = "tenant",
): UseMutationResult<
  Role,
  unknown,
  RoleCreate
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RoleCreate) => apiCreateRole(body, family),
    onSuccess: () => qc.invalidateQueries({ queryKey: roleKeys.all }),
  });
}

/** DELETE /admin/roles/:role */
export function useDeleteRole(
  family: TokenFamily = "tenant",
): UseMutationResult<
  void,
  unknown,
  string
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) => apiDeleteRole(slug, family),
    onSuccess: (_void, slug) => {
      qc.invalidateQueries({ queryKey: roleKeys.all });
      qc.removeQueries({ queryKey: roleKeys.detail(slug, family) });
      qc.removeQueries({ queryKey: roleKeys.matrix(slug, family) });
    },
  });
}

/** GET /admin/roles/:role/menu-permissions */
export function useRoleMenuPermissionsApi(
  slug: string | null,
  family: TokenFamily = "tenant",
): UseQueryResult<RoleMenuPermissions> {
  return useQuery<RoleMenuPermissions>({
    queryKey: roleKeys.matrix(slug ?? "", family),
    queryFn: () => apiGetRoleMenuPermissions(slug as string, family),
    enabled: isApiEnabled() && !!slug,
    // A role's menu assignment can be changed by a superadmin on another
    // device. Refetching on focus is how that reaches the user whose
    // sidebar depends on it — without it, the sidebar keeps showing the
    // menu set it read at mount time.
    refetchOnWindowFocus: true,
    staleTime: 30_000,
  });
}

/** PUT /admin/roles/:role/menu-permissions */
export function usePutRoleMenuPermissions(
  family: TokenFamily = "tenant",
): UseMutationResult<
  RoleMenuPermissions,
  unknown,
  { slug: string; body: RoleMenuPermissionsReplace }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ slug, body }) => apiPutRoleMenuPermissions(slug, body, family),
    onSuccess: (data, { slug }) => {
      qc.setQueryData(roleKeys.matrix(slug, family), data);
      /*
        Drop every OTHER role's matrix too. The PUT is a full replace for
        ONE role, but the sidebar reads one role at a time and the
        TanStack cache keys each role separately — invalidating the
        matrix family makes sure no stale matrix survives elsewhere.

        Scoped to the MATRIX sub-family, not the whole `roleKeys.all`:
        that family also holds the permission catalogue, the role list and
        the permission matrices — resources this PUT cannot change.
        Dropping them forced a refetch while the modal was still open.
      */
      qc.invalidateQueries({ queryKey: [...roleKeys.all, "matrix"] });
      // The assignment changed on the server, so the RESOLVED menu set of
      // every user holding this role changed with it. Invalidate it so the
      // admin's own sidebar, and any mounted session of an affected user,
      // refetches.
      qc.invalidateQueries({ queryKey: myMenusKeys.all });
    },
  });
}

// ---------------------------------------------------------------------------
// The permission catalogue + the role × permission matrix (ADR 0011).
// ---------------------------------------------------------------------------

/**
 * GET /admin/permissions — the capability catalogue.
 *
 * Reference data: the vocabulary the backend's `require_permission` guards
 * are written against. It changes only when the backend ships a new
 * permission, so the stale time is generous — but it is refetched on focus
 * so a newly-shipped key appears in the admin UI without a manual reload.
 */
export function usePermissionCatalogue(
  family: TokenFamily = "tenant",
): UseQueryResult<PermissionCatalogueEntry[]> {
  return useQuery<PermissionCatalogueEntry[]>({
    queryKey: roleKeys.catalogue(family),
    queryFn: () => apiListPermissionCatalogue(family),
    enabled: isApiEnabled(),
    refetchOnWindowFocus: true,
    staleTime: 5 * 60_000,
  });
}

/**
 * GET /admin/roles/:role/permissions — the role's raw capability cells.
 *
 * Passing `null` for the slug keeps the query disabled, so the closed
 * modal costs no request.
 */
export function useRolePermissionsApi(
  slug: string | null,
  family: TokenFamily = "tenant",
): UseQueryResult<RolePermissions> {
  return useQuery<RolePermissions>({
    queryKey: roleKeys.permissions(slug ?? "", family),
    queryFn: () => apiGetRolePermissions(slug as string, family),
    enabled: isApiEnabled() && !!slug,
    // A role's capabilities can be changed by a superadmin on another
    // device; the affected user's sidebar and route access depend on it.
    refetchOnWindowFocus: true,
    staleTime: 30_000,
  });
}

/**
 * GET /admin/roles/:role/resolved-permissions — what the role HOLDS.
 *
 * The "Assign Permissions" modal seeds its draft from THIS, not from the
 * raw cells. The two differ for an UNCONFIGURED role: its raw cells are
 * empty while it still resolves to the canonical defaults, so a modal
 * seeded from the raw cells would open with every checkbox unticked on a
 * role that really holds twenty capabilities — and the modal's Save is a
 * full replace, so the first innocent Save would strip them all.
 *
 * Passing `null` for the slug keeps the query disabled, so the closed
 * modal costs no request.
 */
export function useResolvedRolePermissionsApi(
  slug: string | null,
  family: TokenFamily = "tenant",
): UseQueryResult<ResolvedRolePermissions> {
  return useQuery<ResolvedRolePermissions>({
    queryKey: roleKeys.resolvedPermissions(slug ?? "", family),
    queryFn: () => apiGetResolvedRolePermissions(slug as string, family),
    enabled: isApiEnabled() && !!slug,
    refetchOnWindowFocus: true,
    staleTime: 30_000,
  });
}

/**
 * PUT /admin/roles/:role/permissions — atomic replace.
 *
 * On success the RESOLVED permission set of every user holding this role
 * changed with it, so the per-user permission cache is invalidated — the
 * same reasoning as the menu matrix PUT above.
 */
export function usePutRolePermissions(
  family: TokenFamily = "tenant",
): UseMutationResult<
  RolePermissions,
  unknown,
  { slug: string; body: RolePermissionsReplace }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ slug, body }) => apiPutRolePermissions(slug, body, family),
    onSuccess: (data, { slug }) => {
      qc.setQueryData(roleKeys.permissions(slug, family), data);
      /*
        Invalidate ONLY the permission resources this PUT changed.

        The whole `roleKeys.all` family would also drop the permission
        CATALOGUE — reference data that a PUT cannot change — forcing a
        refetch of it on every save while the modal is still open.
      */
      qc.invalidateQueries({ queryKey: roleKeys.resolvedPermissions(slug, family) });
      // The assignment changed on the server, so the RESOLVED permission
      // set of every user holding this role changed with it. Invalidate it
      // so the admin's own sidebar, and any mounted session of an affected
      // user, refetches.
      qc.invalidateQueries({ queryKey: myPermissionsKeys.all });
    },
  });
}

