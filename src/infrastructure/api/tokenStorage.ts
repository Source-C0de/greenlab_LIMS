/**
 * Token storage — the two token families, and the storage slots they live in.
 *
 * ── Why this is its OWN module ────────────────────────────────────────────
 *
 * `api.ts` (the HTTP client) and `api/auth.ts` (the auth endpoints) used to
 * import each other:
 *
 *     api.ts → api/auth.ts   (for `getToken` / `tokenFamilyOf`)
 *     api/auth.ts → api.ts   (for `apiFetch` / `fetchEnvelope`)
 *
 * That cycle is survivable ON ITS OWN, because the cross-imports are only
 * USED at call time. But it is fragile: it depends entirely on the module
 * evaluation order, and `api/auth.ts` binds `const unwrap = fetchEnvelope` at
 * module scope. If `api/auth.ts` happens to evaluate first, `fetchEnvelope`
 * is still `undefined` at that moment and EVERY request fails with
 * "unwrap is not a function".
 *
 * Adding any third module to the path (e.g. `tanstack-queries.ts` importing
 * `api/auth.ts`) changed the evaluation ORDER and turned that latent
 * fragility into a live failure. The fix is to remove the cycle, not to
 * reorder imports and hope.
 *
 * The token storage has NO dependency on the HTTP client — it is pure
 * `localStorage` access — so it can live below both. `api.ts` and
 * `api/auth.ts` now both depend on THIS module, and the cycle is gone.
 */

/**
 * The superadmin surface has its OWN token family, kept in a SEPARATE slot.
 *
 * The backend mints two parallel token families and enforces the distinction
 * server-side (`app/core/security.py:54-58`):
 *
 *   | family     | access type          | refresh type             |
 *   |------------|----------------------|--------------------------|
 *   | tenant     | `access`             | `refresh`                |
 *   | superadmin | `superadmin_access`  | `superadmin_refresh`     |
 *
 * `get_current_user` accepts `ACCESS` only; `get_current_superadmin`
 * accepts `SUPERADMIN_ACCESS` only and rejects anything else with
 * "Wrong token type" (`app/core/deps.py:53,142-149`). So a superadmin token
 * written into the shared tenant slot would 401 every tenant endpoint, and a
 * tenant token in the superadmin slot would 401 every superadmin endpoint.
 *
 * They also live in different tables — a `SuperadminUser` id does not resolve
 * against `User` — so one slot can never hold both.
 *
 * THIS IS THE CANONICAL DESCRIPTION of the two token families. The other
 * places that mention them (`api/auth.ts`, `api/repositories/authSession.ts`,
 * `api/clients/rolesApi.ts`) point here.
 */
const SUPERADMIN_TOKEN_KEY = "glims_sa_auth_token";
const SUPERADMIN_REFRESH_KEY = "glims_sa_auth_refresh";

const TOKEN_KEY = "glims_auth_token";
const REFRESH_KEY = "glims_auth_refresh";

// ---------------------------------------------------------------------------
// Raw storage access
// ---------------------------------------------------------------------------

function readKey(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeKey(key: string, token: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, token);
  } catch {
    // localStorage may be unavailable (private mode, quota). The token simply
    // won't survive a refresh in that case — the user will need to log in again.
  }
}

function removeKey(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Tenant family
// ---------------------------------------------------------------------------

export function getToken(): string | null {
  return readKey(TOKEN_KEY);
}

export function setToken(token: string): void {
  writeKey(TOKEN_KEY, token);
}

export function getRefreshToken(): string | null {
  return readKey(REFRESH_KEY);
}

export function setRefreshToken(token: string): void {
  writeKey(REFRESH_KEY, token);
}

export function clearToken(): void {
  removeKey(TOKEN_KEY);
  removeKey(REFRESH_KEY);
}

// ---------------------------------------------------------------------------
// Superadmin family
// ---------------------------------------------------------------------------

/** The superadmin access token, or null when no superadmin session is stored. */
export function getSuperadminToken(): string | null {
  return readKey(SUPERADMIN_TOKEN_KEY);
}

export function setSuperadminToken(token: string): void {
  writeKey(SUPERADMIN_TOKEN_KEY, token);
}

export function getSuperadminRefreshToken(): string | null {
  return readKey(SUPERADMIN_REFRESH_KEY);
}

export function setSuperadminRefreshToken(token: string): void {
  writeKey(SUPERADMIN_REFRESH_KEY, token);
}

export function clearSuperadminToken(): void {
  removeKey(SUPERADMIN_TOKEN_KEY);
  removeKey(SUPERADMIN_REFRESH_KEY);
}

// ---------------------------------------------------------------------------
// Token family
// ---------------------------------------------------------------------------

/**
 * The two token families the backend enforces (see the table above).
 *
 * The name is deliberate: a "family" is the *whole* set of artefacts derived
 * from one sign-in — the access token, the refresh token, and the session
 * state built on them. The two families are mutually exclusive, so anything
 * that renews a token MUST know which family it belongs to.
 */
export type TokenFamily = "tenant" | "superadmin";

/**
 * Which token family does this token belong to?
 *
 * The backend encodes the family in the JWT `type` claim (`access` vs
 * `superadmin_access`, `app/core/security.py:54-58`), but decoding a JWT on
 * every request would be wasteful and would add a failure mode (a token that
 * is not a readable JWT). Instead this compares the token against the two
 * storage slots the client already owns — the slots ARE the client's own
 * record of which family it holds, the comparison is exact, and it needs no
 * crypto and no `atob` on the hot path.
 *
 * Why this matters: `apiFetch` retries a 401 after refreshing the token, and
 * the refresher must belong to the SAME family as the failed request.
 * Refreshing the wrong family cannot recover the request AND destroys the
 * other session — the tenant refresher returns `null` for a superadmin (there
 * is no tenant refresh token in a pure superadmin session), the 401 stands,
 * and the superadmin adapter's catch then clears the superadmin token and
 * publishes `null`. That is the "the session goes out after a few clicks"
 * symptom.
 *
 * Returns `"tenant"` for a token in neither slot — the `VITE_API_TOKEN` env
 * fallback, or a token the caller passed explicitly that the client never
 * stored. That is the safe default: every route that uses an env token is a
 * tenant route.
 */
export function tokenFamilyOf(token: string | null | undefined): TokenFamily {
  if (!token) return "tenant";
  if (token === getSuperadminToken()) return "superadmin";
  if (token === getToken()) return "tenant";
  return "tenant";
}
