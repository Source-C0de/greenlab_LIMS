/**
 * Single source of truth for HTTP calls to the backend.
 *
 * Default behaviour: app reads mock data from `@/mock-data` — no calls here.
 * When `VITE_USE_API=true`, callers can opt-in via `useApi`-flagged hooks
 * (see `@/lib/queries`).
 */

import { getToken, tokenFamilyOf, type TokenFamily } from "@/infrastructure/api/tokenStorage";
import {
  readBodyRequestId,
  unwrapData,
  type SuccessEnvelope,
} from "@/infrastructure/api/response";

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;
  /** `X-Request-ID` response header, if the server set one. */
  readonly requestId: string | null;

  constructor(
    status: number,
    message: string,
    body: unknown,
    requestId: string | null = null,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
    this.requestId = requestId;
  }
}

/** Returns true when the user has opted in to API mode via env. */
export function isApiEnabled(): boolean {
  return import.meta.env.VITE_USE_API === "true";
}

/**
 * The two API surfaces. They are **sibling** routers with separate token
 * families — the superadmin surface is NOT under the tenant one
 * (`app/api/v1/__init__.py:26`, `app/api/v1/superadmin.py:17`).
 */
const TENANT_API_PREFIX = "/api/v1";
const SUPERADMIN_API_PREFIX = "/api/superadmin";

/**
 * The configured origin, or `""` when the env var is unset (dev proxy mode).
 * Trailing slashes are stripped.
 */
function configuredOrigin(): string {
  return import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, "") ?? "";
}

/**
 * Base URL for the **tenant** API.
 *
 * The env var is commonly a bare origin (`http://localhost:8000`), which would
 * 404 on every call. The `/api/v1` prefix is appended if absent, so both
 * spellings work.
 */
export function getBaseUrl(): string {
  const origin = configuredOrigin();
  if (!origin) return TENANT_API_PREFIX;
  return origin.endsWith(TENANT_API_PREFIX)
    ? origin
    : `${origin}${TENANT_API_PREFIX}`;
}

/**
 * Base URL for the **superadmin** API — the tenant prefix swapped out, so a
 * single env var covers both surfaces.
 */
export function getSuperadminBaseUrl(): string {
  const origin = configuredOrigin();
  if (!origin) return SUPERADMIN_API_PREFIX;
  const bare = origin.endsWith(TENANT_API_PREFIX)
    ? origin.slice(0, -TENANT_API_PREFIX.length)
    : origin;
  return `${bare}${SUPERADMIN_API_PREFIX}`;
}

// `object` (not `Record<string, unknown>`) so that named interfaces such as
// `LoginRequest` are assignable — interfaces have no implicit index signature,
// which `Record<string, unknown>` demands. `unknown` covers the same ground
// without that restriction.
type Json = object | unknown[] | string | number | boolean | null;

