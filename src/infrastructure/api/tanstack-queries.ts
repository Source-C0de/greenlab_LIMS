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
import type { AuthUser, TokenFamily } from "@/infrastructure/api/auth";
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
  listUsers,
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
  createTestListItem as apiCreateTestList,
  updateTestListItem as apiUpdateTestList,
  deleteTestListItem as apiDeleteTestList,
} from "@/infrastructure/api/clients/testListApi";
import {
  type WorkOrderWire,
  type WorkOrderDetailWire,
  type WorkOrderTestRowWire,
  type WorkOrderAttachmentWire,
  type WorkOrderStageHistoryWire,
  type WorkOrderStageCatalogueWire,
  type WorkOrderCreateWire,
  type WorkOrderUpdateWire,
  type WorkOrderTransitionWire,
  type WorkOrderTestRowWriteWire,
  type WorkOrderFilters,
  type WorkOrderPage,
  listClientRequests as apiListClientRequests,
  getClientRequest as apiGetClientRequest,
  createClientRequest as apiCreateClientRequest,
  updateClientRequest as apiUpdateClientRequest,
  transitionClientRequest as apiTransitionClientRequest,
  listClientRequestTestRows as apiListClientRequestTestRows,
  createClientRequestTestRow as apiCreateClientRequestTestRow,
  updateClientRequestTestRow as apiUpdateClientRequestTestRow,
  deleteClientRequestTestRow as apiDeleteClientRequestTestRow,
  listClientRequestAttachments as apiListClientRequestAttachments,
  uploadClientRequestAttachments as apiUploadClientRequestAttachments,
  deleteClientRequestAttachment as apiDeleteClientRequestAttachment,
  listClientRequestStages as apiListClientRequestStages,
} from "@/infrastructure/api/clients/clientRequestsApi";
import {
  type Role,
  type RoleUpdate,
  type RoleCreate,
  type RoleStatusUpdate,
  type RoleMenuPermissions,
  type RoleMenuPermissionsReplace,
  type AdminMenuKeyResponse,
  listRoles as apiListRoles,
  getRole as apiGetRole,
  updateRole as apiUpdateRole,
  setRoleStatus as apiSetRoleStatus,
  createRole as apiCreateRole,
  deleteRole as apiDeleteRole,
  getRoleMenuPermissions as apiGetRoleMenuPermissions,
  putRoleMenuPermissions as apiPutRoleMenuPermissions,
  listMenuKeys as apiListMenuKeys,
} from "@/infrastructure/api/clients/rolesApi";
import {
  type EffectiveMenus,
  getMyMenus as apiGetMyMenus,
} from "@/infrastructure/api/clients/myMenusApi";

