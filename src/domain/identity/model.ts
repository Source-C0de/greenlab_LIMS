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
 * Metadata for a user's signature image — never the bytes.
 *
 * The BYTES are fetched separately from `GET /auth/me/signature/content`,
 * which is Bearer-authenticated and therefore cannot be a bare `<img src>`
 * on the client.
 */
export interface SignatureMeta {
  readonly contentType: string;
  readonly sizeBytes: number;
}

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
  /**
   * Free-text job designation — the same value is shown in EN and AR.
   *
   * Deliberately NOT a bilingual pair: it is a job title, not a name, and
   * the backend stores one column (`users.position_title`).
   */
  readonly positionTitle?: string | null;
  readonly role: Role;
  /**
   * The UN-normalised wire role slug.
   *
   * `normaliseRole` no longer rewrites a recognised slug, but an EMPTY
   * slug still falls back to `"admin"` — so a gate that must distinguish
   * "is this literally the admin role" should read THIS, not the
   * normalised `role`.
   *
   * @deprecated Since the `Role` widening (ADR 0011), `role` IS the wire
   * slug. Kept for the one consumer that still reads it while the
   * signature gate migrates to a permission check.
   */
  readonly rawRole?: string | null;
  /**
   * Where this user lands after login — the server's `roles.landing_route`
   * for their role.
   *
   * `null`/absent means "the role has no configured landing route", and the
   * SPA falls back to its own constant table (`presentation/lib/
   * roleRedirects.ts`). This is what lets a CUSTOM role open on the screen
   * its admin chose, with no frontend change.
   */
  readonly landingRoute?: string | null;
  /**
   * The user's signature image metadata. `null` when none is on file.
   */
  readonly signature?: SignatureMeta | null;
  readonly isActive: boolean;
  /**
   * The account's lifecycle status — `active` | `trial` | `suspended` |
   * `disabled`.
   *
   * The backend stores it on `users.status` and exposes it on the
   * self-service profile (`ProfileOut`). It is distinct from `isActive`:
   * `isActive` is the boolean gate the auth dependency enforces, while
   * `status` also carries `trial`, which is a legitimate active state.
   */
  readonly status?: UserStatus | null;
  /** Set for `client`-role accounts; links to `domain/client`. */
  readonly clientId?: string | null;
  readonly lastLoginAt?: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}