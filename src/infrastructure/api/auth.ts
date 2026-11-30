/**
 * Auth surface — token storage + endpoint helpers.
 *
 * Token is held in localStorage so a refresh keeps the user logged in.
 * `apiFetch` reads it via `getToken()` on every request (see
 * `src/infrastructure/api/api.ts`).
 *
 * The backend is **Bearer-only** — it sets no cookies and has no CSRF
 * mechanism (`app/core/deps.py:33`; zero `set_cookie`/`csrf` hits in `app/`).
 *
 * All endpoints unwrap the standard `{ data: T, meta: T }` envelope. The
 * client requests the `enveloped` contract via `X-LIMS-API-Version`.
 *
 * Two API surfaces exist and they are **siblings**, not parent/child:
 *   - tenant API     → `/api/v1`
 *   - superadmin API → `/api/superadmin`
 * Superadmin calls therefore pass `getSuperadminBaseUrl()` explicitly.
 */

import type { Role } from "@/shared/lib/types";
import {
  apiFetch,
  fetchEnvelope,
  getSuperadminBaseUrl,
} from "@/infrastructure/api/api";
import {
  getRefreshToken,
  getSuperadminRefreshToken,
  getSuperadminToken,
} from "@/infrastructure/api/tokenStorage";

/**
 * Token storage — the two token families and their `localStorage` slots.
 *
 * The implementation lives in `@/infrastructure/api/tokenStorage` because
 * `api.ts` needs it too, and having `api.ts` import it from HERE would
 * recreate the `api.ts ↔ api/auth.ts` cycle documented in that module —
 * a cycle that breaks every request with "unwrap is not a function" the
 * moment a third module joins the import path.
 *
 * Re-exported from this module so the existing call sites (and their tests)
 * keep working unchanged.
 */
export {
  clearSuperadminToken,
  clearToken,
  getRefreshToken,
  getSuperadminRefreshToken,
  getSuperadminToken,
  getToken,
  setRefreshToken,
  setSuperadminRefreshToken,
  setSuperadminToken,
  setToken,
  tokenFamilyOf,
  type TokenFamily,
} from "@/infrastructure/api/tokenStorage";

// ---------------------------------------------------------------------------
// Types — mirror docs/api/openapi.yaml User schema
// ---------------------------------------------------------------------------

/**
 * The wire shape of the user returned by the **auth** endpoints.
 *
 * Two shapes feed this one interface:
 *
 *  - the login/refresh payloads, which carry a NARROW `UserOut`
 *    (`app/domains/auth/schemas.py:84-97`) — six fields only;
 *  - `GET /api/v1/auth/me`, which carries the full `ProfileOut`
 *    (`app/domains/auth/schemas.py`) — the self-service view the
 *    Profile screen reads.
 *
 * The adapter maps this onto the richer domain `AuthUser`
 * (`src/domain/identity/model.ts`).
 *
 * The superadmin surface returns a DIFFERENT shape — `SuperadminUserOut`
 * (`app/domains/superadmin/schemas_auth.py:18-30`) — with `status` and
 * `mfa_enabled` instead of `is_active`, and a role drawn from the
 * `SuperadminRole` enum. Both are modelled here so one `normaliseUser` can
 * absorb either; `status` is what tells us whether the account is active.
 */
