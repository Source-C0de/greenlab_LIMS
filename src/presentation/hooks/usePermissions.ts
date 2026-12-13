import { useMemo } from "react";
import { isApiEnabled } from "@/infrastructure/api/api";
import { useMyPermissions } from "@/infrastructure/api/tanstack-queries";
import { mockPermissionsFor } from "@/infrastructure/mock/data/rolePermissionCatalogue";
import { useAppContext } from "@/presentation/providers/AppContext";
import { useAuth } from "@/presentation/providers/AuthContext";

/**
 * The signed-in user's SERVER-RESOLVED permission set.
 *
 * ── Why a server-resolved set ─────────────────────────────────────────────
 * A role slug is tenant-defined: the backend mints any slug a tenant admin
 * creates at runtime (`POST /admin/roles`, ADR 0010) and stores what it may
 * do in the `role_permissions` matrix (ADR 0011). So the set of permissions
 * a role holds lives in the DATABASE, not in this app's source.
 *
 * The server already resolves the whole chain for MENUS (`GET /auth/me/menus`,
 * ADR 0009); this is the same contract for ACCESS. The client does not
 * re-implement the matrix — it consumes the answer, so the SPA and the API
 * can never disagree about what a role may do.
 *
 * ── The fallback rule (deliberate) ─────────────────────────────────────────
 * While the server read is PENDING or has FAILED, the mock seed is used, so
 * the UI stays usable offline. Once the server HAS answered, its answer is
 * FINAL — a stale local grant can never resurrect a server-denied
 * permission.
 *
 * This mirrors `useEffectiveMenuVisibility` exactly: same fallback rule,
 * same "the server's answer wins" rule. The one difference is that the
 * server's resolved set is EXHAUSTIVE here (it is the whole permission set,
 * not a filtered view), so there is no "a key the server never mentioned is
 * denied" subtlety to handle.
 *
 * ── The platform short-circuit ─────────────────────────────────────────────
 * A superadmin principal is admitted unconditionally. The platform operator
 * configures the other roles; making them fight the tenant permission
 * matrix would be a bug, not a security property. This mirrors
 * `resolveVisibility`'s superadmin branch for menus.
 */
