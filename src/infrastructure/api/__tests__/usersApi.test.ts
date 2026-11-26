/**
 * Regression tests for the **Users API client** — specifically its TOKEN
 * FAMILY handling.
 *
 * ── The bug this pins ────────────────────────────────────────────────────
 *
 * The laboratory user directory is served from `/api/v1/admin/users` by
 * guards that accept EITHER token family (`require_admin_or_superadmin`
 * for writes, `require_authenticated_or_superadmin` for reads). The client
 * used to pick the token by "whichever one happens to be in `localStorage`":
 *
 *     function authToken(): string | null {
 *       return getSuperadminToken() ?? getToken();
 *     }
 *
 * That is an AUTHORIZATION decision disguised as a convenience. The
 * backend's `require_admin_or_superadmin` checks
 * `isinstance(current, SuperadminUser)` FIRST and returns immediately for a
 * platform principal, SKIPPING the tenant `admin` role check
 * (`backend/app/core/deps.py:288-291`):
 *
 *     async def _check(current = Depends(get_current_user_or_superadmin)):
 *         if isinstance(current, SuperadminUser):
 *             return current          # ← tenant role check SKIPPED
 *         if current.role != UserRole.admin:
 *             raise HTTPException(403, ...)
 *
 * So a laboratory `admin` who ALSO had a superadmin token in storage had
 * their writes executed as a PLATFORM principal — the tenant-side
 * authorization silently bypassed. That is exactly what the two-family
 * split (ADR 0007) exists to prevent.
 *
 * The fix makes the family an EXPLICIT parameter that follows the session
 * that authenticated the current view — see `useTokenFamily.ts`.
 *
 * The default is `"tenant"`: a caller that does not state a family gets the
 * tenant token — the family that CANNOT grant platform authority.
 *
 * NOTE ON STORAGE: the Vitest environment is `node`, so `window` does not
 * exist. `installLocalStorage()` from `helpers.ts` provides an honest shim;
 * without it the auth module would store NOTHING and every token assertion
 * below would pass vacuously.
 */

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

import {
  clearSuperadminToken,
  clearToken,
  setSuperadminToken,
  setToken,
} from "@/infrastructure/api/auth";
import {
  authHeader,
  envelope,
  installLocalStorage,
  jsonResponse,
} from "@/infrastructure/api/__tests__/helpers";
import {
  createUser,
  deleteUser,
  listUsers,
  resetUserPassword,
  updateUser,
  type UserCreate,
} from "@/infrastructure/api/clients/usersApi";

const RAW_USER = {
  id: "U-1",
  email: "lab.admin@greenlab.com",
  username: "labadmin",
  full_name: "Lab Admin",
  full_name_ar: null,
  position_title: null,
  role: "admin",
  is_active: true,
  status: "active",
  client_id: null,
  last_login_at: null,
  created_at: "2026-11-01T10:00:00Z",
  updated_at: "2026-11-01T10:00:00Z",
};

const CREATE_BODY: UserCreate = {
  email: "new.analyst@greenlab.com",
  username: "newanalyst",
  fullName: "New Analyst",
  role: "analyst",
};

