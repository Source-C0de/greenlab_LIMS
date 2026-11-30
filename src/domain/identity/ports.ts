import type { AuthUser } from "./model";

/**
 * Auth session port — the pattern that Phase 4 builds the auth refactor around.
 *
 * `isApiEnabled()` was read in 20+ places with two incompatible patterns
 * (`enabled:` flag in `queries.ts`; `if (apiOn)` branch in `AuthContext`).
 * Centralising behind one port means the flag is read ONCE, at the composition
 * root, and the two adapters behave identically.
 *
 * NOTE ON `signIn` NOT USING `Result`: every other port here returns
 * `Result<…, RepositoryError>`, and it would be more consistent if this one did
 * too. It deliberately does not — see the method's own doc comment below. The
 * login screen already branches on `instanceof ApiError` vs `instanceof
 * TypeError` to decide between "wrong password" and "backend unreachable", and
 * that distinction is destroyed the moment a 401 and a DNS failure both become
 * a `RepositoryError` with a `code` field.
 *
 * RACE-SEMANTICS CONTRACT (load-bearing — read before changing):
 * `restore()` and `signIn()` may run concurrently. A user who submits the login
 * form while a bootstrap `restore()` is still awaiting must end up
 * AUTHENTICATED. The HTTP adapter is responsible for ensuring a slow
 * `restore()` cannot overwrite a newer `signIn()` — `AuthContext` no longer
 * papers over this with a timestamp heuristic, because the heuristic had to be
 * duplicated in three places and was easy to get wrong.
 */
export interface AuthSession {
  /** Either resolve the existing session from storage or return null. */
  restore(): Promise<Session | null>;
  /**
   * Sign in. THROWS on bad credentials or transport failure rather than
   * returning a `Result` — the existing login page distinguishes
   * `err instanceof ApiError` from `err instanceof TypeError`, and that
   * distinction is lossy when collapsed into a single `Result` error code.
   * Transport failures and credential failures are different UX paths and
   * must remain Throwable.
   *
   * The mock adapter never throws — mock-mode login always succeeds.
   */
  signIn(credentials: Credentials): Promise<Session>;
  /**
   * Adopt a session obtained WITHOUT a round-trip through this adapter.
   *
   * This exists for the OTP flow: `/auth/otp/verify` returns the same token
   * pair as `/auth/login`, and the SPA already holds that response by the time
   * it reaches the provider. Making the provider reach back into the HTTP
   * client to re-apply it would re-introduce the very HTTP coupling this port
   * exists to remove.
   */
  adoptSession(session: Session): void;
  /**
   * Update the signed-in user's own record and publish the result.
   *
   * This is the self-service profile write (`PATCH /auth/me`). It exists on
   * the port — rather than being a call the page makes directly — because
   * the header renders the user's name (`RoleAvatar`), and that name is read
   * from the SESSION, not from a query. Without a publish, saving a new
   * full name would update the database but leave the avatar showing the
   * old one until the next page load.
   *
   * The adapter persists the change and publishes a new session; the
   * provider's existing subscription then propagates it to the UI for free.
   *
   * Only the SELF-SERVICE fields are writable here — `email` and
   * `username` belong to an administrator.
   *
   * OPTIONAL: a caller must feature-detect before calling. The port is
   * implemented by test doubles across the suite, and making the method
   * required would force every one of them to grow a stub they never use.
   * A caller that finds it absent falls back to refreshing its own query
   * cache — the header name then updates on the next session refresh
   * rather than immediately.
   */
  updateCurrentUser?(patch: ProfilePatch): Promise<Session>;
  signOut(): Promise<void>;
  /** Bearer token for outgoing HTTP calls (or null when unauthenticated). */
  currentToken(): string | null;
  /** Subscribe to auth-state changes. Returns an unsubscribe fn. */
  subscribe(listener: (session: Session | null) => void): () => void;
}

export interface Credentials {
  readonly email: string;
  readonly password: string;
}

/**
 * The SELF-SERVICE fields a signed-in user may change on their own record.
 *
 * `email` and `username` are deliberately absent — `email` is the login
 * identity and `users.username` carries a unique index, so both belong to
 * an administrator (`PATCH /admin/users/:id`).
 */
export interface ProfilePatch {
  readonly fullName?: string;
  readonly fullNameAr?: string | null;
  readonly positionTitle?: string | null;
}

/**
 * Apply a `ProfilePatch` to a user's fields.
 *
 * `undefined` means "leave unchanged" — a field the patch does not mention
 * keeps its current value. This is the PATCH convention the backend uses
 * too (`UserUpdate`: `None` means unchanged).
 *
 * It lives here, beside `ProfilePatch`, because every session adapter needs
 * the same three-field merge and the rule is easy to get subtly wrong
 * (dropping a field silently differs from clearing it).
 */
export function applyProfilePatch<T extends ProfilePatch>(
  current: T,
  patch: ProfilePatch,
): T {
  return {
    ...current,
    ...(patch.fullName !== undefined ? { fullName: patch.fullName } : {}),
    ...(patch.fullNameAr !== undefined ? { fullNameAr: patch.fullNameAr } : {}),
    ...(patch.positionTitle !== undefined
      ? { positionTitle: patch.positionTitle }
      : {}),
  };
}

export interface Session {
  readonly user: AuthUser;
  readonly token: string;
  readonly expiresAt: string;
}