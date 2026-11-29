/**
 * The "Prepared by" stamp for a client request — the signed-in user.
 *
 * ── What it resolves ──────────────────────────────────────────────────────
 *
 *   NAME     → the session user's display name.
 *   POSITION → the admin-managed "Position Title" when it exists, and the
 *              role's display label otherwise.
 *
 * ── Why the position falls back to the role label ─────────────────────────
 *
 * The admin-managed `positionTitle` ("Front Desk Receptionist") only exists
 * on the DIRECTORY user record. It is `null` in API mode today — the backend
 * has no `position_title` column — and it is not part of the `AuthUser` shape
 * the auth endpoints return at all. The role display label ("Receptionist") is
 * always resolvable, from the API role registry or the local seed registry, so
 * it is the floor the value never goes below.
 *
 * The API lookup is kept in the chain even though it currently returns
 * `null`: it costs one disabled query and lights the real title up with no
 * frontend change the day the backend ships the column.
 *
 * ── Why the name is the SESSION user's name ───────────────────────────────
 *
 * `AuthUser` carries the display name (`fullName` + optional `fullNameAr`),
 * not the directory record. So the name comes from the session and the
 * position comes from the directory — the two are resolved independently.
 */
import { useMemo } from "react";

import { isApiEnabled } from "@/infrastructure/api/api";
import { useUser } from "@/infrastructure/api/tanstack-queries";
import { mockUsers } from "@/infrastructure/mock/data/users";
import { useRoleLabelRecord } from "@/presentation/hooks/useRoleLabels";
import { useTokenFamily } from "@/presentation/hooks/useTokenFamily";
import { useAuth } from "@/presentation/providers/AuthContext";

export interface PreparedBy {
  /** Display name of the signed-in user. Empty until the session restores. */
  name: string;
  /** Position title, or the role's display label. Empty until it resolves. */
  position: string;
}

export function usePreparedBy(isRtl: boolean): PreparedBy {
  const { user } = useAuth();
  const family = useTokenFamily();

  // The directory record — API mode only. `useUser` is disabled in mock mode
  // and while the id is unknown, so this costs nothing in the default mode.
  const userQuery = useUser(isApiEnabled() ? (user?.id ?? null) : null, family);

  // The role's display label — always resolvable (API registry → mock
  // registry → raw slug), so it is the floor for the position value.
  const roleLabel = useRoleLabelRecord(user?.role ?? "");

  return useMemo(() => {
    if (!user) return { name: "", position: "" };

    // The Arabic name when the app is Arabic AND the record has one; the
    // English name otherwise — the same rule as `RoleAvatar.tsx:33`.
    const name =
      (isRtl && user.fullNameAr ? user.fullNameAr : user.fullName) ||
      user.username;

    // The admin-managed Position Title wins; the role label is the fallback.
    //
    // In API mode the title comes from the directory record
    // (`GET /admin/users/:id`) — the backend has no `position_title` column
    // yet, so it is currently always null. In mock mode it comes from the
    // seeded directory, which is what makes the title visible today.
    const mockPositionTitle = isApiEnabled()
      ? null
      : (mockUsers.find((u) => u.id === user.id)?.positionTitle ?? null);

    const position =
      userQuery.data?.positionTitle?.trim() ||
      mockPositionTitle?.trim() ||
      (isRtl ? roleLabel.labelAr : roleLabel.labelEn);

    return { name, position };
  }, [
    user,
    isRtl,
    userQuery.data?.positionTitle,
    roleLabel.labelEn,
    roleLabel.labelAr,
  ]);
}