beforeEach(() => {
  // The paginated envelope puts the ROWS in `data` and the WINDOW in
  // `meta.pagination` (`unwrapPage` → `src/infrastructure/api/response.ts`).
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      jsonResponse({
        data: [RAW_USER],
        meta: { pagination: { limit: 25, offset: 0, total: 1 } },
      }),
    ),
  );
  installLocalStorage();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("usersApi token family", () => {
  it("sends the TENANT token when the family is 'tenant' and BOTH sessions exist", async () => {
    // THE HEADLINE REGRESSION. Under the old
    // `getSuperadminToken() ?? getToken()` precedence this sent
    // "sa-access" — the laboratory admin's write was attributed to the
    // platform operator, and the tenant-side `admin` role check never ran.
    setToken("tenant-access");
    setSuperadminToken("sa-access");

    await listUsers({}, "tenant");

    expect(authHeader()).toBe("Bearer tenant-access");
  });

  it("sends the SUPERADMIN token when the family is 'superadmin' and BOTH sessions exist", async () => {
    // The platform console serves the same page with its own token.
    setToken("tenant-access");
    setSuperadminToken("sa-access");

    await listUsers({}, "superadmin");

    expect(authHeader()).toBe("Bearer sa-access");
  });

  it("defaults to the TENANT token when no family is stated", async () => {
    // The safe default: the tenant family cannot grant platform authority.
    setToken("tenant-access");
    setSuperadminToken("sa-access");

    await listUsers();

    expect(authHeader()).toBe("Bearer tenant-access");
  });

  it("sends the TENANT token on a WRITE when the family is 'tenant'", async () => {
    // The write is the operation that matters: `require_admin_or_superadmin`
    // is the guard that skips the tenant role check for a platform
    // principal. A laboratory admin's create must NOT present the
    // superadmin token.
    setToken("tenant-access");
    setSuperadminToken("sa-access");

    await createUser(CREATE_BODY, "tenant");

    expect(authHeader()).toBe("Bearer tenant-access");
  });

  it("sends the SUPERADMIN token on a WRITE when the family is 'superadmin'", async () => {
    setToken("tenant-access");
    setSuperadminToken("sa-access");

    await createUser(CREATE_BODY, "superadmin");

    expect(authHeader()).toBe("Bearer sa-access");
  });

  it("sends the TENANT token on an UPDATE when the family is 'tenant'", async () => {
    setToken("tenant-access");
    setSuperadminToken("sa-access");

    await updateUser("U-1", { fullName: "Renamed" }, undefined, "tenant");

    expect(authHeader()).toBe("Bearer tenant-access");
  });

  it("sends the TENANT token on a DELETE when the family is 'tenant'", async () => {
    setToken("tenant-access");
    setSuperadminToken("sa-access");

    await deleteUser("U-1", "labadmin", "tenant");

    expect(authHeader()).toBe("Bearer tenant-access");
  });

  it("sends the TENANT token on a password reset when the family is 'tenant'", async () => {
    setToken("tenant-access");
    setSuperadminToken("sa-access");

    await resetUserPassword("U-1", { new_password: "S3cret!" }, "tenant");

    expect(authHeader()).toBe("Bearer tenant-access");
  });

  it("uses the TENANT token when only a tenant session exists", async () => {
    clearSuperadminToken();
    setToken("tenant-access");

    await createUser(CREATE_BODY);

    expect(authHeader()).toBe("Bearer tenant-access");
  });

  it("uses the SUPERADMIN token when only a superadmin session exists", async () => {
    // A platform-only session has NO tenant token. Under the old
    // `?? getToken()` precedence this sent the tenant token — which does not
    // exist — so the request went out with the wrong family and the backend
    // answered 401.
    clearToken();
    setSuperadminToken("sa-access");

    await createUser(CREATE_BODY, "superadmin");

    expect(authHeader()).toBe("Bearer sa-access");
  });

  it("sends NO Authorization header when the requested family has no token", async () => {
    // THE CROSS-FAMILY FALLBACK GUARD.
    //
    // The caller declared "superadmin" but there is no superadmin token —
    // only a tenant one is stored. The request must go out with NO
    // credential at all, and the backend must answer a clean 401.
    //
    // It must NOT fall back to the tenant token. The families are mutually
    // exclusive and the backend picks its authorization branch by the
    // identity the token resolves to
    // (`backend/app/core/deps.py:288-291`): a tenant token here would
    // execute the write under the TENANT `admin` role check — the opposite
    // of what the caller declared — and a superadmin token would skip that
    // check entirely.
    setToken("tenant-access");
    clearSuperadminToken();

    await createUser(CREATE_BODY, "superadmin");

    expect(authHeader()).toBeNull();
  });

  it("sends NO Authorization header when the TENANT family has no token", async () => {
    // The mirror case: a tenant-declared call with no tenant token must not
    // borrow the superadmin one. That would hand a laboratory admin
    // platform authority over their own write.
    clearToken();
    setSuperadminToken("sa-access");

    await createUser(CREATE_BODY, "tenant");

    expect(authHeader()).toBeNull();
  });
});
