import {
  ShieldCheck,
  Users,
  FlaskConical,
  Briefcase,
  Calculator,
  ClipboardList,
} from "lucide-react";

/**
 * Roles that superadmin can enable/disable.
 *
 * `superadmin` is intentionally excluded — it must always remain enabled so
 * the platform can be re-configured.
 *
 * `ToggleableRole` is now an open-ended `string` because the Roles admin
 * page lets a superadmin **create new role slugs at runtime** (see
 * `useRoleAdmin` + `glims_custom_roles_v1`). The 6 fixed entries below
 * are the seed — runtime roles are appended via `useRoleRegistry`.
 */
export type ToggleableRole = string;

/** A role entry — the source of truth for the roles admin page. */
export interface RoleEntry {
  /** The slug, also the map key. Immutable once created. */
  slug: string;
  labelEn: string;
  labelAr: string;
  descriptionEn: string;
  descriptionAr: string;
  /**
   * lucide icon component name — JSON-serializable so the entry can be
   * persisted to localStorage. Resolved to a component via
   * `useRoleRegistry.ICON_PICKER`.
   */
  iconName: string;
  /**
   * Does this role administer the laboratory? (ADR 0011 D4.)
   *
   * A FLAG, not a permission — it is a property of the role itself, not a
   * grantable capability. At most ONE role may hold it, and the backend
   * rejects a second with a 409. The last-admin guard follows this flag,
   * so a CUSTOM admin role is protected exactly like the built-in
   * `admin` — which the old slug comparison could not see.
   */
  isTenantAdmin?: boolean;
  /**
   * Is this role an EXTERNAL portal user, scoped to its own client?
   * (ADR 0011 D3.)
   *
   * Also a flag: the row-scoping branch is a role PROPERTY, so it is not
   * grantable per-user.
   */
  isPortalUser?: boolean;
  /**
   * Where a user holding this role lands after login.
   *
   * `null`/absent means "use the SPA's default for the role" — see
   * `presentation/lib/roleRedirects.ts`.
   */
  landingRoute?: string | null;
}

// Seed entries — the 6 fixed roles the build ships with. These are
// NEVER persisted to localStorage; they are always loaded from this
// module. Only admin-created roles go to `glims_custom_roles_v1`.
const SEED_REGISTRY: RoleEntry[] = [
  {
    slug: "admin",
    labelEn: "System Admin",
    labelAr: "مدير النظام",
    descriptionEn: "Full access to tenants, billing, accounting and SaaS admin.",
    descriptionAr: "وصول كامل للمستأجرين والفوترة والمحاسبة وإدارة النظام.",
    iconName: "ShieldCheck",
    // The ONE tenant-admin role. The backend rejects a second role with
    // this flag (409), which is what keeps the last-admin invariant sound.
    isTenantAdmin: true,
    isPortalUser: false,
    landingRoute: "/dashboard",
  },
  {
    slug: "lab_manager",
    labelEn: "Lab Manager",
    labelAr: "مدير المختبر",
    descriptionEn: "Manages samples, workflows, clients, reports, specifications.",
    descriptionAr: "يدير العينات وسير العمل والعملاء والتقارير والمواصفات.",
    iconName: "ClipboardList",
    isTenantAdmin: false,
    isPortalUser: false,
    landingRoute: "/dashboard",
  },
  {
    slug: "analyst",
    labelEn: "Analyst",
    labelAr: "محلل",
    descriptionEn: "Executes tests, reviews samples, publishes results.",
    descriptionAr: "ينفذ الاختبارات ويراجع العينات وينشر النتائج.",
    iconName: "FlaskConical",
    isTenantAdmin: false,
    isPortalUser: false,
    landingRoute: "/dashboard",
  },
  {
    slug: "reviewer",
    labelEn: "Reviewer",
    labelAr: "مراجع",
    descriptionEn: "Reviews and approves technical results before release.",
    descriptionAr: "يراجع النتائج الفنية ويعتمدها قبل الإصدار.",
    iconName: "ClipboardList",
    isTenantAdmin: false,
    isPortalUser: false,
    landingRoute: "/dashboard",
  },
  {
    slug: "client",
    labelEn: "Client",
    labelAr: "عميل",
    descriptionEn: "Customer portal — view samples, reports, invoices.",
    descriptionAr: "بوابة العميل — عرض العينات والتقارير والفواتير.",
    iconName: "Briefcase",
    // An EXTERNAL portal user: scoped to its own client.
    isTenantAdmin: false,
    isPortalUser: true,
    landingRoute: "/client-portal",
  },
  {
    slug: "accountant",
    labelEn: "Accountant",
    labelAr: "محاسب",
    descriptionEn: "Manages invoices, journals, ledgers, financial reports.",
    descriptionAr: "يدير الفواتير والقيود اليومية والأستاذ والتقارير المالية.",
    iconName: "Calculator",
    isTenantAdmin: false,
    isPortalUser: false,
    landingRoute: "/accounting/dashboard",
  },
  {
    slug: "receptionist",
    labelEn: "Receptionist",
    labelAr: "موظف استقبال",
    descriptionEn: "Receives samples, registers clients, manages inventory.",
    descriptionAr: "يستقبل العينات ويسجل العملاء ويدير المخزون.",
    iconName: "Users",
    isTenantAdmin: false,
    isPortalUser: false,
    landingRoute: "/samples/receiving",
  },
];

/**
 * Slugs the build ships with — used by `useRoleAdmin` to forbid new
 * roles from colliding with the 7 fixed ones. `superadmin` is not in
 * here because it's a separate, non-toggleable role.
 *
 * `reviewer` was added with ADR 0010: it was already a role in the
 * backend's `UserRole` enum, so the mock registry and the backend
 * registry must both know about it.
 */
export const FIXED_ROLE_SLUGS = [
  "admin",
  "lab_manager",
  "analyst",
  "reviewer",
  "client",
  "accountant",
  "receptionist",
] as const;

type FixedRoleSlug = (typeof FIXED_ROLE_SLUGS)[number];

/**
 * Live registry. `useRoleRegistry` is the only writer — it merges the
 * 6 seeds with custom roles from `glims_custom_roles_v1` on every
 * `loadFromStorage()`. Read via `getRoleEntry(slug)`.
 */
export const ROLE_REGISTRY: Map<string, RoleEntry> = new Map(
  SEED_REGISTRY.map((e) => [e.slug, e]),
);

/** Slug → entry, or `undefined` if the slug is unknown. */
export function getRoleEntry(slug: string): RoleEntry | undefined {
  return ROLE_REGISTRY.get(slug);
}

/** All roles in display order (seeds first, then custom — see useRoleRegistry). */
export const ALL_TOGGLEABLE_ROLES: string[] = Array.from(ROLE_REGISTRY.keys());

/** Re-export the icons for the icon-picker (matches `iconName` strings). */
export { ShieldCheck, Users, FlaskConical, Briefcase, Calculator, ClipboardList };