export function usePermissions(): {
  /** The permission keys the user holds. */
  permissions: ReadonlySet<string>;
  /** Whether the user holds this exact permission. */
  has: (key: string) => boolean;
  /** Whether the user holds at least ONE of these permissions. */
  hasAny: (...keys: string[]) => boolean;
  /**
   * Whether the effective permission set is a SETTLED answer.
   *
   * `true` when the server answered, or when there is no server to ask and
   * the local seed IS the answer (mock mode). `false` while an API-mode
   * read is pending or has failed — there the seed is a fallback guess.
   *
   * A consumer that gates a control on a permission uses this to tell
   * "denied" apart from "not known yet" — without it, an unanswered question
   * reads as a refusal.
   */
  isResolved: boolean;
  /** Whether this is a platform (superadmin) session. */
  isSuperadmin: boolean;
} {
  const { user, superadminUser } = useAuth();
  const isSuperadmin = superadminUser !== null;
  // The app-level role — written by `AuthContext` on sign-in / session
  // restore, and the same value the sidebar resolves menus against. It is
  // the only role source that exists in BOTH modes (see the precedence
  // note below).
  const { currentRole } = useAppContext();

  // `useMyPermissions` is always called (hooks cannot be conditional); the
  // query itself is gated on `isApiEnabled()` inside the hook.
  //
  // It is ALSO gated on the session: a platform session holds a
  // `superadmin_access` token, and this route is guarded by
  // `get_current_user`, which accepts the TENANT token only — so the
  // request could only ever come back 401. The platform branch below
  // short-circuits to "everything" without it.
  const myPermissions = useMyPermissions({ enabled: !isSuperadmin });

  const apiEnabled = isApiEnabled();

  // A SET means "the server answered with this permission list".
  // `null` means "the server has not answered yet" (the read is pending).
  // `undefined` means "no answer is coming" (the read failed, or there is
  // no server to ask).
  //
  // MEMOISED: the set is rebuilt from the query data on every render
  // otherwise, and the sidebar asks about every catalogue key.
  //
  // ── Why the FAILED read is `undefined` and not `null` ────────────────────
  // A failed read leaves `myPermissions.data` undefined, which used to land
  // in the same branch as a PENDING one — and `isResolved` (below) then
  // claimed the server had answered when it had not. A consumer that gates a
  // control on the permission would treat "we could not ask" as "the answer
  // is no" and disable the control with no stated reason. So the three
  // states are told apart here: only an actual answer is a SET, and both a
  // pending and a failed read fall back to the mock seed.
  const serverResolved = useMemo(
    () =>
      apiEnabled
        ? myPermissions.data
          ? new Set(myPermissions.data.permissions)
          : myPermissions.isError
            ? undefined
            : null
        : undefined,
    [apiEnabled, myPermissions.data, myPermissions.isError],
  );

  /**
   * Whether the effective permission set is a SETTLED answer.
   *
   * It is settled when the SERVER answered (API mode, the read landed), or
   * when there is no server to ask and the local seed IS the answer (mock
   * mode). It is NOT settled while an API-mode read is pending or failed:
   * there the seed is a fallback guess, and telling the user "you do not
   * have permission" on a guess would be wrong.
   */
  const isSettled = useMemo(
    () => !apiEnabled || serverResolved !== undefined,
    [apiEnabled, serverResolved],
  );

  // The role the set was resolved FOR.
  //
  // ── Why this is NOT the server response ──────────────────────────────────
  // This used to read `myPermissions.data?.role ?? ""` — the role echoed by
  // `GET /auth/me/permissions`. That is wrong in MOCK mode: the query is
  // disabled there (there is no server), so `data` is `undefined`, the role
  // became `""`, and `mockPermissionsFor("")` fell through to
  // `DEFAULT_CUSTOM_ROLE_PERMISSIONS` — the CUSTOM-role set. Every
  // signed-in role was resolved with the wrong capabilities (a
  // `lab_manager` lost `client_requests.te_decide`, an `admin` lost
  // `users.manage`).
  //
  // ── The precedence ───────────────────────────────────────────────────────
  // 1. `currentRole` — the app-level role, written by `AuthContext` on
  //    sign-in and on session restore. It exists in BOTH modes, and it is
  //    the same value the sidebar resolves menus against. This is the
  //    authoritative answer to "which role is the signed-in user".
  // 2. `user.role` — the session's role, when a session exists. In mock
  //    mode the mock adapter boots ANONYMOUS (`restore()` returns null by
  //    design), so this is usually null until sign-in.
  // 3. `myPermissions.data.role` — the server's echo. API mode only, and
  //    the server's answer is authoritative there anyway.
  //
  // This mirrors `useEffectiveMenuVisibility`, which takes the role as a
  // PARAMETER for exactly the same reason.
  const role = currentRole || user?.role || myPermissions.data?.role || "";

  const permissions: ReadonlySet<string> = useMemo(() => {
    if (isSuperadmin) {
      // The platform operator sees everything.
      return new Set(["*"]);
    }
    if (serverResolved !== undefined) {
      if (serverResolved !== null) {
        // The server has decided. Its answer is final.
        return serverResolved;
      }
      // Pending or failed — fall back to the mock seed.
      return new Set(mockPermissionsFor(role));
    }
    // Mock mode — the local seed decides.
    return new Set(mockPermissionsFor(role));
  }, [isSuperadmin, serverResolved, role]);

  return useMemo(
    () => {
      const has = (key: string): boolean =>
        isSuperadmin || permissions.has(key) || permissions.has("*");

      const hasAny = (...keys: string[]): boolean =>
        isSuperadmin || keys.some((key) => has(key));

      return {
        permissions,
        has,
        hasAny,
        // "The effective set is a SETTLED answer" — the server answered, or
        // there is no server and the local seed IS the answer.
        //
        // A consumer that gates a control on a permission uses this to tell
        // "denied" apart from "not known yet" — without it, an unanswered
        // question reads as a refusal.
        isResolved: isSuperadmin || isSettled,
        isSuperadmin,
      };
    },
    [permissions, isSuperadmin, isSettled],
  );
}
