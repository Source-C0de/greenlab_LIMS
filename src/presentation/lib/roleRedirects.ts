/**
 * Where each role lands after a successful login.
 *
 * WHY THIS IS SHARED: the tenant login page and the OTP-verification page
 * both need the same role→route mapping. They previously carried two
 * byte-identical copies of this table, which meant every new role had to be
 * added in two places — and a role added to only one of them logged the user
 * into the app and then dumped them on the default route.
 *
 * Lives under `presentation/` because it is a navigation concern, not a
 * domain rule: the domain knows what a role IS, not which screen it opens.
 */

import type { Role } from "@/presentation/providers/AppContext";

/**
 * The roles this table knows about.
 *
 * The `Role` type was WIDENED to `PlatformRole | (string & {})` (ADR 0011)
 * because a tenant admin can create a role slug at runtime. A
 * `Record<Role, string>` over that widened type is effectively a
 * `Record<string, string>` — the exhaustiveness check that made this table
 * valuable is GONE the moment `Role` widens.
 *
 * So the table splits in three:
 *
 *  1. `KNOWN_ROLE_REDIRECT` — the roles the SPA ships a constant for. Still
 *     typed, still exhaustive, still compile-checked. A new built-in role
 *     added here is a compile error until its route is chosen.
 *  2. `DEFAULT_LANDING_ROUTE` — the fallback for anything unknown.
 *  3. the SERVER's `roles.landing_route` — for a custom role, which the
 *     admin configures in the Roles page.
 */
type KnownRole =
  | "superadmin"
  | "platform_support"
  | "platform_billing"
  | "platform_readonly"
  | "admin"
  | "lab_manager"
  | "analyst"
  | "reviewer"
  | "receptionist"
  | "accountant"
  | "client";

const KNOWN_ROLE_REDIRECT: Record<KnownRole, string> = {
  superadmin:         "/admin",
  platform_support:   "/admin",
  platform_billing:   "/admin",
  platform_readonly:  "/admin",
  admin:              "/dashboard",
  lab_manager:        "/dashboard",
  analyst:            "/dashboard",
  reviewer:           "/dashboard",
  receptionist:       "/samples/receiving",
  accountant:         "/accounting/dashboard",
  client:             "/client-portal",
};

/**
 * Where a role lands when nothing more specific applies.
 *
 * A CUSTOM role that has no server-configured `landing_route` lands here.
 * `/dashboard` is the safe choice: it is the one route every role that has
 * operational access can reach, and it is where the seeded `admin` lands.
 */
export const DEFAULT_LANDING_ROUTE = "/dashboard";

/**
 * The route a role lands on.
 *
 * `landingRoute` is the SERVER's `roles.landing_route` — the value an admin
 * configured for a custom role. It wins when present, because the admin's
 * choice is more specific than any constant the SPA ships.
 */
export function redirectForRole(
  role: Role,
  landingRoute?: string | null,
): string {
  if (landingRoute) return landingRoute;
  return KNOWN_ROLE_REDIRECT[role as KnownRole] ?? DEFAULT_LANDING_ROUTE;
}