interface ApiFetchInit extends Omit<RequestInit, "body"> {
  /**
   * The request body.
   *
   * A `FormData` body is sent as `multipart/form-data`. The `Content-Type`
   * header is deliberately NOT set for it — the browser must add the
   * multipart boundary itself, and a hand-written `Content-Type` without a
   * boundary makes the server fail to parse the parts.
   */
  body?: Json | FormData;
  /** Set to false to skip the default Bearer-token injection for this call. */
  skipAuth?: boolean;
  /**
   * Override the base URL for this call.
   *
   * Needed because the backend mounts two sibling API surfaces: the tenant API
   * at `/api/v1` and the superadmin API at `/api/superadmin`. Pass
   * `getSuperadminBaseUrl()` for superadmin routes.
   */
  baseUrl?: string;
  /**
   * Attach THIS token instead of the default tenant one.
   *
   * The backend enforces two separate token families — a superadmin request
   * must present the superadmin token, or it is rejected with 401 "Wrong
   * token type". See `api/auth.ts` for the full description of the two
   * families.
   *
   * ── `null` vs `undefined` ───────────────────────────────────────────────
   * `undefined` means "no opinion" → fall back to the tenant token (the
   * legacy default for every caller that never opted in).
   *
   * `null` means "THIS FAMILY HAS NO TOKEN — send none". It must NOT fall
   * back to the other family. The token families are mutually exclusive and
   * the backend decides its authorization branch by the IDENTITY the token
   * resolves to (`backend/app/core/deps.py:288-291`):
   *
   *     async def _check(current = Depends(get_current_user_or_superadmin)):
   *         if isinstance(current, SuperadminUser):
   *             return current          # ← tenant role check SKIPPED
   *         if current.role != UserRole.admin:
   *             raise HTTPException(403, ...)
   *
   * So substituting the tenant token for a requested superadmin one (or
   * vice versa) is not a cosmetic fallback — it changes which server-side
   * authorization branch runs. A caller that declares a family and has no
   * token for it must send NOTHING and get a clean 401, never the other
   * family's credential.
   *
   * This distinction is what makes the explicit-family guarantee in
   * `usersApi`/`rolesApi` hold end-to-end rather than only at the call
   * site.
   */
  token?: string | null;
  /**
   * Do not attempt a token refresh + replay when the response is 401.
   *
   * Set by the refresh call itself, so a failed refresh cannot recurse.
   */
  skipAuthRetry?: boolean;
  /**
   * Force the response body to be parsed as a Blob.
   *
   * The default heuristic sends `text/*` responses through `response.text()`.
   * A file download whose stored MIME type is `text/plain` or `text/csv`
   * would then hand back a string, and `URL.createObjectURL(string)` throws.
   * Callers that need the raw bytes opt in here.
   */
  responseType?: "blob";
}

/**
 * Read the human-readable message out of an error body.
 *
 * The canonical contract nests it at `error.message`; the legacy contract
 * puts a bare string at `detail`. Reading only a *top-level* `message` (as
 * this used to) meant every error surfaced as the literal "HTTP 404".
 */
function readErrorMessage(body: unknown, status: number): string {
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;

    const error = b.error;
    if (error && typeof error === "object") {
      const message = (error as { message?: unknown }).message;
      if (typeof message === "string" && message.length > 0) return message;
    }

    if (typeof b.message === "string" && b.message.length > 0) return b.message;

    if (typeof b.detail === "string" && b.detail.length > 0) return b.detail;
  }
  return `HTTP ${status}`;
}

// One-time dev warning when the runtime token store is empty but the env
// var has a value. The backend is Bearer-only (no cookies), so an empty
// runtime store means the login flow has not run in this browser session.
let envTokenWarned = false;
function warnEnvTokenOnce(): void {
  if (envTokenWarned) return;
  envTokenWarned = true;
  // eslint-disable-next-line no-console
  console.warn(
    "[greenlablims] No runtime auth token — falling back to VITE_API_TOKEN env var. " +
      "The backend is Bearer-only (no cookies); log in through the app to populate " +
      "the token store.",
  );
}

/**
 * A callback that renews the access token and resolves to the new token.
 *
 * `api.ts` cannot import the auth session directly: `authSession.ts` builds
 * on `apiFetch`, so importing it back would be a cycle. The session
 * registers itself here instead, and `apiFetch` calls the registered
 * callback when it sees a 401.
 */
type TokenRefresher = () => Promise<string | null>;

/**
 * One refresher per token family.
 *
 * A single global slot cannot serve both families. The 401 handler does not
 * know which family the failed request belonged to — and the wrong refresher
 * not only fails to recover the request, it DESTROYS the other session:
 * the tenant refresher returns `null` for a superadmin (there is no tenant
 * refresh token in a pure superadmin session), the 401 stands, and the
 * superadmin adapter's catch then clears the superadmin token and publishes
 * `null` — signing the superadmin out. That was the "the session goes out
 * after a few clicks" symptom.
 *
 * See `TokenFamily` in `api/auth.ts` for what a family is.
 */
const tokenRefreshers: Record<TokenFamily, TokenRefresher | null> = {
  tenant: null,
  superadmin: null,
};

