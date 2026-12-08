/**
 * `GET /auth/me/permissions` — the signed-in user's RESOLVED permission set.
 *
 * ── Why this client exists ────────────────────────────────────────────────
 * A role used to be a NAME, not a capability set. The SPA decided access
 * from the role slug alone — `ProtectedRoute roles={["admin","lab_manager"]}`
 * and the sidebar's hardcoded `roles[]` arrays — so a role created at
 * runtime (`POST /admin/roles`) matched NO rule and the SPA treated it as
 * nothing at all.
 *
 * The backend now owns the permission matrix (`role_permissions`) and
 * resolves it per request (`require_permission`). This endpoint is the
 * client-side mirror of that decision: the SAME resolver, the SAME data.
 *
 * ── Why it mirrors `myMenusApi.ts` exactly ─────────────────────────────────
 * `GET /auth/me/menus` (ADR 0009) established the contract: the server
 * resolves the whole precedence chain and returns a flat, already-decided
 * list. The client does not re-implement the rules — it consumes the
 * answer. This endpoint is that contract applied to ACCESS rather than
 * APPEARANCE:
 *
 *  - `get_effective_menus`  → "which links may this role render?"
 *  - `get_my_permissions`    → "which calls may this role make?"
 *
 * ── Token family ──────────────────────────────────────────────────────────
 * This route is guarded by `get_current_user`, which accepts ONLY the tenant
 * `access` token (`backend/app/core/deps.py`). `apiFetch` already defaults
 * to the tenant token when no explicit token is supplied, so this client
 * deliberately passes none — presenting the superadmin token here would
 * trade one "Wrong token type" 401 for another.
 */

import { apiFetch } from "@/infrastructure/api/api";
import { unwrapData, type SuccessEnvelope } from "@/infrastructure/api/response";

/**
 * The shape the backend actually sends (snake_case is not used here — the
 * permission keys and the role slug are already snake-safe identifiers).
 */
interface RawMyPermissions {
  role: string;
  permissions: string[];
  version: string;
}

export interface MyPermissions {
  /** The role the resolution was made for. */
  role: string;
  /** The resolved permission keys, sorted by key. */
  permissions: string[];
  /**
   * A change token over the resolved set (`sha256:…`).
   *
   * It changes exactly when the resolved set changes and is identical for
   * two identical reads, so the client can detect staleness without diffing
   * the payload. Mirrors `EffectiveMenus.version`.
   */
  version: string;
}

/** GET /auth/me/permissions — the current user's resolved permission set. */
export async function getMyPermissions(): Promise<MyPermissions> {
  const env = await apiFetch<SuccessEnvelope<RawMyPermissions>>(
    "/auth/me/permissions",
  );
  const raw = unwrapData(env);
  return {
    role: raw.role,
    permissions: raw.permissions,
    version: raw.version,
  };
}
