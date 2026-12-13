/**
 * The lab-side staff directory — the people a test can be assigned to.
 *
 * WHY THIS EXISTS
 * ---------------
 * The "Add Test" and "Assign Analyst" dialogs used to import
 * `mockAnalysts` — a hardcoded six-row fixture
 * (`infrastructure/mock/data/analysts.ts`). In API mode the picker still
 * showed that fixture: people who may not exist on this tenant, and never
 * the real lab staff the backend has. This hook replaces it.
 *
 * WHERE THE DATA COMES FROM
 * -------------------------
 * There is no `UserRepository` port yet (`domain/identity/README.md` lists
 * it as unimplemented), so this hook reads the API client directly, exactly
 * as `pages/admin/users.tsx` does. When a port lands, this is the single
 * call site to move.
 *
 * API mode — `GET /api/v1/lab-staff`, ONE request:
 *
 *   - ── WHY NOT `GET /admin/users` ──────────────────────────────────────
 *     This hook used to read the USER DIRECTORY, three times — once per
 *     role (`analyst`, `lab_manager`, `reviewer`), because the directory
 *     endpoint takes a SINGLE `role` slug and does an exact match.
 *
 *     The directory is guarded by `users.directory.write`, which only
 *     `admin` holds — deliberately, because it exposes PERSONAL DATA
 *     (emails, usernames, names, position titles, last logins). So a
 *     `lab_manager` — the person who actually assigns the work — got
 *     **403 on all three queries**, and the "Assign technician" picker
 *     rendered EMPTY.
 *
 *     The old docstring here claimed the READ guard was
 *     `get_current_user_or_superadmin` ("any signed-in tenant user may
 *     populate the picker"). That was TRUE when written and is FALSE
 *     now: the backend tightened the guard and this hook was never
 *     updated to match. The stale comment is why the drift went
 *     unnoticed for so long.
 *
 *     `/lab-staff` is the narrow replacement: the same people, a THIN
 *     projection (id, name, Arabic name, position title, role), guarded
 *     by `tests.write` — "you may list the people you may assign work
 *     to". The full directory stays exactly as strict as it was.
 *
 *   - One request instead of three, because `/lab-staff` filters on a SET
 *     of lab roles rather than one exact slug.
 *   - The response is the enveloped `{data, meta}` shape; the list is NOT
 *     paginated, so it is unwrapped with `unwrapData`.
 *
 * ── THE EMAIL IS GONE ───────────────────────────────────────────────────
 *
 * The projection carries no `email` — it is personal data, and the
 * directory route that exposes it is admin-only. The picker disambiguates
 * two same-named people by their POSITION TITLE and role, which it
 * already rendered on the line above the email. `Analyst.email` stays in
 * the type (the search filter reads it, harmlessly matching nothing) but
 * it is `""` in API mode.
 *
 * Mock mode — `mockAnalysts`. It is kept as the mock source rather than
 * `mockUsers`, because `mockUsers` holds only ONE analyst and using it
 * would shrink the mock picker from six rows to one.
 *
 * LANGUAGE
 * --------
 * The hook is language-agnostic: it returns the role SLUG and the raw
 * `positionTitle`. The bilingual subtitle is derived in the component,
 * because `useRoleLabels()` resolves against the app language and would
 * otherwise make the memo language-dependent.
 */
import { useMemo } from "react";

import { isApiEnabled } from "@/infrastructure/api/api";
import { useLabStaff } from "@/infrastructure/api/tanstack-queries";
import { mockAnalysts } from "@/infrastructure/mock/data";
import { useTokenFamily } from "@/presentation/hooks/useTokenFamily";

export interface Analyst {
  /** `users.id` — a UUID in API mode, an `A0xx` id in the mock corpus. */
  id: string;
  /** `users.full_name`. */
  name: string;
  /** `users.full_name_ar` — empty when the user has no Arabic name. */
  nameAr: string;
  /**
   * `users.email` — EMPTY in API mode.
   *
   * The `/lab-staff` projection deliberately omits the email (personal
   * data), so two people who share a name are told apart by their
   * position title and role instead.
   */
  email: string;
  /** The role slug (`analyst` | `lab_manager` | `reviewer`). */
  role: string;
  /**
   * The admin's free-text job designation, when they set one.
   * `null` means "fall back to the role label".
   */
  positionTitle: string | null;
}

export interface UseAnalystsResult {
  analysts: readonly Analyst[];
  isLoading: boolean;
  /** A message when the directory could not be read, else `null`. */
  error: string | null;
  refresh: () => void;
}

export function useAnalysts(): UseAnalystsResult {
  const api = isApiEnabled();
  const family = useTokenFamily();

  const staffQuery = useLabStaff(family);

  const isLoading = api ? staffQuery.isLoading : false;

  // A failed directory request leaves the list EMPTY rather than throwing —
  // the picker still renders and shows its empty state.
  const failed = api && staffQuery.isError ? staffQuery : undefined;
  const error = failed
    ? failed.error instanceof Error
      ? failed.error.message
      : "Could not load the staff directory"
    : null;

  const analysts = useMemo<readonly Analyst[]>(() => {
    if (!api) {
      return mockAnalysts.map((a) => ({
        id: a.id,
        name: a.name,
        nameAr: a.nameAr,
        email: a.email,
        role: "analyst",
        // The mock corpus has no `positionTitle`; its `specialization` is
        // the only place that information lives, so it is carried on the
        // role slot the component falls back to.
        positionTitle: a.specialization ?? null,
      }));
    }

    const merged = staffQuery.data ?? [];
    const byId = new Map<string, Analyst>();
    for (const staff of merged) {
      if (byId.has(staff.id)) continue;
      byId.set(staff.id, {
        id: staff.id,
        name: staff.fullName,
        nameAr: staff.fullNameAr ?? "",
        // The projection carries NO email — it is personal data, and the
        // directory route that exposes it is admin-only. The picker
        // disambiguates same-named staff by position title + role.
        email: "",
        role: staff.role,
        positionTitle: staff.positionTitle ?? null,
      });
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [api, staffQuery.data]);

  const refresh = useMemo(
    () => () => {
      void staffQuery.refetch();
    },
    [staffQuery.refetch]
  );

  return { analysts, isLoading, error, refresh };
}