export interface HealthResponse {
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

/** Helper: unwrap the canonical `{ data: T }` envelope. */
async function fetchEnvelope<T>(
  path: string,
  init?: Parameters<typeof apiFetch>[1],
): Promise<T> {
  const env = await apiFetch<SuccessEnvelope<T>>(path, init);
  return unwrapData(env);
}

/**
 * GET /auth/me — current user.
 *
 * 401 is expected for anonymous users; it surfaces as a normal `error`
 * (the AuthProvider handles the state transition). All other errors
 * propagate.
 */
export function useMe(): UseQueryResult<AuthUser> {
  return useQuery<AuthUser>({
    queryKey: ["api", "auth", "me"],
    queryFn: () => fetchEnvelope<AuthUser>("/auth/me"),
    enabled: isApiEnabled(),
    retry: (failureCount, error) => {
      // 401 means "no session" — that's not a transient failure.
      if (error instanceof ApiError && error.status === 401) return false;
      return failureCount < 1;
    },
    refetchOnWindowFocus: false,
    staleTime: 60_000,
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
export const myMenusKeys = {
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
 */
export function useMyMenus(): UseQueryResult<EffectiveMenus> {
  return useQuery<EffectiveMenus>({
    queryKey: myMenusKeys.all,
    queryFn: () => apiGetMyMenus(),
    enabled: isApiEnabled(),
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
// Test Parameter Catalogue — docs/test_parameter_api.md
// ---------------------------------------------------------------------------

export const testParameterKeys = {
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

/** GET /test-parameters/{id} — single. */
export function useTestParameter(
  id: string | null,
): UseQueryResult<TestParameter> {
  return useQuery({
    queryKey: testParameterKeys.detail(id ?? ""),
    queryFn: () => apiList({ limit: 200 }).then((p) => {
      // The contract has no GET-by-id consumer in the page, so this is a
      // safety net: when an id is provided but the endpoint is unreachable,
      // we fall back to a list scan. The single endpoint is also exposed
      // via testParametersApi.getTestParameter if needed elsewhere.
      const hit = p.items.find((r) => r.id === id);
      if (!hit) throw new ApiError(404, "Test parameter not found", null);
      return hit;
    }),
    enabled: isApiEnabled() && !!id,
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

export const testListKeys = {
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
 *  `limit` gets a default when the caller omitted it entirely. */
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
export const userKeys = {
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

export const menuKeyKeys = {
  all: ["api", "admin", "menu-keys"] as const,
  list: (family: TokenFamily = "tenant") =>
    [...menuKeyKeys.all, "list", family] as const,
};

/**
 * GET /admin/menu-keys — the admin menu-key catalogue.
 *
 * `family` selects the token family the request presents. It MUST follow
 * the session that authenticated the current view — see `rolesApi.ts`'s
 * `authToken` for why presenting the wrong family silently changes which
 * server-side authorization branch runs.
 */
export function useAdminMenuKeys(
  family: TokenFamily = "tenant",
): UseQueryResult<AdminMenuKeyResponse[]> {
  return useQuery<AdminMenuKeyResponse[]>({
    queryKey: menuKeyKeys.list(family),
    queryFn: () => apiListMenuKeys(family),
    enabled: isApiEnabled(),
    refetchOnWindowFocus: false,
    staleTime: 5 * 60_000, // catalogue is static
  });
}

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
export const roleKeys = {
  all: ["api", "admin", "roles"] as const,
  list: (family: TokenFamily = "tenant") =>
    [...roleKeys.all, "list", family] as const,
  detail: (slug: string, family: TokenFamily = "tenant") =>
    [...roleKeys.all, "detail", family, slug] as const,
  matrix: (slug: string, family: TokenFamily = "tenant") =>
    [...roleKeys.all, "matrix", family, slug] as const,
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
export function useRole(
  slug: string | null,
  family: TokenFamily = "tenant",
): UseQueryResult<Role> {
  return useQuery<Role>({
    queryKey: roleKeys.detail(slug ?? "", family),
    queryFn: () => apiGetRole(slug as string, family),
    enabled: isApiEnabled() && !!slug,
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
}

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
      // Drop every other role's matrix too. The PUT is a full replace for
      // ONE role, but the sidebar reads one role at a time and the
      // TanStack cache keys each role separately — invalidating the
      // whole family makes sure no stale matrix survives elsewhere.
      qc.invalidateQueries({ queryKey: roleKeys.all });
      // The assignment changed on the server, so the RESOLVED menu set of
      // every user holding this role changed with it. Invalidate it so the
      // admin's own sidebar, and any mounted session of an affected user,
      // refetches.
      qc.invalidateQueries({ queryKey: myMenusKeys.all });
    },
  });
}

// ---------------------------------------------------------------------------
// Client requests (work orders) — the pre-sample pipeline.
// ---------------------------------------------------------------------------
// The list route is server-paginated: the backend declares
// `response_model=Paginated[WorkOrderOut]`, so the envelope carries
// `meta.pagination` and the query key MUST include the filters — otherwise
// two different filter combinations would share one cache entry and the
// pager would show the wrong window.

const CLIENT_REQUEST_KEY_ROOT = ["api", "client-requests"] as const;

export const clientRequestKeys = {
  all: CLIENT_REQUEST_KEY_ROOT,
  list: (filters: WorkOrderFilters) =>
    [
      ...CLIENT_REQUEST_KEY_ROOT,
      "list",
      {
        q: filters.q ?? "",
        stage: filters.stage ?? "",
        client_id: filters.client_id ?? "",
        date_from: filters.date_from ?? "",
        date_to: filters.date_to ?? "",
        limit: filters.limit ?? 50,
        offset: filters.offset ?? 0,
      },
    ] as const,
  detail: (id: string) => [...CLIENT_REQUEST_KEY_ROOT, "detail", id] as const,
  stages: [...CLIENT_REQUEST_KEY_ROOT, "stages"] as const,
};

/** GET /client-requests — list with filters + limit/offset pagination. */
export function useClientRequests(
  filters: WorkOrderFilters = {},
): UseQueryResult<WorkOrderPage<WorkOrderWire>> {
  return useQuery<WorkOrderPage<WorkOrderWire>>({
    queryKey: clientRequestKeys.list(filters),
    queryFn: () =>
      apiListClientRequests({
        ...filters,
        limit: filters.limit ?? 50,
        offset: filters.offset ?? 0,
      }),
    enabled: isApiEnabled(),
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
}

/** GET /client-requests/{id} — the full aggregate. */
export function useClientRequest(
  id: string | null,
): UseQueryResult<WorkOrderDetailWire> {
  return useQuery<WorkOrderDetailWire>({
    queryKey: clientRequestKeys.detail(id ?? ""),
    queryFn: () => apiGetClientRequest(id as string),
    enabled: isApiEnabled() && !!id,
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
}

/** GET /client-request-stages — the fixed nine-stage catalogue. */
export function useClientRequestStages(): UseQueryResult<
  WorkOrderStageCatalogueWire[]
> {
  return useQuery<WorkOrderStageCatalogueWire[]>({
    queryKey: clientRequestKeys.stages,
    queryFn: () => apiListClientRequestStages(),
    enabled: isApiEnabled(),
    refetchOnWindowFocus: false,
    // The catalogue is a static backend constant — it never changes.
    staleTime: Infinity,
  });
}

/** POST /client-requests — create. */
export function useCreateClientRequest(): UseMutationResult<
  WorkOrderWire,
  unknown,
  WorkOrderCreateWire
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: WorkOrderCreateWire) => apiCreateClientRequest(body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: clientRequestKeys.all });
    },
  });
}

/** PATCH /client-requests/{id} — partial update of the header. */
export function useUpdateClientRequest(): UseMutationResult<
  WorkOrderWire,
  unknown,
  { id: string; body: WorkOrderUpdateWire }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }) => apiUpdateClientRequest(id, body),
    onSuccess: (row, { id }) => {
      qc.invalidateQueries({ queryKey: clientRequestKeys.all });
      qc.setQueryData(clientRequestKeys.detail(id), (old) =>
        old ? { ...old, ...row } : old,
      );
    },
  });
}

/**
 * POST /client-requests/{id}/transitions — move to the next stage.
 *
 * The server owns the state machine, so the detail query is invalidated
 * rather than patched locally — the server's response is the history row,
 * not the updated aggregate.
 */
export function useTransitionClientRequest(): UseMutationResult<
  WorkOrderStageHistoryWire,
  unknown,
  { id: string; body: WorkOrderTransitionWire }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }) => apiTransitionClientRequest(id, body),
    onSuccess: (_row, { id }) => {
      qc.invalidateQueries({ queryKey: clientRequestKeys.all });
      qc.invalidateQueries({ queryKey: clientRequestKeys.detail(id) });
    },
  });
}

/** POST /client-requests/{id}/test-rows — add a requested test. */
export function useCreateClientRequestTestRow(): UseMutationResult<
  WorkOrderTestRowWire,
  unknown,
  { id: string; body: WorkOrderTestRowWriteWire }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }) => apiCreateClientRequestTestRow(id, body),
    onSuccess: (_row, { id }) => {
      qc.invalidateQueries({ queryKey: clientRequestKeys.detail(id) });
    },
  });
}

