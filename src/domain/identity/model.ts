/**
 * Identity & access domain model.
 *
 * The current implementation joins FOUR separate tables ad-hoc at every read
 * site (`menuPermissions`, `rolePermissions`, `role-menu-permissions`,
 * `user-menu-overrides`), which is how per-role menu visibility drifts.
 *
 * KNOWN ISSUE, recorded not fixed: `menuPermissions.ts` imports `lucide-react`
 * icon components into what should be pure permission DATA. Icons are a
 * presentation concern and belong in `presentation/`. Migrating the registry
 * is Phase 6 work.
 */
import type { Role } from "@/shared/lib/types";

export type UserStatus = "active" | "trial" | "suspended" | "disabled";

/**
 * The authenticated principal, as the SPA sees it after login.
 *
 * This is the ONLY shape the backend returns from the auth endpoints: a
 * `fullName` + optional `fullNameAr`, an `isActive` flag, and no directory
 * fields. The admin-managed user record is a separate concept that the
 * `/admin/users` screens build from the mock/API user tables directly.
 */
export interface AuthUser {
  readonly id: string;
  readonly username: string;
  readonly email?: string | null;
  /** Display name. Arabic display name is optional — many records omit it. */
  readonly fullName: string;
  readonly fullNameAr?: string | null;
  readonly role: Role;
  readonly isActive: boolean;
  /** Set for `client`-role accounts; links to `domain/client`. */
  readonly clientId?: string | null;
  readonly lastLoginAt?: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}