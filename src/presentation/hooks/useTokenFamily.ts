/**
 * Resolve the TOKEN FAMILY a dual-family page must present.
 *
 * ── Why this exists ──────────────────────────────────────────────────────
 * The backend serves `/api/v1/admin/users` and `/api/v1/admin/roles` to
 * TWO different identities, and it decides WHICH authorization branch to
 * run by looking at the identity, not at the route
 * (`backend/app/core/deps.py:288-291`):
 *
 *     async def _check(current = Depends(get_current_user_or_superadmin)):
 *         if isinstance(current, SuperadminUser):
 *             return current          # ← tenant role check SKIPPED
 *         if current.role != UserRole.admin:
 *             raise HTTPException(403, ...)
 *
 * So presenting a superadmin token turns the caller into a PLATFORM
 * principal and the tenant-side `admin` role check is never evaluated.
 * Presenting the tenant token keeps the check.
 *
 * The client used to pick the token by "whichever one happens to be in
 * `localStorage`" (`getSuperadminToken() ?? getToken()`). That is wrong:
 * a laboratory `admin` who ALSO has a superadmin token in storage would
 * have their writes executed with platform authority — the tenant-side
 * authorization silently bypassed. That is exactly what the two-family
 * split (ADR 0007) exists to prevent.
 *
 * ── The rule ─────────────────────────────────────────────────────────────
 * The family MUST follow the session that AUTHENTICATED the current view:
 *
 *   - a TENANT session serves the page → present the TENANT token;
 *   - a PLATFORM-ONLY session serves it → present the SUPERADMIN token.
 *
 * This mirrors the precedence `ProtectedRoute`'s dual branch uses: the
 * tenant session governs when both exist (it is the one that can serve a
 * laboratory page), and the platform session serves the route only when
 * there is no tenant session.
 *
 * It is the exact inverse of the precedence in `usersApi.authToken()`
 * BEFORE the fix — and that inversion is the point: the old precedence
 * meant "the strongest token wins", which is an authorization decision.
 * This one means "the token of the session that got you here wins", which
 * is an identity decision. The second one is the correct one.
 */
import { useAuth } from "@/presentation/providers/AuthContext";
import type { TokenFamily } from "@/infrastructure/api/auth";

/**
 * The token family the current view must present.
 *
 * Returns `"superadmin"` ONLY when the page is being served by a
 * platform-only session (no tenant session at all). When both sessions
 * exist, the tenant session governs — matching `ProtectedRoute`'s dual
 * branch, which tries the tenant session FIRST.
 *
 * Defaults to `"tenant"` when neither session is established: an
 * unauthenticated visitor will be redirected before any query fires, and
 * the tenant family is the safer default (it cannot grant platform
 * authority).
 */
export function useTokenFamily(): TokenFamily {
  const { isAuthenticated, isSuperadminAuthenticated } = useAuth();
  if (isAuthenticated) return "tenant";
  if (isSuperadminAuthenticated) return "superadmin";
  return "tenant";
}
