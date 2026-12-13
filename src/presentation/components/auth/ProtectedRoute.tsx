/**
 * Route guard — enforces authentication and role-based access.
 *
 * ── The bug this fixes ───────────────────────────────────────────────────
 * This component used to be an intentional no-op: it accepted a `roles` prop,
 * discarded it (`void roles`), and rendered `children` unconditionally. Every
 * route in `App.tsx` already wraps itself in `<ProtectedRoute roles={[...]}>`,
 * so the correct role lists were declared all along — they were simply never
 * enforced. The result: after logging out, pasting any app URL (e.g.
 * `/admin/users`) rendered the full page, and pages backed by mock data
 * happily displayed their records to an anonymous visitor.
 *
 * ── The guard ────────────────────────────────────────────────────────────
 * Three states, in order:
 *   1. `isLoading`  → render nothing. The bootstrap `restore()` call is a
 *      network round-trip; redirecting during it would bounce a legitimately
 *      logged-in user to `/login` on every page load (and reintroduce the
 *      flicker the root route already avoids — see `App.tsx`).
 *   2. not authenticated → redirect to `/login`.
 *   3. authenticated but role not permitted → redirect to `/dashboard`
 *      (their own landing page) rather than showing a dead end.
 *
 * The role is read from `useAuth().user.role`, NOT from
 * `AppContext.currentRole`. `currentRole` is a *view* concern — the sidebar
 * and role-switcher mutate it — and it deliberately survives logout (see the
 * comment in `AuthContext.logout`), so gating on it would let a stale role
 * grant access to an anonymous user. The authenticated identity is the only
 * trustworthy source for an access decision.
 *
 * NOTE: this is a UX/access-control boundary for the SPA's own routes, not a
 * security boundary. Real enforcement is server-side: the FastAPI backend
 * returns 401 for unauthenticated data requests regardless of what the SPA
 * renders. Mock-backed pages hold no sensitive real data, but they should still
 * not render for a signed-out visitor.
 */

import type { ReactNode } from "react";
import { Redirect } from "wouter";

import { useAuth } from "@/presentation/providers/AuthContext";
import { usePermissions } from "@/presentation/hooks/usePermissions";
import { PLATFORM_ROLES, type PlatformRole, type Role } from "@/shared/lib/types";

