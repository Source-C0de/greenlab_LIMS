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
 * API mode — `GET /api/v1/admin/users`, THREE separate requests:
 *
 *   - The endpoint takes a SINGLE `role` slug (`role: str | None`), and the
 *     service does an exact `User.role == slug` match
 *     (`backend/app/domains/users/service_admin.py:158-164`). Repeating the
 *     parameter silently filters on the LAST value, so one request per role
 *     is the only way to ask for three roles at once.
 *   - `page_size` is capped at 100 (`le=100`), so 100 is requested rather
 *     than the default 25 — a lab is not truncated.
 *   - The READ guard is `get_current_user_or_superadmin`, so any signed-in
 *     tenant user may populate the picker. No admin role is needed, which
 *     matters: an analyst is the one assigning the work.
 *   - The response is the legacy flat `Paginated` shape, which the existing
 *     `unwrapPage` in `usersApi.ts` already handles.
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
import { useUsers } from "@/infrastructure/api/tanstack-queries";
import { mockAnalysts } from "@/infrastructure/mock/data";
import { useTokenFamily } from "@/presentation/hooks/useTokenFamily";

/** The roles that may be assigned lab work. */
const LAB_ROLES = ["analyst", "lab_manager", "reviewer"] as const;

export interface Analyst {
  /** `users.id` — a UUID in API mode, an `A0xx` id in the mock corpus. */
  id: string;
  /** `users.full_name`. */
  name: string;
  /** `users.full_name_ar` — empty when the user has no Arabic name. */
  nameAr: string;
  /** `users.email` — two people can share a name; the email disambiguates. */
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

  const analystQuery = useUsers(
    { role: LAB_ROLES[0], pageSize: 100 },
    family
  );
  const managerQuery = useUsers(
    { role: LAB_ROLES[1], pageSize: 100 },
    family
  );
  const reviewerQuery = useUsers(
    { role: LAB_ROLES[2], pageSize: 100 },
    family
  );

  const queries = [analystQuery, managerQuery, reviewerQuery];

  const isLoading = api ? queries.some((q) => q.isLoading) : false;

  // A failed directory request leaves the list EMPTY rather than throwing —
  // the picker still renders and shows its empty state.
  const failed = api ? queries.find((q) => q.isError) : undefined;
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

    const merged = queries.flatMap((q) => q.data?.items ?? []);
    const byId = new Map<string, Analyst>();
    for (const user of merged) {
      if (byId.has(user.id)) continue;
      byId.set(user.id, {
        id: user.id,
        name: user.fullName,
        nameAr: user.fullNameAr ?? "",
        email: user.email,
        role: user.role,
        positionTitle: user.positionTitle ?? null,
      });
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
    // `queries` is a fresh array each render, so depend on the three
    // payloads instead — they are the only things that can change the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    api,
    analystQuery.data,
    managerQuery.data,
    reviewerQuery.data,
  ]);

  const refresh = useMemo(
    () => () => {
      queries.forEach((q) => void q.refetch());
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [analystQuery.refetch, managerQuery.refetch, reviewerQuery.refetch]
  );

  return { analysts, isLoading, error, refresh };
}
