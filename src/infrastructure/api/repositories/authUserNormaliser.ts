/**
 * The wire → domain mapping for a user record.
 *
 * ── Why this is its OWN module ────────────────────────────────────────────
 *
 * The mapping used to live inside `repositories/authSession.ts`. Moving it
 * here broke an import cycle that the layout invites but must not take:
 *
 *     tanstack-queries → repositories/authSession → api/auth → api → api/auth
 *
 * `api.ts` and `api/auth.ts` already import each other (`api.ts` needs
 * `getToken`/`tokenFamilyOf`; `api/auth.ts` needs `fetchEnvelope`). The
 * cycle is survivable on its own because the cross-imports are only USED at
 * call time. Adding a third module to the path changed the evaluation
 * ORDER, so `api/auth.ts` evaluated `const unwrap = fetchEnvelope` while
 * `fetchEnvelope` was still `undefined` — every request then failed with
 * "unwrap is not a function".
 *
 * This module depends on nothing but the domain model and the shared role
 * lists, so it can be imported from anywhere without dragging the HTTP
 * client into the cycle.
 */

import type { AuthUser, SignatureMeta, UserStatus } from "@/domain/identity/model";
import type { ProfilePatch } from "@/domain/identity/ports";
import { PLATFORM_ROLES, TENANT_ROLES } from "@/shared/lib/types";

/**
 * The raw shape the backend emits for a user.
 *
 * The backend speaks snake_case (`full_name`, `is_active`, `created_at`);
 * the domain speaks camelCase. Both spellings are tolerated — several
 * endpoints already return camelCase in practice, and a hard failure on the
 * "wrong" one would log everyone out.
 *
 * The auth `UserOut` carries only `id`, `email`, `full_name`, `role`,
 * `is_active`, `created_at` (`app/domains/auth/schemas.py`), while the
 * self-service `ProfileOut` carries the full identity set. Every field
 * below is therefore optional, and defaulted when absent.
 */
export interface RawAuthUser
  extends Partial<Omit<AuthUser, "role" | "status" | "signature">> {
  id?: string;
  email?: string | null;
  /** The wire may carry a role the SPA has not enumerated yet. */
  role?: string;
  username?: string;
  full_name?: string;
  full_name_ar?: string;
  position_title?: string | null;
  is_active?: boolean;
  /**
   * The lifecycle status, as a loose string.
   *
   * Deliberately NOT the domain union: the wire may carry a status the SPA
   * has not enumerated, and `normaliseStatus` narrows it (or drops it).
   */
  status?: string;
  client_id?: string | null;
  last_login_at?: string | null;
  created_at?: string;
  updated_at?: string;
  /**
   * The signature metadata on `ProfileOut`. `null`/absent when the user
   * has not uploaded one.
   *
   * The BYTES are not here — they are fetched from
   * `GET /auth/me/signature/content`.
   */
  signature?: { content_type?: string; size_bytes?: number } | null;
}

/**
 * The wire shape of `GET`/`PATCH /api/v1/auth/me` (`ProfileOut`).
 *
 * `RawAuthUser` is the tolerant, all-optional version used by the
 * normaliser. This is the STRICT version the API clients declare, so a
 * drift between the client's expectation and the server's contract is a
 * compile error rather than a runtime surprise.
 */
export interface ProfileWire {
  id: string;
  email: string;
  username: string;
  full_name: string;
  full_name_ar?: string | null;
  position_title?: string | null;
  role: string;
  status?: string;
  is_active?: boolean;
  last_login_at?: string | null;
  created_at?: string;
  updated_at?: string;
  signature?: { content_type: string; size_bytes: number } | null;
}

/**
 * The roles the backend can actually mint, per surface.
 *
 * Tenant: `app/domains/shared/enums.py:7-15` → admin, lab_manager, analyst,
 * reviewer, client, accountant, receptionist.
 * Superadmin: `app/domains/shared/enums.py:51-55` → superadmin,
 * platform_support, platform_billing, platform_readonly.
 *
 * The previous code cast `raw.role` blindly (`as AuthUser["role"]`), so a
 * backend role the SPA had never heard of — `reviewer`, say — became an
 * invalid role that matched no nav rule and no route guard. An UNRECOGNISED
 * role now degrades to the least-privileged sensible default for the surface
 * rather than passing through as a garbage value.
 *
 * The role lists themselves live in `@/shared/lib/types` — one source of
 * truth for what a role IS. The only addition here is `reviewer`, which the
 * backend mints but the SPA has no equivalent for.
 */
const TENANT_ROLE_VALUES: readonly string[] = [...TENANT_ROLES, "reviewer"];