/** PATCH /client-requests/{id}/test-rows/{row_id} — update a requested test. */
export function useUpdateClientRequestTestRow(): UseMutationResult<
  WorkOrderTestRowWire,
  unknown,
  { id: string; rowId: string; body: WorkOrderTestRowWriteWire }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, rowId, body }) =>
      apiUpdateClientRequestTestRow(id, rowId, body),
    onSuccess: (_row, { id }) => {
      qc.invalidateQueries({ queryKey: clientRequestKeys.detail(id) });
    },
  });
}

/** DELETE /client-requests/{id}/test-rows/{row_id} — remove a requested test. */
export function useDeleteClientRequestTestRow(): UseMutationResult<
  void,
  unknown,
  { id: string; rowId: string }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, rowId }) => apiDeleteClientRequestTestRow(id, rowId),
    onSuccess: (_void, { id }) => {
      qc.invalidateQueries({ queryKey: clientRequestKeys.detail(id) });
    },
  });
}

/**
 * POST /client-requests/{id}/attachments — upload one or more files.
 *
 * The route is multipart-only; there is no metadata-only variant.
 */
export function useCreateClientRequestAttachment(): UseMutationResult<
  WorkOrderAttachmentWire[],
  unknown,
  { id: string; files: File[] }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, files }) =>
      apiUploadClientRequestAttachments(id, files),
    onSuccess: (_rows, { id }) => {
      qc.invalidateQueries({ queryKey: clientRequestKeys.detail(id) });
    },
  });
}

/** DELETE /client-requests/{id}/attachments/{attachment_id}. */
export function useDeleteClientRequestAttachment(): UseMutationResult<
  void,
  unknown,
  { id: string; attachmentId: string }
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, attachmentId }) =>
      apiDeleteClientRequestAttachment(id, attachmentId),
    onSuccess: (_void, { id }) => {
      qc.invalidateQueries({ queryKey: clientRequestKeys.detail(id) });
    },
  });
}