interface ProtectedRouteProps {
  /**
   * When omitted, any authenticated user may enter.
   *
   * @deprecated The role list is a MOCK-MODE FALLBACK only. A role slug is
   * tenant-defined (`POST /admin/roles`, ADR 0010) and a role the SPA has
   * never heard of would match NO list — which is the bug ADR 0011 fixed.
   * Use `permissions` instead: the permission set is resolved by the SERVER
   * from the role matrix, so it works for every role, built-in or custom.
   */
  roles?: readonly Role[];
  /**
   * The permissions a user must hold to enter this route.
   *
   * `permissions={["a", "b"]}` means "ANY of a, b" — the same semantics as
   * the old `require_role(a, b)` on the backend.
   *
   * WHY THIS REPLACES `roles`: a role slug is tenant-defined, so the set of
   * things a role may do lives in the DATABASE (`role_permissions`), not in
   * this app's source. The server resolves it per request
   * (`GET /auth/me/permissions` mirrors `require_permission`), so the SPA
   * asks the server rather than carrying its own copy of the policy.
   *
   * THE RESOLUTION ORDER for a tenant route:
   *
   *   1. `platformOnly`  → the platform branch (superadmin session only).
   *   2. `allowPlatform` → the dual-family branch.
   *   3. `permissions` present → the permission check.
   *   4. `roles` present → the role check (the mock-mode fallback).
   *
   * A route declaring BOTH `permissions` and `roles` uses `permissions` —
   * it is the server-resolved answer and it is final.
   */
  permissions?: readonly string[];
  /**
   * Require a **superadmin** session rather than a tenant one.
   *
   * The platform admin console (`/admin/*`) is guarded by the superadmin
   * token family, not the tenant one — the backend issues separate tokens
   * and resolves them against separate tables
   * (`app/core/deps.py:49-83,109-183`). A tenant `admin` must NOT be able
   * into the platform console on the strength of a tenant token.
   *
   * When this is set, the guard consults the superadmin session and ignores
   * the tenant session entirely.
   */
  platformOnly?: boolean;
  /**
   * DUAL-FAMILY: admit EITHER a tenant session OR a platform session.
   *
   * Some routes are served by BOTH token families. `/admin/users` is the
   * canonical example: the backend guards it with
   * `require_admin_or_superadmin` (writes) and
   * `require_authenticated_or_superadmin` (reads)
   * (`backend/app/core/deps.py:256-330`), which accept a tenant `access`
   * token whose role is `admin` OR a superadmin `superadmin_access` token.
   * The API client agrees — the page resolves the family from the session
   * that serves it (`useTokenFamily()`) and passes it down explicitly — so
   * the page works under either family. It must NOT pick "whichever token
   * is in storage": the backend's `require_admin_or_superadmin` returns
   * early for a platform principal and SKIPS the tenant `admin` role check,
   * so a superadmin token would hand a laboratory admin platform authority
   * over their own writes.
   *
   * The page was nevertheless behind `platformOnly`, which consults ONLY the
   * superadmin session. A laboratory `admin` therefore got
   * `<Redirect to="/superadmin" />` — a login screen they have no
   * credentials for. That is the bug this prop fixes.
   *
   * TWO DIFFERENT ROLE LISTS, because the families have disjoint
   * vocabularies:
   *
   *   - `roles`      → checked against `user.role`          (TENANT side)
   *   - this prop   → checked against `superadminUser.role` (PLATFORM side)
   *
   * Passing `true` admits any platform role; passing a list narrows it to
   * those platform roles. The tenant check is unchanged and still fires
   * first for a tenant session.
   *
   * It also lifts the tenant branch's platform→console redirect (see
   * `PLATFORM_SESSION_TENANT_ROUTE_REDIRECT` below): a superadmin with no
   * tenant session is ADMITTED here, because the route can serve them.
   */
  allowPlatform?: boolean | readonly PlatformRole[];
  children: ReactNode;
}

/** Where an authenticated-but-wrong-role user lands. */
const ROLE_DENIED_REDIRECT = "/dashboard";
const ANONYMOUS_REDIRECT = "/login";
/** Where an unauthenticated platform visitor lands. */
const ANONYMOUS_PLATFORM_REDIRECT = "/superadmin";
/**
 * Where a platform-session holder lands when they touch a TENANT route.
 *
 * The platform console is the superadmin's home. A tenant route cannot serve
 * them — the tenant pages present the TENANT token, and a superadmin does not
 * have one — so they are sent back to the console instead of being bounced to
 * the tenant login screen, where they have no credentials to use.
 */
const PLATFORM_SESSION_TENANT_ROUTE_REDIRECT = "/admin";

/**
 * Narrow a `Role` to a `PlatformRole`.
 *
 * `AuthUser.role` is typed as the full `Role` union because the same model
 * carries both tenant and platform identities. A platform session can only
 * ever carry a platform role, so this check is always true in practice — but
 * making it a real runtime test means a malformed payload is denied rather
 * than admitted by a cast.
 */
function isPlatformRole(role: Role): role is PlatformRole {
  return (PLATFORM_ROLES as readonly Role[]).includes(role);
}