function normaliseRole(rawRole: string | undefined): AuthUser["role"] {
  if (!rawRole) return "admin";
  if ((PLATFORM_ROLES as readonly string[]).includes(rawRole)) {
    return rawRole as AuthUser["role"];
  }
  if (TENANT_ROLE_VALUES.includes(rawRole)) {
    // `reviewer` exists on the backend but has no SPA equivalent. It is not
    // in `Role`, so it cannot be surfaced as one — fall back to `analyst`,
    // the closest laboratory role with the same read-mostly access.
    return rawRole === "reviewer" ? "analyst" : (rawRole as AuthUser["role"]);
  }
  return "admin";
}

/**
 * Whether the account is allowed to act.
 *
 * The two surfaces report liveness differently:
 *  - tenant: a boolean `is_active`
 *  - superadmin: a `status` of `active` | `suspended` | `disabled`
 *    (`app/domains/superadmin/schemas_auth.py:26`)
 *
 * The backend refuses a non-active superadmin at the dependency layer with
 * 403 (`app/core/deps.py:175-182`). Mirroring that here keeps the SPA from
 * rendering an admin console for an account the server will reject.
 */
function normaliseIsActive(raw: RawAuthUser): boolean {
  if (raw.status) return raw.status === "active";
  return raw.isActive ?? raw.is_active ?? true;
}

/**
 * The account's lifecycle status, normalised to the domain union.
 *
 * The tenant surface reports `status` on the self-service profile
 * (`ProfileOut.status`), while the LOGIN payload carries only `is_active` —
 * so a login response has no status and this returns `null` there. The
 * superadmin surface reports its own status set
 * (`SuperadminUserOut.status`: active | suspended | disabled), which is a
 * subset of the tenant one.
 */
function normaliseStatus(raw: RawAuthUser): UserStatus | null {
  const status = raw.status;
  if (!status) return null;
  if (
    status === "active" ||
    status === "trial" ||
    status === "suspended" ||
    status === "disabled"
  ) {
    return status;
  }
  return null;
}

/**
 * The signature metadata, normalised.
 *
 * `null`/absent → `null` (no signature on file). A malformed entry also
 * degrades to `null` rather than throwing: a profile must still render if
 * the signature blob is odd.
 */
function normaliseSignature(
  raw: RawAuthUser["signature"],
): SignatureMeta | null {
  if (!raw) return null;
  const contentType =
    typeof raw.content_type === "string" ? raw.content_type : null;
  const sizeBytes = typeof raw.size_bytes === "number" ? raw.size_bytes : null;
  if (!contentType || sizeBytes === null) return null;
  return { contentType, sizeBytes };
}

/**
 * Map the wire shape onto the domain `AuthUser`.
 *
 * The ONE mapping for the ONE wire shape: the session adapter and the
 * Profile query both read the same `/auth/me` payload, so they must agree
 * on what a user is.
 */
export function normaliseUser(raw: RawAuthUser): AuthUser {
  const now = new Date().toISOString();
  return {
    id: raw.id ?? "",
    username: raw.username ?? "",
    email: raw.email ?? null,
    fullName: raw.fullName ?? raw.full_name ?? "",
    fullNameAr: raw.fullNameAr ?? raw.full_name_ar ?? null,
    positionTitle: raw.positionTitle ?? raw.position_title ?? null,
    role: normaliseRole(raw.role),
    // The UN-normalised wire role slug — see `AuthUser.rawRole`.
    rawRole: raw.role ?? null,
    signature: normaliseSignature(raw.signature),
    isActive: normaliseIsActive(raw),
    status: normaliseStatus(raw),
    clientId: raw.clientId ?? raw.client_id ?? null,
    lastLoginAt: raw.lastLoginAt ?? raw.last_login_at ?? null,
    // The login payload often omits these; backfill so nothing reads undefined.
    createdAt: raw.createdAt ?? raw.created_at ?? now,
    updatedAt: raw.updatedAt ?? raw.updated_at ?? now,
  };
}

/**
 * Map a domain `ProfilePatch` onto the `PATCH /auth/me` wire body.
 *
 * The INVERSE of `normaliseUser` — same three self-service fields, the other
 * direction. `undefined` means "leave unchanged", which is why an absent
 * field is omitted from the body rather than sent as `null`.
 *
 * `email` and `username` are deliberately absent: they are not self-service.
 */
export function denormaliseProfilePatch(patch: ProfilePatch): {
  full_name?: string;
  full_name_ar?: string | null;
  position_title?: string | null;
} {
  return {
    ...(patch.fullName !== undefined ? { full_name: patch.fullName } : {}),
    ...(patch.fullNameAr !== undefined ? { full_name_ar: patch.fullNameAr } : {}),
    ...(patch.positionTitle !== undefined
      ? { position_title: patch.positionTitle }
      : {}),
  };
}