export interface AuthUser {
  id: string;
  username?: string | null;
  email?: string | null;
  full_name?: string;
  full_name_ar?: string | null;
  position_title?: string | null;
  role: Role;
  is_active?: boolean;
  /** Superadmin only — `active` | `suspended` | `disabled`. */
  status?: "active" | "suspended" | "disabled";
  /** Superadmin only (`SuperadminUserOut.mfa_enabled`). */
  mfa_enabled?: boolean;
  last_login_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface LoginRequest {
  /** The backend authenticates by **email only** (`app/domains/auth/schemas.py:11-13`). */
  email: string;
  password: string;
}

/**
 * Builds the login payload from the form's single identifier field.
 *
 * The identifier is always sent as `email` — the backend has no `username`
 * field, so a `{ username, password }` body would 422 on the missing
 * required `email`. The form still labels the field "Username or Email" for
 * the mock flow; in API mode the value must be an email address.
 */
export function buildLoginPayload(
  identifier: string,
  password: string,
): LoginRequest {
  const trimmed = identifier.trim();
  // The backend has no `username` field, so the identifier is sent as
  // `email` regardless. An identifier without "@" is still sent as-is: the
  // server owns validation and will return a clear 422 if it is not an
  // email address.
  return { email: trimmed, password };
}

export interface LoginResponse {
  /** Persisted to localStorage so subsequent `apiFetch` calls can attach it. */
  access_token: string;
  /** Rotated on every refresh — the presented token is revoked (`app/domains/auth/service.py:160-163`). */
  refresh_token?: string;
  token_type?: string;
  /** Superadmin response only (`app/domains/superadmin/schemas_auth.py:36`); the tenant `Token` schema has none. */
  expires_in?: number;
  user: AuthUser;
}

export interface RegisterRequest {
  labName: string;
  labNameAr?: string;
  contactName: string;
  contactEmail: string;
  contactPhone?: string;
  message?: string;
}

// ---------------------------------------------------------------------------
// Envelope unwrap
// ---------------------------------------------------------------------------

/**
 * Every endpoint the frontend calls answers with the canonical `enveloped`
 * contract, so the payload is always at `data`. `fetchEnvelope` (in `api.ts`)
 * is the shared implementation; it stays explicit at the call site (rather
 * than hidden inside `apiFetch`) so a call site that wants a list, a page, or
 * a `null` says which one it expects.
 */
const unwrap = fetchEnvelope;

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

export const login = (body: LoginRequest): Promise<LoginResponse> =>
  unwrap<LoginResponse>("/auth/login", { method: "POST", body, skipAuth: true });

/**
 * Superadmin login. The superadmin surface is a sibling of the tenant API, so
 * it needs its own base URL and has its own token family
 * (`app/core/security.py:54-58`).
 */
export const superadminLogin = (body: LoginRequest): Promise<LoginResponse> =>
  unwrap<LoginResponse>("/auth/login", {
    method: "POST",
    body,
    skipAuth: true,
    baseUrl: getSuperadminBaseUrl(),
  });

/**
 * Logout. Sends the refresh token (if known) in the body so the server can
 * revoke it server-side. The `refresh_token` field is omitted when not
 * available so endpoints that only require an authenticated body still work.
 *
 * FastAPI returns 422 when a POST with `Content-Type: application/json` has
 * an empty body but a declared schema; we always send at least `{}` to
 * keep the parser happy regardless of the backend's exact schema.
 */
export const logout = (): Promise<void> => {
  const body = getRefreshToken() ? { refresh_token: getRefreshToken() } : {};
  return unwrap<void>("/auth/logout", { method: "POST", body });
};

export const superadminLogout = (): Promise<void> => {
  // Uses the SUPERADMIN refresh token — the tenant one belongs to a different
  // token family and the backend would reject it.
  const refresh = getSuperadminRefreshToken();
  const body = refresh ? { refresh_token: refresh } : {};
  return unwrap<void>("/auth/logout", {
    method: "POST",
    body,
    baseUrl: getSuperadminBaseUrl(),
    token: getSuperadminToken(),
  });
};

/**
 * The superadmin identity — `GET /api/superadmin/auth/me`.
 *
 * This is the superadmin counterpart of `me()`. It MUST be a separate call:
 * the tenant `/auth/me` resolves the token subject against the `User` table,
 * and a superadmin's id lives in `SuperadminUser`, so the tenant `/me`
 * answers "Not found or inactive" for a perfectly valid superadmin token.
 */
export const superadminMe = (): Promise<AuthUser> =>
  unwrap<AuthUser>("/auth/me", {
    baseUrl: getSuperadminBaseUrl(),
    token: getSuperadminToken(),
  });

/**
 * Exchange a superadmin refresh token for a fresh token pair.
 *
 * The superadmin access token lives for 24 hours
 * (`SUPERADMIN_ACCESS_EXPIRE_MINUTES = 24 * 60`, `app/core/security.py:108`)
 * — much longer than the tenant's 15 minutes — but it still expires, so the
 * session has to be renewable across a page reload.
 *
 * Like the tenant refresh, the refresh token ROTATES: the response carries a
 * new `refresh_token` and invalidates the old one, so the caller must
 * persist the new value.
 */
export const superadminRefresh = (body: {
  refresh_token: string;
}): Promise<LoginResponse> =>
  unwrap<LoginResponse>("/auth/refresh", {
    method: "POST",
    body,
    skipAuth: true,
    // A failed refresh must not trigger another refresh — that would recurse.
    // The tenant `refresh` below sets this for the same reason.
    skipAuthRetry: true,
    baseUrl: getSuperadminBaseUrl(),
  });

export const me = (): Promise<AuthUser> =>
  unwrap<AuthUser>("/auth/me");

/**
 * Update the signed-in user's own record — `PATCH /api/v1/auth/me`.
 *
 * SELF-SERVICE fields only. `email` and `username` are deliberately not
 * exposed: `email` is the login identity and `users.username` carries a
 * unique index, so both stay under an administrator's control
 * (`PATCH /admin/users/:id`).
 *
 * The body is snake_case to match the backend's wire format
 * (`app/domains/auth/schemas.py::UserUpdate`).
 */
export const updateMe = (body: {
  full_name?: string;
  full_name_ar?: string | null;
  position_title?: string | null;
}): Promise<AuthUser> =>
  unwrap<AuthUser>("/auth/me", { method: "PATCH", body });

/**
 * Exchange a refresh token for a fresh token pair.
 *
 * The backend issues SHORT-LIVED access tokens (15 minutes, per the JWT `exp`
 * claim) alongside a longer-lived refresh token. Without redeeming the refresh
 * token, every session dies 15 minutes after login and the user is forced back
 * to the login screen on the next page load.
 *
 * Two contract details the caller must honour:
 *  - **The refresh token ROTATES.** Every response carries a NEW
 *    `refresh_token`; the previous one is invalidated. Persist the new value or
 *    the next refresh will fail.
 *  - **The response includes `user`**, so a successful refresh restores both
 *    the session and the user identity without a second `/auth/me` round-trip.
 *
 * `skipAuth: true` — the access token is expired or expiring, so sending it
 * would be pointless (and could mask a real 401 with a confusing one).
 *
 * Note: this endpoint is implemented by the backend but is NOT yet listed in
 * `docs/api/endpoints.md` or `docs/api/openapi.yaml`.
 */
export const refresh = (body: { refresh_token: string }): Promise<LoginResponse> =>
  unwrap<LoginResponse>("/auth/refresh", {
    method: "POST",
    body,
    skipAuth: true,
    // A failed refresh must not trigger another refresh — that would recurse.
    skipAuthRetry: true,
  });

/**
 * Read the `exp` claim from a JWT without verifying it.
 *
 * This is a CLIENT-SIDE hint only — it decides whether to proactively renew a
 * token, never whether to trust one. The server remains the sole authority on
 * whether a token is valid; this just avoids spending a doomed `/auth/me`
 * request to find out.
 *
 * Returns the expiry as epoch milliseconds, or `null` when the token is not a
 * parseable JWT (in which case the caller falls back to the reactive path).
 */
export function getTokenExpiry(token: string | null): number | null {
  if (!token) return null;
  const parts = token.split(".");
  // A JWT is header.payload.signature — we only need the payload.
  if (parts.length !== 3) return null;
  try {
    // base64url → base64: restore padding and swap the URL-safe alphabet.
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), "=");
    // `atob` yields a binary string; decode it as UTF-8 so non-ASCII claims
    // (e.g. a name with an accent) don't corrupt the JSON.
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const payload = JSON.parse(json) as { exp?: unknown };
    if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
      return null;
    }
    return payload.exp * 1000;
  } catch {
    // Not a JWT we can read — fall back to the reactive refresh path.
    return null;
  }
}