/**
 * Register the token refresher used to recover from a 401 on a request of the
 * given family.
 *
 * The `family` argument defaults to `"tenant"`, so a one-argument call keeps
 * the pre-existing behaviour.
 *
 * Returns a function that unregisters it again.
 */
export function setTokenRefresher(
  refresher: TokenRefresher,
  family: TokenFamily = "tenant",
): () => void {
  tokenRefreshers[family] = refresher;
  return () => {
    if (tokenRefreshers[family] === refresher) tokenRefreshers[family] = null;
  };
}

/**
 * Typed fetch against the backend. Adds:
 *  - base URL prefix
 *  - Bearer auth from VITE_API_TOKEN (unless caller opts out)
 *  - JSON Content-Type for body-bearing requests (multipart for FormData)
 *  - structured ApiError on non-2xx
 *  - one automatic token refresh + replay when the response is 401
 */
export async function apiFetch<T>(path: string, init: ApiFetchInit = {}): Promise<T> {
  const {
    body,
    skipAuth,
    baseUrl,
    token: tokenOverride,
    headers: rawHeaders,
    skipAuthRetry,
    responseType,
    ...rest
  } = init;
  const base = baseUrl ?? getBaseUrl();
  const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;

  const headers = new Headers(rawHeaders);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");

  // Opt into the canonical response contract. Set as a *default* so a caller
  // can still negotiate `legacy` (or `modern`) per request by setting the
  // header itself.
  if (!headers.has("X-LIMS-API-Version")) {
    headers.set("X-LIMS-API-Version", "enveloped");
  }

  // Bearer token: prefer the runtime value (set on login), fall back to the
  // build-time env var for dev convenience. Reading on every call means
  // logout takes effect immediately.
  //
  // An explicit `token` overrides the default tenant token — that is how the
  // superadmin surface presents its own token family.
  //
  // ── The three-way distinction ───────────────────────────────────────────
  //   token === undefined → "no opinion" → use the TENANT token (the legacy
  //                        default for every caller that never opted in).
  //   token === null      → "THIS FAMILY HAS NO TOKEN" → send NOTHING.
  //   token === "<jwt>"   → send exactly this token.
  //
  // The `null` case must NOT fall through to `getToken()`. The two families
  // are mutually exclusive and the backend picks its authorization branch by
  // the identity the token resolves to — so substituting the other family's
  // credential silently changes WHICH authorization runs
  // (`backend/app/core/deps.py:288-291`). It would also mis-route the 401
  // refresher: `tokenFamilyOf(token)` matches by storage slot, so a
  // substituted token is classified as the other family, and refreshing
  // that family cannot recover the request AND destroys the other session
  // (see the note at `api.ts:186-194`).
  //
  // The `envToken` fallback is suppressed for an explicit `null` for the
  // same reason — `VITE_API_TOKEN` is a TENANT token, so resurrecting it
  // would hand a tenant credential to a platform route.
  const runtimeToken = skipAuth
    ? null
    : tokenOverride !== undefined
      ? tokenOverride
      : getToken();
  const envToken =
    skipAuth || tokenOverride === null
      ? null
      : import.meta.env.VITE_API_TOKEN?.trim();
  const token = runtimeToken ?? envToken;
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (runtimeToken === null && envToken && !skipAuth) {
    // Dev-only convenience: nothing persisted yet but env var exists.
    // Flag once per call site is too noisy; warn once per module load is enough.
    warnEnvTokenOnce();
  }

  let serializedBody: BodyInit | undefined;
  if (body !== undefined && body !== null) {
    if (body instanceof FormData) {
      // Do NOT set Content-Type — the browser adds the multipart boundary.
      // A hand-written Content-Type without a boundary makes the server
      // fail to parse the parts.
      serializedBody = body;
    } else {
      if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
      serializedBody = JSON.stringify(body);
    }
  }

  const response = await fetch(url, {
    ...rest,
    headers,
    body: serializedBody,
    // The backend is Bearer-only and sets no cookies (no `set_cookie` anywhere
    // in app/), so this is not load-bearing — it is kept as `same-origin`
    // so the browser stops attaching ambient cookies to a cross-origin
    // API call. Callers may still override it.
    credentials: rest.credentials ?? "same-origin",
  });

  // 204 No Content — nothing to parse.
  if (response.status === 204) return undefined as T;

  const contentType = response.headers.get("Content-Type") ?? "";
  const isJson = contentType.includes("application/json");

  // A binary response (the attachment content endpoint streams raw bytes and
  // bypasses the envelope) must be handed back as a Blob. Parsing it as text
  // would corrupt the bytes — and `URL.createObjectURL` needs a Blob.
  //
  // `responseType: "blob"` opts in explicitly. The heuristic alone is not
  // enough: a stored MIME type of `text/plain` or `text/csv` would fall
  // through to `response.text()` and hand back a string.
  const wantsBlob = responseType === "blob";
  const isBinary =
    wantsBlob ||
    (!isJson &&
      !contentType.includes("text/") &&
      contentType !== "" &&
      !contentType.includes("application/x-www-form-urlencoded"));

  // The error branch reads the body as JSON even when the caller asked for
  // a Blob — an error envelope is never binary, and parsing it as one would
  // reduce the message to "HTTP 401".
  if (!response.ok) {
    // The access token expires every 15 minutes. Without this, a session
    // left open long enough silently starts failing every request with 401
    // until the user reloads the page. Renew the token and replay the
    // request exactly once; if the renewal fails, the 401 stands.
    //
    // The refresher is chosen by the TOKEN FAMILY of the request that just
    // failed — NOT by the base URL. Two reasons:
    //
    //   1. `/api/v1/admin/roles` is a TENANT-prefix route that a superadmin
    //      legitimately calls with a SUPERADMIN token (`rolesApi.ts` →
    //      `authToken()`), so the URL does not identify the family.
    //   2. Refreshing the wrong family cannot recover the request AND
    //      destroys the other session — see `tokenRefreshers` above.
    if (response.status === 401 && !skipAuthRetry && !skipAuth) {
      const refresher = tokenRefreshers[tokenFamilyOf(token)];
      if (refresher) {
        const refreshed = await refresher();
        if (refreshed) {
          // Replay with the refreshed token of the SAME family. `...init`
          // preserves the original `baseUrl`, `method` and `body`; the
          // explicit `token` below overrides the stale one.
          return apiFetch<T>(path, {
            ...init,
            token: refreshed,
            skipAuthRetry: true,
          });
        }
      }
    }

    const errorBody = await response.text();
    let parsedError: unknown = errorBody;
    try {
      parsedError = JSON.parse(errorBody) as unknown;
    } catch {
      // Not JSON — keep the raw text as the body.
    }
    const requestId =
      response.headers.get("X-Request-ID") ?? readBodyRequestId(parsedError);
    throw new ApiError(
      response.status,
      readErrorMessage(parsedError, response.status),
      parsedError,
      requestId,
    );
  }

  let parsed: unknown;
  if (isJson) {
    parsed = await response.json();
  } else if (isBinary) {
    parsed = await response.blob();
  } else {
    parsed = await response.text();
  }

  return parsed as T;
}

/**
 * Fetch an endpoint and return its payload from the success envelope.
 *
 * The frontend always requests the `enveloped` contract, so every successful
 * response body is `{"data": …, "meta": …}`. This is the one place that
 * unwraps it — API clients call it instead of each re-declaring the same
 * three-line `apiFetch` + `unwrapData` pair.
 *
 * It stays explicit at the call site (unlike a hidden global unwrap): the
 * caller states the payload type it expects, so a list endpoint that returns
 * something else is a compile-time error rather than a runtime surprise.
 */
export async function fetchEnvelope<T>(
  path: string,
  init: ApiFetchInit = {},
): Promise<T> {
  const env = await apiFetch<SuccessEnvelope<T>>(path, init);
  return unwrapData(env);
}

