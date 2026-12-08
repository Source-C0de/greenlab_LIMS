import { useMemo } from "react";
import { useRoleRegistry } from "@/presentation/hooks/useRoleRegistry";
import { useRolePermissions } from "@/presentation/hooks/useRolePermissions";
import { useRoleMenuMatrix } from "@/presentation/hooks/useRoleMenuMatrix";
import { DEFAULT_CUSTOM_ROLE_KEYS } from "@/infrastructure/mock/data/role-menu-permissions";
import {
  FIXED_ROLE_SLUGS,
  type RoleEntry,
} from "@/infrastructure/mock/data/rolePermissions";

/** Slug validation: snake_case, [a-z0-9_]{2,32}. */
export const SLUG_PATTERN = /^[a-z][a-z0-9_]{1,31}$/;

/** Errors returned by `useRoleAdmin().validateCreate()`. */
export type CreateRoleError =
  | "slug-required"
  | "slug-invalid"
  | "slug-collision-fixed"
  | "slug-collision-existing"
  | "label-required"
  | "label-ar-required"
  | "description-required"
  | "description-ar-required"
  | "icon-required";

interface CreateRoleInput {
  slug: string;
  labelEn: string;
  labelAr: string;
  descriptionEn: string;
  descriptionAr: string;
  iconName: string;
  /**
   * The two role FLAGS (ADR 0011 D3/D4) and the landing route.
   *
   * Optional so the existing callers (which predate the flags) keep
   * compiling; a role created without them is neither a tenant admin nor
   * a portal user.
   */
  isTenantAdmin?: boolean;
  isPortalUser?: boolean;
  landingRoute?: string | null;
}

/**
 * Top-level admin operations for roles: create a custom role,
 * archive (soft-disable), hard-delete. Wraps the lower-level hooks
 * (`useRoleRegistry`, `useRolePermissions`, `useRoleMenuMatrix`).
 *
 * The 6 fixed roles can be archived (the `isActive` flip on
 * `useRolePermissions`) but cannot be hard-deleted and cannot be
 * edited back into a different slug — their slugs are immutable.
 */
export function useRoleAdmin() {
  const registry = useRoleRegistry();
  const rolePerms = useRolePermissions();
  const matrix = useRoleMenuMatrix();

  /*
    The three stores' write counters — the invalidation signal for
    everything derived from them. See `useLocalStore`'s `getVersion`.

    Reading them HERE (rather than inside the memo) is what makes this
    hook re-render on a write; the memo below then recomputes.
  */
  const registryVersion = registry.getVersion();
  const rolePermsVersion = rolePerms.getVersion();
  const matrixVersion = matrix.getVersion();

  function isFixed(slug: string): boolean {
    return (FIXED_ROLE_SLUGS as readonly string[]).includes(slug);
  }

  /**
   * Static validation — does not throw. Returns the first error, or
   * `null` if the input passes. Used by the Add Role form for live
   * validation.
   */
  function validateCreate(input: CreateRoleInput): CreateRoleError | null {
    const slug = input.slug.trim();
    if (slug.length === 0) return "slug-required";
    if (!SLUG_PATTERN.test(slug)) return "slug-invalid";
    if ((FIXED_ROLE_SLUGS as readonly string[]).includes(slug))
      return "slug-collision-fixed";
    if (registry.getMeta(slug)) return "slug-collision-existing";
    if (input.labelEn.trim().length < 2) return "label-required";
    if (input.labelAr.trim().length < 2) return "label-ar-required";
    if (input.descriptionEn.trim().length < 4) return "description-required";
    if (input.descriptionAr.trim().length < 4) return "description-ar-required";
    if (!input.iconName) return "icon-required";
    return null;
  }

  /**
   * Validate and persist a new custom role. Returns the created entry
   * on success, or throws an `Error` whose `.message` is one of the
   * `CreateRoleError` codes.
   */
  function create(input: CreateRoleInput): RoleEntry {
    const err = validateCreate(input);
    if (err) throw new Error(err);
    const entry: RoleEntry = {
      slug: input.slug.trim(),
      labelEn: input.labelEn.trim(),
      labelAr: input.labelAr.trim(),
      descriptionEn: input.descriptionEn.trim(),
      descriptionAr: input.descriptionAr.trim(),
      iconName: input.iconName,
      isTenantAdmin: input.isTenantAdmin ?? false,
      isPortalUser: input.isPortalUser ?? false,
      landingRoute: input.landingRoute ?? null,
    };
    registry.addRole(entry);
    rolePerms.addRole(entry.slug, true);
    // Seed the new role with the laboratory-operations set rather than an
    // empty one. An empty set would leave the role with a blank sidebar
    // and no way to discover which menu keys exist, so it would look
    // broken until a superadmin opened "Assign Menus" for it.
    matrix.setRole(entry.slug, [...DEFAULT_CUSTOM_ROLE_KEYS]);
    return entry;
  }

  /**
   * Archive a role (flip isActive). Works for both fixed and custom
   * roles — they all hide from the login role-picker and the role
   * switcher when archived.
   */
  function archive(slug: string): void {
    if (rolePerms.isEnabled(slug)) rolePerms.toggle(slug);
  }

  /** Restore an archived role. */
  function restore(slug: string): void {
    if (!rolePerms.isEnabled(slug)) rolePerms.toggle(slug);
  }

  /**
   * Hard-delete a custom role. Throws if `slug` is one of the 6
   * fixed roles — they can only be archived.
   */
  function hardDelete(slug: string): void {
    if (isFixed(slug)) {
      throw new Error("cannot-delete-fixed-role");
    }
    registry.deleteRole(slug);
    rolePerms.removeRole(slug);
    matrix.resetRole(slug);
  }

  /*
    The API object is rebuilt when one of the three stores changes.

    Its methods close over the module-level state of the stores, so they
    never need to change — but the DERIVED values they return (`list`,
    `isArchived`) do. So the memo depends on the write counters, not on
    the API identities: the API identities never change, and depending on
    them would freeze the derived values forever.

    The counters are read into local variables above so the dependency
    array is a list of primitives.
  */
  return useMemo(
    () => ({
      /** Validate without throwing — for live form feedback. */
      validateCreate,

      /** Create a custom role. Throws `CreateRoleError` on failure. */
      create,

      /** Archive (isActive = false). Reversible via `restore`. */
      archive,

      /** Restore (isActive = true). */
      restore,

      /** Hard-delete a custom role. Throws on fixed-role slugs. */
      hardDelete,

      /** True if slug is one of the 6 fixed toggleable roles. */
      isFixed,

      /** All roles (seeds first, then custom). */
      list: (): RoleEntry[] => {
        // Re-derive from registry so labels/icons reflect edits too.
        return registry
          .listAll()
          .map((m) => ({
            slug: m.slug,
            labelEn: m.labelEn,
            labelAr: m.labelAr,
            descriptionEn: m.descriptionEn,
            descriptionAr: m.descriptionAr,
            iconName: m.iconName,
            isTenantAdmin: m.isTenantAdmin,
            isPortalUser: m.isPortalUser,
            landingRoute: m.landingRoute,
          }));
      },

      /** Whether a role is currently archived. */
      isArchived: (slug: string): boolean => !rolePerms.isEnabled(slug),
    }),
    // The counters are the invalidation signal; the API identities are
    // stable by construction and would freeze the memo if they were the
    // only deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [registry, rolePerms, matrix, registryVersion, rolePermsVersion, matrixVersion],
  );
}