/**
 * Tenant self-registration request.
 *
 * ⚠️ **The backend has no `/auth/register` route** — this 404s. Tenant
 * creation lives under `/api/superadmin/tenants`
 * (`app/domains/superadmin/router_tenant.py:91`).
 *
 * Kept because hiding the register page vs. adding a backend route is a
 * product call, not a code call. See the audit report, Phase 2.
 */
export const requestRegister = (body: RegisterRequest): Promise<void> =>
  unwrap<void>("/auth/register", { method: "POST", body, skipAuth: true });

export const forgotPassword = (email: string): Promise<void> =>
  unwrap<void>("/auth/forgot-password", {
    method: "POST",
    body: { email },
    skipAuth: true,
  });

/**
 * Verify an OTP code. The backend field is `code`, not `otp`
 * (`OtpVerifyRequest`, `app/domains/auth/schemas.py:28-30`).
 */
export const verifyOtp = (body: {
  email: string;
  code: string;
}): Promise<LoginResponse> =>
  unwrap<LoginResponse>("/auth/otp-verify", {
    method: "POST",
    body,
    skipAuth: true,
  });

/**
 * ⚠️ **The backend has no `/auth/otp/resend` route** — this 404s. Kept for
 * the same reason as `requestRegister`.
 */
export const resendOtp = (email: string): Promise<void> =>
  unwrap<void>("/auth/otp/resend", {
    method: "POST",
    body: { email },
    skipAuth: true,
  });