export function ProtectedRoute({
  roles,
  permissions,
  platformOnly = false,
  allowPlatform,
  children,
}: ProtectedRouteProps) {
  const {
    isAuthenticated,
    isLoading,
    user,
    isSuperadminAuthenticated,
    isSuperadminLoading,
    superadminUser,
  } = useAuth();

  // The server-resolved permission set — the guard's authority for a
  // tenant route.
  //
  // It is read UNCONDITIONALLY (hooks cannot be conditional). For a
  // platform-only route the answer is irrelevant: the platform branch
  // below never consults it, and `usePermissions` short-circuits a
  // platform session to "everything" anyway.
  const perms = usePermissions();

  /**
   * Whether the signed-in user may enter a TENANT route.
   *
   * `permissions` wins when present — it is the server-resolved answer and
   * it is final. `roles` is the mock-mode fallback for a route that has
   * not been migrated yet.
   */
  const tenantAccessGranted = (): boolean => {
    if (permissions && permissions.length > 0) {
      return perms.hasAny(...permissions);
    }
    if (roles) {
      return roles.includes(user?.role as Role);
    }
    return true;
  };

  // ── The two platform props are MUTUALLY EXCLUSIVE ──────────────────────
  //
  // `platformOnly` means "consult the superadmin session ONLY". `allowPlatform`
  // means "admit EITHER family". They describe opposite admission policies, and
  // the dual branch below runs FIRST — so a route declaring both would be
  // silently served as a DUAL-FAMILY route, and the `platformOnly` intent
  // would be lost with no warning.
  //
  // This is a programming error, not a runtime condition, so it is a hard
  // failure in development. In production it degrades to the dual branch (the
  // more permissive one) rather than throwing inside a render — a thrown
  // error here would blank the page, and the route is still served correctly
  // by the dual family.
  if (allowPlatform && platformOnly) {
    if (import.meta.env.DEV) {
      throw new Error(
        "ProtectedRoute: `platformOnly` and `allowPlatform` are mutually " +
          "exclusive. `platformOnly` = superadmin session only; " +
          "`allowPlatform` = either family. Declare one.",
      );
    }
  }

  // ── Dual-family guard ─────────────────────────────────────────────────
  // A route served by BOTH token families. The tenant session is tried
  // FIRST, because it is the one that can actually serve a TENANT page
  // (the tenant pages present the tenant token). A superadmin who ALSO
  // holds a tenant session therefore keeps working in the lab.
  //
  // Unlike the plain tenant branch below, a platform-only session is NOT
  // bounced to `/admin`: this route can serve it, and the API client
  // presents the superadmin token for it.
  if (allowPlatform) {
    // Bootstrap in flight — render NOTHING. See the `pending` note in
    // `AuthContext` for why a navigation issued right after the login
    // resolves can land before the provider has re-rendered, and why
    // rendering nothing (rather than redirecting on a stale value) is the
    // fix.
    if (isLoading || isSuperadminLoading) return null;

    // 1. A tenant session, if there is one, governs the route.
    //
    //    The test is `isAuthenticated` ALONE, not `isAuthenticated && user`,
    //    so a tenant session can never fall through to the platform branch
    //    below. That removes the "which family won" ambiguity entirely:
    //    the presence of a tenant session is decisive.
    //
    //    `user` is non-null whenever `isAuthenticated` is true — the provider
    //    derives both from the same `AuthState`, so there is no state in
    //    which one is set and the other is not. TypeScript cannot express
    //    that correlation across two separate booleans, so the check below
    //    is a runtime guard rather than a type assertion.
    if (isAuthenticated) {
      if (!user) return <Redirect to={ANONYMOUS_REDIRECT} />;
      if (!tenantAccessGranted()) {
        return <Redirect to={ROLE_DENIED_REDIRECT} />;
      }
      return <>{children}</>;
    }

    // 2. Otherwise, a platform session may serve it.
    if (isSuperadminAuthenticated && superadminUser) {
      const platformRoles =
        allowPlatform === true ? PLATFORM_ROLES : allowPlatform;
      // `AuthUser.role` is typed as the full `Role` union, so it must be
      // NARROWED to a `PlatformRole` before it can be matched against the
      // platform list. The narrowing is a real runtime check: a role
      // outside the platform vocabulary (a tenant role, which a platform
      // session can never legitimately carry) falls through to the
      // denial below rather than being admitted by a cast.
      if (!isPlatformRole(superadminUser.role)) {
        return <Redirect to={ROLE_DENIED_REDIRECT} />;
      }
      if (!platformRoles.includes(superadminUser.role)) {
        return <Redirect to={ROLE_DENIED_REDIRECT} />;
      }
      return <>{children}</>;
    }

    // 3. Neither family → the login screen. A dual-family route has no
    //    platform console to fall back to, and `/superadmin` would be a
    //    dead end for a visitor who came here to sign in as a lab user.
    return <Redirect to={ANONYMOUS_REDIRECT} />;
  }

  // ── Platform guard ────────────────────────────────────────────────────
  // A separate branch because the superadmin session is a separate identity:
  // it has its own token family, its own storage, and its own restore path.
  if (platformOnly) {
    // Bootstrap in flight — render NOTHING. See the `pending` note in
    // `AuthContext` for why a navigation issued right after the login
    // resolves can land before the provider has re-rendered, and why
    // rendering nothing (rather than redirecting on a stale value) is the
    // fix.
    if (isSuperadminLoading) return null;

    if (!isSuperadminAuthenticated || !superadminUser) {
      return <Redirect to={ANONYMOUS_PLATFORM_REDIRECT} />;
    }
    // The platform branch checks the PLATFORM role vocabulary, not the
    // tenant permission set: `permissions` describes what a TENANT role
    // may do, and the platform console is a different surface with its own
    // token family. `roles` here is the platform role list.
    if (roles && !roles.includes(superadminUser.role)) {
      return <Redirect to={ROLE_DENIED_REDIRECT} />;
    }
    return <>{children}</>;
  }

  // 1. Bootstrap in flight — render nothing rather than flash /login at a
  //    user who is, in fact, still logged in.
  //
  // `isLoading` covers BOTH the initial bootstrap and an in-flight sign-in.
  // The sign-in case matters just as much — see the `pending` note in
  // `AuthContext` for why a navigation issued right after the login resolves
  // can render this guard with a stale `isAuthenticated: false` and bounce
  // the user straight back to /login.
  //
  // BOTH loading flags are consulted. The tenant branch must know whether a
  // PLATFORM session exists before it decides to send the visitor to `/login`:
  // a superadmin who typed a tenant URL has no tenant credentials, so `/login`
  // is a dead end for them — the platform console is where they belong.
  // Deciding on `isLoading` alone would bounce them to a login page they
  // cannot use, and would do so *before* the platform bootstrap had even
  // resolved — a redirect on a stale value is exactly the race the `pending`
  // flags exist to prevent.
  if (isLoading || isSuperadminLoading) return null;

  // 2. A PLATFORM session on a TENANT route → the platform console. NEVER
  //    `/login`: the superadmin has no tenant credentials, so the tenant login
  //    screen is a dead end for them.
  //
  //    NOTE THE `!isAuthenticated` GUARD: this branch fires ONLY when there
  //    is NO tenant session. When BOTH sessions exist the TENANT session
  //    governs — it is the one that can actually serve the tenant route (the
  //    tenant pages present the tenant token), so the superadmin keeps
  //    working in the lab app they are also signed into. Only a visitor whose
  //    ONLY session is a platform session is sent to the console.
  //
  //    THIS IS THE SAME PRECEDENCE as `App.tsx`'s root redirect
  //    (`rootRedirectTarget`) and as `useTokenFamily.ts` — the tenant session
  //    wins whenever both exist. The root route used to invert it, which sent
  //    a laboratory user holding a stale platform token into the console;
  //    the wording here is deliberately explicit so the three cannot drift
  //    apart again.
  //
  //    NOT REACHED BY A DUAL-FAMILY ROUTE — the `allowPlatform` branch above
  //    returns first, because such a route can serve a platform session.
  if (isSuperadminAuthenticated && superadminUser && !isAuthenticated) {
    return <Redirect to={PLATFORM_SESSION_TENANT_ROUTE_REDIRECT} />;
  }

  // 3. No authenticated identity — send them to the login page.
  if (!isAuthenticated || !user) {
    return <Redirect to={ANONYMOUS_REDIRECT} />;
  }

  // 4. Authenticated, but this route is restricted and they do not hold the
  //    required permission (or, for a not-yet-migrated route, their role is
  //    not listed).
  if (!tenantAccessGranted()) {
    return <Redirect to={ROLE_DENIED_REDIRECT} />;
  }

  return <>{children}</>;
}