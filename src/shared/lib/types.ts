// =========================================================================
// Cross-cutting primitive types.
//
// These live in `shared/` rather than in `presentation/providers/AppContext`
// because non-presentation layers need them: `infrastructure/api/auth.ts` and
// `infrastructure/mock/data/{samples,users}.ts` all reference `Role`.
//
// A *type* is not presentation logic — it has no runtime behaviour and no
// React dependency, so it belongs in the layer everyone can import from.
// `AppContext.tsx` re-exports these for convenience, so existing
// `import type { Role } from "@/presentation/providers/AppContext"` call sites
// keep working.
// =========================================================================

/**
 * The roles the app gates navigation and permissions on.
 *
 * The first four are the **superadmin platform roles**, mirroring the
 * backend's `SuperadminRole` enum (`app/domains/shared/enums.py:51-55`).
 * They describe what a platform operator may do and are NOT interchangeable
 * with the tenant roles below — a `platform_billing` operator is not a
 * laboratory `accountant`, and must not inherit that operator's menu.
 *
 * `superadmin` is the full-power platform role; the other three are scoped
 * variants.
 */
export type PlatformRole =
  | "superadmin"
  | "platform_support"
  | "platform_billing"
  | "platform_readonly";

/**
 * The tenant-side laboratory roles.
 *
 * NOT an exhaustive list — the backend mints any slug a tenant admin creates
 * at runtime (`POST /admin/roles`, ADR 0010), so the SPA must be able to
 * NAME a role it has never heard of. This union is therefore only the set of
 * roles the SPA ships a CONSTANT for; `Role` is wider (see below).
 */
type TenantRole =
  | "admin"
  | "lab_manager"
  | "analyst"
  | "reviewer"
  | "client"
  | "accountant"
  | "receptionist";

/**
 * The role of the signed-in user.
 *
 * WIDENED from a closed union (ADR 0010 §6 kept it closed; that decision is
 * now superseded by ADR 0011). A tenant admin can create a role slug at
 * runtime, so the type must accept any slug the role registry holds.
 *
 * `(string & {})` — not plain `string` — preserves editor autocomplete for the
 * known literals while accepting any string. A plain `string` would collapse
 * the union and `PLATFORM_ROLES` would no longer be distinguishable from an
 * arbitrary slug.
 *
 * THE CONSEQUENCE: a `Record<Role, string>` is now effectively a
 * `Record<string, string>` — the exhaustiveness check that made such tables
 * valuable is GONE. Tables that need it split into an exhaustive map over the
 * KNOWN roles plus a fallback (see `presentation/lib/roleRedirects.ts`).
 */
export type Role = PlatformRole | (string & {});

export const PLATFORM_ROLES: readonly PlatformRole[] = [
  "superadmin",
  "platform_support",
  "platform_billing",
  "platform_readonly",
];

/**
 * The tenant roles the SPA ships a constant for.
 *
 * This is a DISPLAY-HINT list — the roles the role-picker shows, and the
 * ones the app has a bespoke screen for. It is NEVER an authorisation list:
 * a role created at runtime is legitimate and holds whatever permissions the
 * server resolves for it (`GET /auth/me/permissions`).
 *
 * `reviewer` was MISSING here while the backend has it
 * (`app/domains/shared/enums.py:7-15`) — the SPA normalised it to `analyst`.
 * It is now listed, and the normaliser no longer rewrites it.
 */
export const TENANT_ROLES: readonly string[] = [
  "admin",
  "lab_manager",
  "analyst",
  "reviewer",
  "client",
  "accountant",
  "receptionist",
];

export type Language = "en" | "ar";
export type Theme = "light" | "dark";