import { useEffect, useMemo, useRef, useState } from "react";
import { useAppContext } from "@/presentation/providers/AppContext";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/shared/ui/card";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Checkbox } from "@/shared/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { Pencil, Archive, Plus, Trash2, ListChecks, ShieldPlus } from "lucide-react";
import { toast } from "sonner";
import { useRoleMenuMatrix } from "@/presentation/hooks/useRoleMenuMatrix";
import { useRolePermissionMatrix } from "@/presentation/hooks/useRolePermissionMatrix";
import { useRoleAdmin, SLUG_PATTERN, type CreateRoleError } from "@/presentation/hooks/useRoleAdmin";
import { RolePermissionsDialog } from "@/presentation/components/features/admin/RolePermissionsDialog";
import {
  useRoleRegistry,
  ICON_PICKER,
} from "@/presentation/hooks/useRoleRegistry";
import { type ToggleableRole } from "@/infrastructure/mock/data/rolePermissions";
import { isApiEnabled } from "@/infrastructure/api/api";
import type { TokenFamily } from "@/infrastructure/api/auth";
import {
  useRoles,
  useUpdateRole,
  useSetRoleStatus,
  useCreateRole,
  useDeleteRole,
  usePutRoleMenuPermissions,
  useRoleMenuPermissionsApi,
} from "@/infrastructure/api/tanstack-queries";
import { describeApiError } from "@/infrastructure/api/errors";
import type { Role as ApiRole, RoleIconName } from "@/infrastructure/api/clients/rolesApi";
import {
  MENU_GROUP_LABELS,
  type MenuGroup,
} from "@/infrastructure/mock/data/menuPermissions";
import { useMenuCatalogue } from "@/presentation/hooks/useMenuCatalogue";
import { groupCatalogueByParent } from "@/presentation/lib/navCatalogue";
import type { MenuCatalogueEntry } from "@/infrastructure/api/clients/menuCatalogueApi";

/**
 * One node of the "Assign Menus" tree.
 *
 * A node is a catalogue entry plus its children. The nesting is what makes
 * the independence legible: "Samples List" and "Sample Receiving" are shown
 * UNDER "Samples", so an admin can see that ticking one does not have to
 * mean ticking the other.
 */
interface MenuKeyNode {
  key: string;
  entry: MenuCatalogueEntry;
  children: MenuKeyNode[];
}

interface EditForm {
  labelEn: string;
  labelAr: string;
  descriptionEn: string;
  descriptionAr: string;
  iconName: string;
  /**
   * The two role FLAGS (ADR 0011 D3/D4).
   *
   * They are role PROPERTIES, not grantable capabilities — the row-scoping
   * branch and the last-admin guard both read them off the role itself. So
   * they are edited here, next to the labels, and NOT in the Permissions
   * modal.
   */
  isTenantAdmin: boolean;
  isPortalUser: boolean;
  /**
   * Where a user holding this role lands after login.
   *
   * Empty means "use the SPA's default for the role" (see
   * `presentation/lib/roleRedirects.ts`).
   */
  landingRoute: string;
}

const EMPTY_EDIT: EditForm = {
  labelEn: "",
  labelAr: "",
  descriptionEn: "",
  descriptionAr: "",
  iconName: "ShieldCheck",
  isTenantAdmin: false,
  isPortalUser: false,
  landingRoute: "",
};

/**
 * The empty server role list.
 *
 * Module-level, so it has a STABLE identity: `rolesQuery.data ?? []`
 * would allocate a fresh array on every render, which would change the
 * identity of the `roleList` memo's dependency and defeat the memo
 * entirely.
 */
const EMPTY_ROLES: ApiRole[] = [];

const EMPTY_ADD: EditForm & { slug: string } = {
  slug: "",
  labelEn: "",
  labelAr: "",
  descriptionEn: "",
  descriptionAr: "",
  iconName: "ShieldCheck",
  isTenantAdmin: false,
  isPortalUser: false,
  landingRoute: "",
};

/**
 * The landing routes an admin may pick for a role.
 *
 * The list is the set of routes the SPA actually serves. It is a
 * convenience, not an authorisation list — a route the SPA does not know
 * can still be typed in, because the value is free text.
 */
const LANDING_ROUTE_OPTIONS: readonly { value: string; labelEn: string; labelAr: string }[] = [
  { value: "/dashboard", labelEn: "Dashboard", labelAr: "لوحة القيادة" },
  { value: "/samples", labelEn: "Samples", labelAr: "العينات" },
  { value: "/samples/receiving", labelEn: "Sample Receiving", labelAr: "استقبال العينات" },
  { value: "/clients", labelEn: "Clients", labelAr: "العملاء" },
  { value: "/reports", labelEn: "Reports", labelAr: "التقارير" },
  { value: "/inventory", labelEn: "Inventory", labelAr: "المخزون" },
  { value: "/analytics", labelEn: "Analytics", labelAr: "التحليلات" },
  { value: "/accounting/dashboard", labelEn: "Accounting", labelAr: "المحاسبة" },
  { value: "/invoices", labelEn: "Invoices", labelAr: "الفواتير" },
  { value: "/quotations", labelEn: "Quotations", labelAr: "عروض الأسعار" },
  { value: "/client-portal", labelEn: "Client Portal", labelAr: "بوابة العميل" },
  { value: "/specifications", labelEn: "Specifications", labelAr: "المواصفات" },
  { value: "/approvals", labelEn: "Approvals", labelAr: "الاعتمادات" },
  { value: "/settings", labelEn: "Settings", labelAr: "الإعدادات" },
];

const ERROR_MESSAGES_EN: Record<CreateRoleError, string> = {
  "slug-required": "Slug is required",
  "slug-invalid": "Use snake_case, 2–32 chars, start with a letter",
  "slug-collision-fixed": "This slug is reserved by a built-in role",
  "slug-collision-existing": "A role with this slug already exists",
  "label-required": "Required",
  "label-ar-required": "Required (Arabic)",
  "description-required": "Required",
  "description-ar-required": "Required (Arabic)",
  "icon-required": "Required",
};

const ERROR_MESSAGES_AR: Record<CreateRoleError, string> = {
  "slug-required": "المعرّف مطلوب",
  "slug-invalid": "استخدم snake_case، من 2 إلى 32 حرفًا، يبدأ بحرف",
  "slug-collision-fixed": "هذا المعرّف محجوز لدور مدمج",
  "slug-collision-existing": "يوجد دور بهذا المعرّف بالفعل",
  "label-required": "مطلوب",
  "label-ar-required": "مطلوب (عربي)",
  "description-required": "مطلوب",
  "description-ar-required": "مطلوب (عربي)",
  "icon-required": "مطلوب",
};

export default function RolesAdmin() {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const t = (en: string, ar: string) => (isRtl ? ar : en);

  const api = isApiEnabled();

  // ---------------------------------------------------------------------
  // Data layer.
  // ---------------------------------------------------------------------
  const localMatrix = useRoleMenuMatrix();
  const localPermissionMatrix = useRolePermissionMatrix();
  const localRoleAdmin = useRoleAdmin();
  const localRegistry = useRoleRegistry();
  // ── The token family for this page ──────────────────────────────────────
  //
  // `/admin/roles` is declared `platformOnly` (`App.tsx`), so the SUPERADMIN
  // session is the one that serves it — the guard consults the superadmin
  // session only, and renders the page whenever one exists.
  //
  // So the family here is `"superadmin"` UNCONDITIONALLY. It is NOT
  // `useTokenFamily()`'s result: that hook resolves "the family of the
  // session that authenticated the view", and when a superadmin is ALSO
  // signed into the laboratory app (two independent sessions in two
  // separate storage slots) it would answer "tenant" — which is wrong for
  // this route.
  //
  // Every WRITE below is guarded by `require_superadmin_role` →
  // `get_current_superadmin`, which accepts ONLY a `superadmin_access` token
  // (`backend/app/core/deps.py`). A tenant token gets 401 "Wrong token type".
  // So the tenant family on this route is not merely wrong — it is always a
  // 401, and the symptom would be "the role table renders, but no role can
  // be created, edited, archived or deleted".
  //
  // The READS accept either family (`get_current_user_or_superadmin`), but
  // presenting the superadmin token to them is equally correct: it is the
  // identity that was actually admitted.
  const family: TokenFamily = "superadmin";
  const rolesQuery = useRoles(family);
  const updateMut = useUpdateRole(family);
  const setStatusMut = useSetRoleStatus(family);
  const createMut = useCreateRole(family);
  const deleteMut = useDeleteRole(family);
  const putMatrixMut = usePutRoleMenuPermissions(family);

  /*
    The list of roles to render. In API mode the server is the source of
    truth. In mock mode, the registry's seed + custom list.

    `?? EMPTY_ROLES` — a MODULE-level constant, because `?? []` allocates
    a FRESH array on every render, which would change `apiRoles`' identity
    on every render and defeat the `roleList` memo below.
  */
  const apiRoles: ApiRole[] = rolesQuery.data ?? EMPTY_ROLES;

  /*
    The write counters of the three local stores — the invalidation signal
    for the `roleList` memo. See `useLocalStore`'s `getVersion`.
  */
  const registryVersion = localRegistry.getVersion();
  const matrixVersion = localMatrix.getVersion();
  const permissionMatrixVersion = localPermissionMatrix.getVersion();

  const mockRoleList = useMemo(
    () => localRoleAdmin.list(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [localRoleAdmin, registryVersion, matrixVersion, permissionMatrixVersion],
  );

  // Snapshot of the role being edited (for the If-Match header).
  const [editingUpdatedAt, setEditingUpdatedAt] = useState<string | null>(null);

  // ---------------------------------------------------------------------
  // Resolved view-model — one shape regardless of mode.
  // ---------------------------------------------------------------------
  interface RoleVM {
    slug: string;
    labelEn: string;
    labelAr: string;
    descriptionEn: string;
    descriptionAr: string;
    iconName: string;
    isActive: boolean;
    isCustom: boolean;
    /** Does this role administer the laboratory? (ADR 0011 D4.) */
    isTenantAdmin: boolean;
    /** Is this role an EXTERNAL portal user, scoped to its own client? (D3.) */
    isPortalUser: boolean;
    /** Where a user holding this role lands after login. */
    landingRoute: string | null;
    updatedAt: string;
  }

  /*
    The resolved view-model — MEMOISED, because the page re-renders on
    every keystroke in the Add/Edit dialogs and this rebuilds the whole
    `RoleVM[]` for every role, on every keystroke.
  */
  const roleList: RoleVM[] = useMemo(
    () =>
      api
        ? apiRoles.map((r) => ({
            slug: r.role,
            labelEn: r.labelEn,
            labelAr: r.labelAr,
            descriptionEn: r.descriptionEn,
            descriptionAr: r.descriptionAr,
            iconName: r.iconName,
            isActive: r.isActive,
            isCustom: r.isCustom,
            isTenantAdmin: r.isTenantAdmin,
            isPortalUser: r.isPortalUser,
            landingRoute: r.landingRoute,
            updatedAt: r.updatedAt,
          }))
        : mockRoleList.map((r) => {
            const meta = localRegistry.getMeta(r.slug);
            return {
              slug: r.slug,
              labelEn: r.labelEn,
              labelAr: r.labelAr,
              descriptionEn: r.descriptionEn,
              descriptionAr: r.descriptionAr,
              iconName: r.iconName,
              isActive: !localRoleAdmin.isArchived(r.slug),
              isCustom: !localRoleAdmin.isFixed(r.slug),
              isTenantAdmin: meta?.isTenantAdmin ?? false,
              isPortalUser: meta?.isPortalUser ?? false,
              landingRoute: meta?.landingRoute ?? null,
              // No real updatedAt in mock mode; supply a stable value for parity.
              updatedAt: "mock",
            };
          }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      api,
      apiRoles,
      mockRoleList,
      localRegistry,
      localRoleAdmin,
      registryVersion,
      matrixVersion,
      permissionMatrixVersion,
    ],
  );

  function getRole(slug: string): RoleVM | undefined {
    return roleList.find((r) => r.slug === slug);
  }

  function isFixed(slug: string): boolean {
    if (api) {
      const r = apiRoles.find((x) => x.role === slug);
      return r ? !r.isCustom : false;
    }
    return localRoleAdmin.isFixed(slug);
  }

  function isArchived(slug: string): boolean {
    const r = getRole(slug);
    return r ? !r.isActive : false;
  }

  // ---------------------------------------------------------------------
  // The menu catalogue the "Assign Menus" modal edits.
  //
  // SERVER-OWNED (ADR 0012): in API mode this is the backend's
  // `GET /admin/menu-keys` — so a menu item added on the server appears
  // in this modal with NO frontend change and NO rebuild. That is the
  // whole point of the inversion.
  //
  // In mock mode it is the local `MENU_REGISTRY` mirror — the same 32
  // keys, the same shape.
  //
  // The modal used to render a 10-key ADMIN catalogue instead
  // (`SEED_ADMIN_MENU_KEYS`, since deleted), whose keys only overlapped
  // the sidebar's by 5. Assigning "Accounting" wrote `accounting`, but
  // the sidebar checks `accounting_dashboard` — so most assignments were
  // inert and the user's menu never changed. Both admin screens (this
  // modal and the per-user override matrix) now use the same catalogue.
  // ---------------------------------------------------------------------
  const { entries: catalogueEntries } = useMenuCatalogue(family);

  // The catalogue is a flat list; the modal groups it by `group`.
  const groupOrder = useMemo(() => {
    const seen: string[] = [];
    for (const entry of catalogueEntries) {
      if (!seen.includes(entry.group)) seen.push(entry.group);
    }
    return seen;
  }, [catalogueEntries]);

  // ── The parent/child structure ────────────────────────────────────────
  //
  // The modal shows the catalogue as a NESTED tree, because the nesting is
  // the whole point: an admin grants "Samples List" and "Sample Receiving"
  // independently, and they are children of "Samples". A flat list hid that
  // relationship — the three looked like unrelated checkboxes, so the
  // independence was invisible.
  //
  // `groupCatalogueByParent` owns the rule, so the modal and the sidebar
  // agree on the structure (including the promotion of a child whose parent
  // is absent from the catalogue).
  const menuKeyGroups = useMemo(() => {
    const { roots, childrenOf } = groupCatalogueByParent(catalogueEntries);

    // Index the roots by group so a group keeps its own top-level entries.
    const rootsByGroup = new Map<string, MenuCatalogueEntry[]>();
    for (const root of roots) {
      const bucket = rootsByGroup.get(root.group);
      if (bucket) bucket.push(root);
      else rootsByGroup.set(root.group, [root]);
    }

    const toNode = (entry: MenuCatalogueEntry): MenuKeyNode => ({
      key: entry.key,
      entry,
      children: (childrenOf.get(entry.key) ?? []).map(toNode),
    });

    return groupOrder
      .map((group) => ({
        group,
        labelEn: MENU_GROUP_LABELS[group as MenuGroup]?.en ?? group,
        labelAr: MENU_GROUP_LABELS[group as MenuGroup]?.ar ?? group,
        nodes: (rootsByGroup.get(group) ?? []).map(toNode),
      }))
      .filter((g) => g.nodes.length > 0);
  }, [catalogueEntries, groupOrder]);

  /**
   * Catalogue key → its direct children's keys.
   *
   * Built once from the grouped tree so the bulk parent-tick does not scan
   * every group and node on each toggle.
   */
  const childKeysByKey = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const group of menuKeyGroups) {
      for (const node of group.nodes) {
        map.set(
          node.key,
          node.children.map((c) => c.key),
        );
      }
    }
    return map;
  }, [menuKeyGroups]);

  const menuKeys: string[] = useMemo(
    () =>
      menuKeyGroups.flatMap((g) =>
        g.nodes.flatMap((n) => [n.key, ...n.children.map((c) => c.key)]),
      ),
    [menuKeyGroups],
  );

  // ---------------------------------------------------------------------
  // "Assign Menus" modal — per-role menu assignment.
  //
  // `null` means closed, matching the `editingRole` / `archiveRole` /
  // `deleteRole` pattern used by the other dialogs on this page.
  // ---------------------------------------------------------------------
  const [assignMenusRole, setAssignMenusRole] = useState<ToggleableRole | null>(null);
  // The "Assign Permissions" modal — the role × PERMISSION matrix.
  // A separate state from `assignMenusRole` because the two matrices are
  // independent resources.
  const [assignPermissionsRole, setAssignPermissionsRole] = useState<ToggleableRole | null>(null);
  // Draft = the keys the user has ticked but not yet saved.
  const [draftKeys, setDraftKeys] = useState<Set<string>>(new Set());
  // Set once the user touches a checkbox. A late GET must not clobber
  // their edits — this is the guard for that.
  const hasEditedDraft = useRef(false);
  // Snapshot of the keys at open time, used to revert the optimistic
  // local mirror if the PUT fails. Reverting to a *fresh read* would be
  // a no-op, because by then the store already holds the new value.
  const preSaveKeys = useRef<string[]>([]);

  // API mode: the server is authoritative for this role's cells. Passing
  // `null` when the modal is closed keeps the query disabled, so no
  // wasted request.
  const permissionsQuery = useRoleMenuPermissionsApi(
    api ? assignMenusRole : null,
    family,
  );

  // ---------------------------------------------------------------------
  // Dialog state.
  // ---------------------------------------------------------------------
  const [editingRole, setEditingRole] = useState<ToggleableRole | null>(null);
  const [editForm, setEditForm] = useState<EditForm>(EMPTY_EDIT);
  const [editErrors, setEditErrors] = useState<Partial<Record<keyof EditForm, string>>>({});

  const [archiveRole, setArchiveRole] = useState<ToggleableRole | null>(null);
  const [archiveConfirm, setArchiveConfirm] = useState("");

  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState(EMPTY_ADD);
  const [addError, setAddError] = useState<CreateRoleError | null>(null);
  const [addSlugTouched, setAddSlugTouched] = useState(false);

  const [deleteRole, setDeleteRole] = useState<ToggleableRole | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState("");

  // ---------------------------------------------------------------------
  // Handlers.
  // ---------------------------------------------------------------------

  function openEdit(role: ToggleableRole) {
    const meta = getRole(role);
    if (!meta) return;
    setEditingRole(role);
    setEditForm({
      labelEn: meta.labelEn,
      labelAr: meta.labelAr,
      descriptionEn: meta.descriptionEn,
      descriptionAr: meta.descriptionAr,
      iconName: meta.iconName,
      isTenantAdmin: meta.isTenantAdmin,
      isPortalUser: meta.isPortalUser,
      landingRoute: meta.landingRoute ?? "",
    });
    setEditingUpdatedAt(meta.updatedAt);
    setEditErrors({});
  }

  function closeEdit() {
    setEditingRole(null);
    setEditForm(EMPTY_EDIT);
    setEditingUpdatedAt(null);
    setEditErrors({});
  }

  function validateEdit(form: EditForm): Partial<Record<keyof EditForm, string>> {
    const errs: Partial<Record<keyof EditForm, string>> = {};
    if (form.labelEn.trim().length < 2) errs.labelEn = "Required";
    if (form.labelAr.trim().length < 2) errs.labelAr = "Required";
    if (form.descriptionEn.trim().length < 4) errs.descriptionEn = "Required";
    if (form.descriptionAr.trim().length < 4) errs.descriptionAr = "Required";
    if (!ICON_PICKER.some((i) => i.name === form.iconName)) errs.iconName = "Invalid icon";
    return errs;
  }

  function handleEditSave() {
    if (!editingRole) return;
    const errs = validateEdit(editForm);
    if (Object.keys(errs).length > 0) {
      setEditErrors(errs);
      return;
    }
    if (api) {
      updateMut.mutate(
        {
          slug: editingRole,
          body: {
            labelEn: editForm.labelEn,
            labelAr: editForm.labelAr,
            descriptionEn: editForm.descriptionEn,
            descriptionAr: editForm.descriptionAr,
            iconName: editForm.iconName as RoleIconName,
            // The flags and the landing route are role METADATA — they ride
            // on the same PATCH as the labels.
            isTenantAdmin: editForm.isTenantAdmin,
            isPortalUser: editForm.isPortalUser,
            landingRoute: editForm.landingRoute.trim() || null,
          },
          updatedAt: editingUpdatedAt ?? undefined,
        },
        {
          onSuccess: () => {
            toast.success(t("Role updated", "تم تحديث الدور"));
            closeEdit();
          },
          onError: (e) => {
            const m = describeApiError(e, isRtl ? "ar" : "en");
            toast.error(isRtl ? m.ar : m.en);
          },
        },
      );
    } else {
      localRegistry.updateMeta(editingRole, {
        ...editForm,
        landingRoute: editForm.landingRoute.trim() || null,
      });
      toast.success(t("Role updated", "تم تحديث الدور"));
      closeEdit();
    }
  }

  function openArchive(role: ToggleableRole) {
    setArchiveRole(role);
    setArchiveConfirm("");
  }

  function closeArchive() {
    setArchiveRole(null);
    setArchiveConfirm("");
  }

  function handleArchiveConfirm() {
    if (!archiveRole) return;
    const meta = getRole(archiveRole);
    if (!meta) return;
    const expected = isRtl ? meta.labelAr : meta.labelEn;
    if (archiveConfirm.trim() !== expected) return;
    if (api) {
      setStatusMut.mutate(
        { slug: archiveRole, body: { isActive: false } },
        {
          onSuccess: () => {
            toast.success(t("Role archived", "تم أرشفة الدور") + `: ${expected}`);
            closeArchive();
          },
          onError: (e) => {
            const m = describeApiError(e, isRtl ? "ar" : "en");
            toast.error(isRtl ? m.ar : m.en);
          },
        },
      );
    } else {
      localRoleAdmin.archive(archiveRole);
      toast.success(t("Role archived", "تم أرشفة الدور") + `: ${expected}`);
      closeArchive();
    }
  }

  function handleRestore(role: ToggleableRole) {
    const meta = getRole(role);
    if (!meta) return;
    const label = isRtl ? meta.labelAr : meta.labelEn;
    if (api) {
      setStatusMut.mutate(
        { slug: role, body: { isActive: true } },
        {
          onSuccess: () => {
            toast.success(t("Role restored", "تمت استعادة الدور") + `: ${label}`);
          },
          onError: (e) => {
            const m = describeApiError(e, isRtl ? "ar" : "en");
            toast.error(isRtl ? m.ar : m.en);
          },
        },
      );
    } else {
      localRoleAdmin.restore(role);
      toast.success(t("Role restored", "تمت استعادة الدور") + `: ${label}`);
    }
  }

  // --- Add Role handlers ---
  function openAdd() {
    setAddForm(EMPTY_ADD);
    setAddError(null);
    setAddSlugTouched(false);
    setAddOpen(true);
  }

  function closeAdd() {
    setAddOpen(false);
    setAddForm(EMPTY_ADD);
    setAddError(null);
    setAddSlugTouched(false);
  }

  function liveSlugError(slug: string): CreateRoleError | null {
    if (slug.length === 0) return null;
    if (!SLUG_PATTERN.test(slug)) return "slug-invalid";
    if (getRole(slug)) return "slug-collision-existing";
    return null;
  }

  function handleAddSubmit() {
    setAddSlugTouched(true);
    const err = localRoleAdmin.validateCreate(addForm);
    if (err) {
      setAddError(err);
      return;
    }
    if (api) {
      createMut.mutate(
        {
          slug: addForm.slug,
          labelEn: addForm.labelEn,
          labelAr: addForm.labelAr,
          descriptionEn: addForm.descriptionEn,
          descriptionAr: addForm.descriptionAr,
          iconName: addForm.iconName as RoleIconName,
          // A brand-new role is NOT a tenant admin and NOT a portal user
          // unless the admin says so on this form. The backend enforces
          // the "at most one tenant admin" rule with a 409.
          isTenantAdmin: addForm.isTenantAdmin,
          isPortalUser: addForm.isPortalUser,
          landingRoute: addForm.landingRoute.trim() || null,
        },
        {
          onSuccess: (row) => {
            const label = isRtl ? row.labelAr : row.labelEn;
            toast.success(t("Role created", "تم إنشاء الدور") + `: ${label}`);
            closeAdd();
          },
          onError: (e) => {
            const m = describeApiError(e, isRtl ? "ar" : "en");
            // Translate known spec codes to the form's typed errors when
            // possible so the live validation UX is consistent.
            const code = (e as { body?: { error?: { code?: string } } })?.body?.error?.code;
            if (code === "slug_reserved") setAddError("slug-collision-fixed");
            else if (code === "duplicate_slug") setAddError("slug-collision-existing");
            else if (code === "validation") {
              // Backend says the body failed validation; the local form
              // validator should have caught it, so we just toast the
              // server message and keep the form open.
              setAddError(null);
              toast.error(isRtl ? m.ar : m.en);
            } else {
              setAddError(null);
              toast.error(isRtl ? m.ar : m.en);
            }
          },
        },
      );
    } else {
      try {
        const created = localRoleAdmin.create(addForm);
        const createdMeta = localRegistry.getMeta(created.slug);
        const label = createdMeta
          ? isRtl
            ? createdMeta.labelAr
            : createdMeta.labelEn
          : created.slug;
        toast.success(t("Role created", "تم إنشاء الدور") + `: ${label}`);
        closeAdd();
      } catch (e) {
        const msg = e instanceof Error ? e.message : "unknown";
        setAddError(msg as CreateRoleError);
      }
    }
  }

  // --- Delete handlers (custom roles only) ---
  function openDelete(role: ToggleableRole) {
    setDeleteRole(role);
    setDeleteConfirm("");
  }

  function closeDelete() {
    setDeleteRole(null);
    setDeleteConfirm("");
  }

  function handleDeleteConfirm() {
    if (!deleteRole) return;
    if (isFixed(deleteRole)) return;
    const meta = getRole(deleteRole);
    if (!meta) return;
    const expected = isRtl ? meta.labelAr : meta.labelEn;
    if (deleteConfirm.trim() !== expected) return;
    const slug = deleteRole;
    if (api) {
      deleteMut.mutate(slug, {
        onSuccess: () => {
          toast.success(t("Role deleted", "تم حذف الدور") + `: ${expected}`);
          closeDelete();
        },
        onError: (e) => {
          const m = describeApiError(e, isRtl ? "ar" : "en");
          toast.error(isRtl ? m.ar : m.en);
        },
      });
    } else {
      try {
        localRoleAdmin.hardDelete(slug);
        toast.success(t("Role deleted", "تم حذف الدور") + `: ${expected}`);
        closeDelete();
      } catch {
        toast.error(t("Could not delete role", "تعذّر حذف الدور"));
      }
    }
  }

  // --- Assign Menus handlers (per-role menu assignment) ---
  //
  // The server contract is FULL REPLACE — `PUT` takes the complete
  // `cells[]`, not a per-key delta — so the modal holds a draft set and
  // only writes on Save. In mock mode there is no server, so the draft is
  // written straight into the local matrix store.

  function openAssignMenus(role: ToggleableRole) {
    // Seed the draft from whichever source is authoritative in this mode:
    // the local store in mock, the GET response (arriving shortly) in API.
    const seeded = localMatrix.getRoleKeys(role);
    preSaveKeys.current = seeded;
    hasEditedDraft.current = false;
    setDraftKeys(new Set(seeded));
    setAssignMenusRole(role);
  }

  function closeAssignMenus() {
    setAssignMenusRole(null);
    setDraftKeys(new Set());
    hasEditedDraft.current = false;
  }

  /**
   * Toggle one key in the draft.
   *
   * ── The rules ──────────────────────────────────────────────────────────
   *
   *  1. Ticking a PARENT ticks its children too. That is a BULK action the
   *     admin explicitly performed on that parent — "give me all of
   *     Samples" — and the resulting flat set is exactly what the admin
   *     sees ticked, so the saved data never contradicts the screen.
   *
   *  2. Unticking a PARENT unticks its children too, for the same reason:
   *     the parent is the bulk control, and leaving the children on would
   *     show a group that looks half-on after the admin switched it off.
   *
   *  3. Ticking a CHILD does NOT tick the parent. The parent then shows as
   *     INDETERMINATE: "Samples" is partly granted.
   *
   *     This is the case the whole feature exists for — granting "Sample
   *     Receiving" without granting the Samples List page. Auto-ticking the
   *     parent would silently grant the very thing the admin is trying to
   *     withhold, and the saved matrix would contain a key the admin never
   *     chose.
   *
   *  4. Unticking a CHILD unticks only that child. The parent keeps its
   *     own state, so a sub-item can be withdrawn while the rest of the
   *     group stays.
   */
  function toggleDraft(key: string) {
    hasEditedDraft.current = true;
    setDraftKeys((prev) => {
      const next = new Set(prev);
      const children = childKeysOf(key);
      if (next.has(key)) {
        next.delete(key);
        // The parent is the bulk control: switching it off switches the
        // children off with it.
        for (const child of children) next.delete(child);
        return next;
      }
      next.add(key);
      for (const child of children) next.add(child);
      return next;
    });
  }

  /**
   * The catalogue children of a key — the keys a bulk parent-tick brings
   * along. Direct children only; the catalogue is two levels deep.
   *
   * Read from a `Map` built once alongside `menuKeyGroups`, rather than by
   * scanning every group and node on each call — this runs on every
   * checkbox toggle.
   */
  function childKeysOf(key: string): string[] {
    return childKeysByKey.get(key) ?? [];
  }

  /**
   * The parent's checkbox state: checked, unchecked, or INDETERMINATE.
   *
   * The state describes the GROUP, not just the parent key:
   *
   *  - **checked** — the parent AND every child are granted.
   *  - **unchecked** — the parent and no child is granted.
   *  - **indeterminate** — anything in between: some children are granted
   *    without the parent, or the parent is granted without all of them.
   *
   * Indeterminate is the state that says "the sub-items are independent of
   * the parent" — the exact case this screen exists for.
   *
   * A parent with no children is simply checked or unchecked; there is no
   * partial state to report.
   */
  function parentCheckState(node: MenuKeyNode): boolean | "indeterminate" {
    const self = draftKeys.has(node.key);
    if (node.children.length === 0) return self;

    const granted = node.children.filter((c) => draftKeys.has(c.key)).length;
    const allChildren = granted === node.children.length;
    const noChildren = granted === 0;

    if (self && allChildren) return true;
    if (!self && noChildren) return false;

    // The parent and its children do not agree — the group is partly on.
    return "indeterminate";
  }

  function saveMenus() {
    if (!assignMenusRole) return;
    const role = assignMenusRole;
    const keys = [...draftKeys];

    if (api) {
      // Mirror locally so the table's count badge and any re-open reflect
      // the change immediately, then PUT the full replace. Revert to the
      // pre-save snapshot (not a fresh read) if the server rejects it.
      localMatrix.setRole(role, keys);
      putMatrixMut.mutate(
        {
          slug: role,
          // `menu_key` (snake_case) is the documented wire format. The
          // backend also accepts `menuKey` during the rollout window
          // (`legacy_field`), but snake_case matches the Phase-B contract
          // and the shape every other role route uses.
          body: { cells: keys.map((menuKey) => ({ menu_key: menuKey, enabled: true })) },
        },
        {
          onSuccess: () => toast.success(t("Menus updated", "تم تحديث القوائم")),
          onError: (e) => {
            const m = describeApiError(e, isRtl ? "ar" : "en");
            toast.error(isRtl ? m.ar : m.en);
            localMatrix.setRole(role, preSaveKeys.current);
          },
        },
      );
    } else {
      localMatrix.setRole(role, keys);
      toast.success(t("Menus updated", "تم تحديث القوائم"));
    }
    closeAssignMenus();
  }

  // Seed the draft from the server once the GET lands — but only while the
  // user has not touched anything, so a slow response cannot discard edits.
  useEffect(() => {
    if (!api || !assignMenusRole) return;
    if (permissionsQuery.isPending || !permissionsQuery.data) return;
    if (hasEditedDraft.current) return;
    // The server's cells are taken VERBATIM. The catalogue is server-owned
    // (ADR 0012), so a key the SPA has no constant for is legitimate — it
    // is a menu the server added, and this modal must be able to grant it.
    const fromServer = permissionsQuery.data.cells
      .filter((c) => c.enabled)
      .map((c) => c.menuKey);
    hasEditedDraft.current = true; // server state is now the baseline
    setDraftKeys(new Set(fromServer));
    preSaveKeys.current = fromServer;
  }, [
    api,
    assignMenusRole,
    permissionsQuery.isPending,
    permissionsQuery.data,
  ]);

  const errorText = (code: CreateRoleError) =>
    isRtl ? ERROR_MESSAGES_AR[code] : ERROR_MESSAGES_EN[code];

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            {t("Role Permissions", "إدارة الأدوار")}
          </h1>
          <p className="text-muted-foreground mt-1">
            {t(
              "Edit role labels and descriptions, archive unused roles, and configure which menu items each role sees by default. Per-user overrides can be applied on top of these defaults.",
              "عدِّل تسميات الأدوار وأوصافها، وأرشف الأدوات غير المستخدمة، واضبط عناصر القائمة الافتراضية لكل دور.",
            )}
          </p>
        </div>
        <Button onClick={openAdd} className="gap-2">
          <Plus className="h-4 w-4" />
          {t("Add Role", "إضافة دور")}
        </Button>
      </div>

      {/* Role list — a table of roles with per-row actions. Menu
          assignment lives in the per-role "Assign Menus" modal below. */}
      <Card>
        <CardHeader>
          <CardTitle>{t("Roles", "الأدوار")}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="ps-4 text-start">
                  {t("Role", "الدور")}
                </TableHead>
                <TableHead className="text-start">
                  {t("Description", "الوصف")}
                </TableHead>
                <TableHead className="text-center w-[110px]">
                  {t("Menus", "القوائم")}
                </TableHead>
                <TableHead className="text-center w-[130px]">
                  {t("Permissions", "الصلاحيات")}
                </TableHead>
                <TableHead className="text-start w-[130px]">
                  {t("Status", "الحالة")}
                </TableHead>
                <TableHead className="text-end pe-4">
                  {t("Actions", "الإجراءات")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {roleList.map((entry) => {
                const Icon = localRegistry.getIcon(entry.slug as ToggleableRole);
                const archived = !entry.isActive;
                const isCustom = entry.isCustom;
                const rowLabel = isRtl ? entry.labelAr : entry.labelEn;
                // Menu-count badge. In mock mode this is free (local store),
                // so we always know it. In API mode the count would cost one
                // request per role, so we show `—` until the modal has been
                // opened — the modal is the authoritative view in both modes.
                const count = localMatrix.getRoleKeyCount(entry.slug);
                // The permission count. In mock mode this is free (local
                // store), so we always know it. In API mode the count would
                // cost one request per role, so we show `—` — the modal is
                // the authoritative view in both modes.
                const permCount =
                  localPermissionMatrix.getRolePermissionCount(entry.slug);
                return (
                  <TableRow
                    key={entry.slug}
                    data-testid={`role-row-${entry.slug}`}
                    className={archived ? "opacity-60" : undefined}
                  >
                    <TableCell className="ps-4">
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-9 rounded-md bg-primary/10 flex items-center justify-center text-primary shrink-0">
                          <Icon className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-medium truncate">{rowLabel}</div>
                          <div className="text-[10px] text-muted-foreground font-mono">
                            {entry.slug}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[280px]">
                      <p className="text-sm text-muted-foreground line-clamp-2">
                        {isRtl ? entry.descriptionAr : entry.descriptionEn}
                      </p>
                    </TableCell>
                    <TableCell className="text-center">
                      <span
                        className="inline-flex items-center gap-1 text-xs tabular-nums text-muted-foreground"
                        title={
                          api
                            ? t(
                                "Open “Assign Menus” to view the count.",
                                "افتح «تعيين القوائم» لعرض العدد.",
                              )
                            : undefined
                        }
                      >
                        {api ? "—" : `${count} / ${menuKeys.length}`}
                      </span>
                    </TableCell>
                    <TableCell className="text-center">
                      <span
                        className="inline-flex items-center gap-1 text-xs tabular-nums text-muted-foreground"
                        title={
                          api
                            ? t(
                                "Open “Assign Permissions” to view the count.",
                                "افتح «تعيين الصلاحيات» لعرض العدد.",
                              )
                            : undefined
                        }
                      >
                        {api ? "—" : permCount}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        {isCustom && (
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                            {t("Custom", "مخصص")}
                          </span>
                        )}
                        {/*
                          The two role FLAGS. They are badges rather than
                          columns because they are exceptional: exactly one
                          role can be the tenant admin, and only the portal
                          role is client-scoped. A badge makes "this role
                          holds no flag" the quiet default.
                        */}
                        {entry.isTenantAdmin && (
                          <span
                            className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400"
                            title={t(
                              "Administers the laboratory. The last remaining holder cannot be deleted.",
                              "يدير المختبر. لا يمكن حذف آخر مالك متبقٍ.",
                            )}
                          >
                            {t("Tenant admin", "مسؤول المختبر")}
                          </span>
                        )}
                        {entry.isPortalUser && (
                          <span
                            className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-400"
                            title={t(
                              "An external portal user, scoped to its own client.",
                              "مستخدم بوابة خارجي، مقيّد بعميله.",
                            )}
                          >
                            {t("Portal", "بوابة")}
                          </span>
                        )}
                        <span
                          className={
                            archived
                              ? "text-[10px] font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground"
                              : "text-[10px] font-medium px-2 py-0.5 rounded-full bg-green-500/15 text-green-700 dark:text-green-400"
                          }
                        >
                          {archived ? t("Archived", "مؤرشف") : t("Active", "نشط")}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="pe-4">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openAssignMenus(entry.slug)}
                          className="gap-1.5"
                          data-testid={`role-assign-menus-${entry.slug}`}
                        >
                          <ListChecks className="h-3.5 w-3.5" />
                          {t("Assign Menus", "تعيين القوائم")}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setAssignPermissionsRole(entry.slug)}
                          className="gap-1.5"
                          data-testid={`role-assign-permissions-${entry.slug}`}
                        >
                          <ShieldPlus className="h-3.5 w-3.5" />
                          {t("Assign Permissions", "تعيين الصلاحيات")}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEdit(entry.slug)}
                          aria-label={`${t("Edit", "تعديل")} ${rowLabel}`}
                          title={t("Edit", "تعديل")}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        {archived ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRestore(entry.slug)}
                            title={t("Restore", "استعادة")}
                          >
                            {t("Restore", "استعادة")}
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openArchive(entry.slug)}
                            aria-label={`${t("Archive", "أرشفة")} ${rowLabel}`}
                            title={t("Archive", "أرشفة")}
                          >
                            <Archive className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {isCustom && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openDelete(entry.slug)}
                            aria-label={`${t("Delete", "حذف")} ${rowLabel}`}
                            title={t("Delete", "حذف")}
                            className="text-destructive hover:text-destructive"
                            data-testid={`role-delete-${entry.slug}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Assign Menus dialog — per-role menu permission editor.
          Flat checkbox list of all admin menu keys; the server contract is
          full-replace, so we hold a draft set and PUT the whole thing on
          Save. Cancel discards the draft and the dialog is uncontrolled. */}
      <Dialog
        open={assignMenusRole !== null}
        onOpenChange={(open) => {
          if (!open) closeAssignMenus();
        }}
      >
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>
              {assignMenusRole
                ? `${t("Assign Menus", "تعيين القوائم")} — ${assignMenusRole}`
                : t("Assign Menus", "تعيين القوائم")}
            </DialogTitle>
            <DialogDescription>
              {t(
                "Choose which menu sections this role can see. Changes apply on save.",
                "اختر أقسام القائمة التي يمكن لهذا الدور رؤيتها. تُطبَّق التغييرات عند الحفظ.",
              )}
            </DialogDescription>
            {/*
              The nesting rule is not self-evident, and getting it wrong is
              how an admin grants more than they meant to. Say it outright:
              a parent groups its sub-items, and a sub-item can be granted
              on its own.
            */}
            <p className="text-xs text-muted-foreground">
              {t(
                "A parent menu groups its sub-items. You can grant a sub-item on its own.",
                "القائمة الأصلية تجمع عناصرها الفرعية. يمكنك منح عنصر فرعي بشكل مستقل.",
              )}
            </p>
          </DialogHeader>

          {/* API-mode loading + error states. In mock mode the local
              store is synchronous so neither renders. */}
          {api && permissionsQuery.isPending && (
            <p className="text-sm text-muted-foreground py-2">
              {t("Loading…", "جارٍ التحميل…")}
            </p>
          )}
          {api && permissionsQuery.isError && (
            <p className="text-sm text-destructive py-2">
              {(() => {
                const m = describeApiError(permissionsQuery.error, isRtl ? "ar" : "en");
                return isRtl ? m.ar : m.en;
              })()}
            </p>
          )}

          <div className="max-h-[50vh] overflow-y-auto divide-y rounded-md border">
            {menuKeyGroups.map((g) => (
              <div key={g.group}>
                <p className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground bg-muted/40">
                  {isRtl ? g.labelAr : g.labelEn}
                </p>
                {g.nodes.map((node) => (
                  <div key={node.key}>
                    <label
                      className="flex items-center gap-3 py-2.5 px-3 cursor-pointer hover:bg-muted/40"
                      data-testid={`assign-menus-row-${node.key}`}
                    >
                      <Checkbox
                        checked={parentCheckState(node)}
                        onCheckedChange={() => toggleDraft(node.key)}
                      />
                      <span className="flex-1 text-sm">
                        {isRtl ? node.entry.labelAr : node.entry.labelEn}
                      </span>
                      <span
                        className="text-xs text-muted-foreground font-mono"
                        dir="ltr"
                      >
                        {node.key}
                      </span>
                    </label>

                    {/*
                      The CHILDREN are indented under their parent, so the
                      relationship is visible: "Samples List" and "Sample
                      Receiving" belong to "Samples", and each one is ticked
                      on its own.
                    */}
                    {node.children.map((child) => (
                      <label
                        key={child.key}
                        className="flex items-center gap-3 py-2.5 ps-8 pe-3 cursor-pointer hover:bg-muted/40"
                        data-testid={`assign-menus-row-${child.key}`}
                      >
                        <Checkbox
                          checked={draftKeys.has(child.key)}
                          onCheckedChange={() => toggleDraft(child.key)}
                        />
                        <span className="flex-1 text-sm">
                          {isRtl ? child.entry.labelAr : child.entry.labelEn}
                        </span>
                        <span
                          className="text-xs text-muted-foreground font-mono"
                          dir="ltr"
                        >
                          {child.key}
                        </span>
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>

          <DialogFooter className="gap-2">
            <span className="me-auto text-xs text-muted-foreground tabular-nums">
              {t(
                `${draftKeys.size} / ${menuKeys.length} selected`,
                `${draftKeys.size} / ${menuKeys.length} مُحدَّد`,
              )}
            </span>
            <Button variant="outline" onClick={closeAssignMenus}>
              {t("Cancel", "إلغاء")}
            </Button>
            <Button
              onClick={saveMenus}
              disabled={api && putMatrixMut.isPending}
            >
              {t("Save", "حفظ")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Assign Permissions dialog — the role × PERMISSION matrix. A
          separate resource from the menu matrix above, so a separate
          modal: the two answer different questions ("what can this role
          SEE" vs "what can this role DO") and are configured
          independently. */}
      <RolePermissionsDialog
        role={assignPermissionsRole}
        open={assignPermissionsRole !== null}
        onOpenChange={(open) => {
          if (!open) setAssignPermissionsRole(null);
        }}
        family={family}
        isRtl={isRtl}
      />

      {/* Edit dialog */}
      <Dialog
        open={editingRole !== null}
        onOpenChange={(open) => {
          if (!open) closeEdit();
        }}
      >
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>
              {t("Edit Role", "تعديل الدور")}
            </DialogTitle>
            <DialogDescription>
              {t(
                "Update the role's display label, description, and icon. The slug is immutable.",
                "حدِّث تسمية الدور ووصفه وأيقونته. المعرّف (slug) غير قابل للتغيير.",
              )}
            </DialogDescription>
          </DialogHeader>

          {editingRole && (
            <div className="grid gap-4 py-2">
              <div className="grid gap-1.5">
                <Label className="text-sm font-medium">
                  {t("Slug (read-only)", "المعرّف (للقراءة فقط)")}
                </Label>
                <Input value={editingRole} readOnly disabled dir="ltr" />
              </div>

              <EditField
                id="labelEn"
                label={t("Label (English)", "التسمية (إنجليزي)")}
                error={editErrors.labelEn}
                isRtl={isRtl}
              >
                <Input
                  id="labelEn"
                  value={editForm.labelEn}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, labelEn: e.target.value }))
                  }
                />
              </EditField>
              <EditField
                id="labelAr"
                label={t("Label (Arabic)", "التسمية (عربي)")}
                error={editErrors.labelAr}
                isRtl={isRtl}
              >
                <Input
                  id="labelAr"
                  value={editForm.labelAr}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, labelAr: e.target.value }))
                  }
                  dir="rtl"
                />
              </EditField>
              <EditField
                id="descriptionEn"
                label={t("Description (English)", "الوصف (إنجليزي)")}
                error={editErrors.descriptionEn}
                isRtl={isRtl}
              >
                <Input
                  id="descriptionEn"
                  value={editForm.descriptionEn}
                  onChange={(e) =>
                    setEditForm((f) => ({
                      ...f,
                      descriptionEn: e.target.value,
                    }))
                  }
                />
              </EditField>
              <EditField
                id="descriptionAr"
                label={t("Description (Arabic)", "الوصف (عربي)")}
                error={editErrors.descriptionAr}
                isRtl={isRtl}
              >
                <Input
                  id="descriptionAr"
                  value={editForm.descriptionAr}
                  onChange={(e) =>
                    setEditForm((f) => ({
                      ...f,
                      descriptionAr: e.target.value,
                    }))
                  }
                  dir="rtl"
                />
              </EditField>

              <div className="grid gap-1.5">
                <Label className="text-sm font-medium">
                  {t("Icon", "الأيقونة")}
                </Label>
                <Select
                  value={editForm.iconName}
                  onValueChange={(v) =>
                    setEditForm((f) => ({ ...f, iconName: v }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ICON_PICKER.map((p) => {
                      const PickerIcon = p.icon;
                      return (
                        <SelectItem key={p.name} value={p.name}>
                          <span className="flex items-center gap-2">
                            <PickerIcon className="h-4 w-4" />
                            <span>
                              {isRtl ? p.labelAr : p.labelEn}
                            </span>
                          </span>
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>

              {/*
                The role FLAGS and the landing route.

                These are role PROPERTIES, not grantable capabilities — the
                row-scoping branch and the last-admin guard read them off
                the role itself. So they live in the EDIT form, not in the
                Permissions modal.
              */}
              <div className="grid gap-3 rounded-md border p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("Role flags", "خصائص الدور")}
                </p>

                <label className="flex items-start gap-3 cursor-pointer">
                  <Checkbox
                    checked={editForm.isTenantAdmin}
                    onCheckedChange={(checked) =>
                      setEditForm((f) => ({
                        ...f,
                        isTenantAdmin: checked === true,
                      }))
                    }
                    className="mt-0.5"
                    data-testid="edit-flag-tenant-admin"
                  />
                  <span className="flex-1">
                    <span className="block text-sm font-medium">
                      {t(
                        "Administers the laboratory",
                        "يدير المختبر",
                      )}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {t(
                        "The last role holding this flag cannot be deleted, and the last remaining holder cannot be demoted. Only one role may hold it.",
                        "لا يمكن حذف آخر دور يحمل هذه الخاصية، ولا يمكن تخفيض رتبة آخر مالك متبقٍ. يمكن لدور واحد فقط أن يحملها.",
                      )}
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-3 cursor-pointer">
                  <Checkbox
                    checked={editForm.isPortalUser}
                    onCheckedChange={(checked) =>
                      setEditForm((f) => ({
                        ...f,
                        isPortalUser: checked === true,
                      }))
                    }
                    className="mt-0.5"
                    data-testid="edit-flag-portal-user"
                  />
                  <span className="flex-1">
                    <span className="block text-sm font-medium">
                      {t(
                        "External portal user, scoped to its own client",
                        "مستخدم بوابة خارجي، مقيّد بعميله",
                      )}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {t(
                        "Holders see only the records belonging to their own client, and can be linked to a client record.",
                        "يرى أصحاب هذا الدور سجلات عميلهم فقط، ويمكن ربطهم بسجل عميل.",
                      )}
                    </span>
                  </span>
                </label>

                <div className="grid gap-1.5">
                  <Label className="text-sm font-medium">
                    {t("Landing route", "صفحة البداية")}
                  </Label>
                  <Select
                    value={
                      editForm.landingRoute === ""
                        ? "__default__"
                        : editForm.landingRoute
                    }
                    onValueChange={(v) =>
                      setEditForm((f) => ({
                        ...f,
                        landingRoute: v === "__default__" ? "" : v,
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__default__">
                        {t("Default for the role", "الافتراضي للدور")}
                      </SelectItem>
                      {LANDING_ROUTE_OPTIONS.map((r) => (
                        <SelectItem key={r.value} value={r.value}>
                          {isRtl ? r.labelAr : r.labelEn}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span className="text-xs text-muted-foreground">
                    {t(
                      "Where a user holding this role lands after signing in.",
                      "الصفحة التي يصل إليها المستخدم بعد تسجيل الدخول.",
                    )}
                  </span>
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => {
                if (!editingRole) return;
                if (!api) localRegistry.resetMeta(editingRole);
                closeEdit();
              }}
              disabled={!editingRole}
            >
              {t("Reset", "إعادة تعيين")}
            </Button>
            <Button variant="outline" onClick={closeEdit}>
              {t("Cancel", "إلغاء")}
            </Button>
            <Button
              onClick={handleEditSave}
              disabled={api && updateMut.isPending}
            >
              {t("Save", "حفظ")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Archive dialog — destructive, typed-confirm */}
      <Dialog
        open={archiveRole !== null}
        onOpenChange={(open) => {
          if (!open) closeArchive();
        }}
      >
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle className="text-destructive">
              {t("Archive role?", "أرشفة الدور؟")}
            </DialogTitle>
            <DialogDescription>
              {archiveRole && (
                <>
                  {t(
                    `Archiving hides the role from the login page and the role-switcher dropdown. Existing users with this role will see a forced-logout banner on next request. The role row is preserved and can be restored later.`,
                    `ستخفي الأرشفة الدور من صفحة تسجيل الدخول ومن قائمة تبديل الدور. سترى حسابات المستخدمين الحاليين بهذا الدور رسالة إجبار على تسجيل الخروج في الطلب التالي. يُحفظ صف الدور ويمكن استعادته لاحقًا.`,
                  )}
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          {archiveRole && (
            <div className="grid gap-2 py-2">
              <Label htmlFor="archiveConfirm" className="text-sm font-medium">
                {(() => {
                  const meta = getRole(archiveRole);
                  if (!meta) return null;
                  const label = isRtl ? meta.labelAr : meta.labelEn;
                  return t(
                    `Type "${label}" to confirm:`,
                    `اكتب "${label}" للتأكيد:`,
                  );
                })()}
              </Label>
              <Input
                id="archiveConfirm"
                value={archiveConfirm}
                onChange={(e) => setArchiveConfirm(e.target.value)}
                autoComplete="off"
                dir={isRtl ? "rtl" : "ltr"}
              />
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={closeArchive}>
              {t("Cancel", "إلغاء")}
            </Button>
            <Button
              variant="destructive"
              onClick={handleArchiveConfirm}
              disabled={(() => {
                if (!archiveRole) return true;
                const meta = getRole(archiveRole);
                if (!meta) return true;
                const expected = isRtl ? meta.labelAr : meta.labelEn;
                return archiveConfirm.trim() !== expected;
              })()}
            >
              {t("Archive role", "أرشفة الدور")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Role dialog — create a new custom role. */}
      <Dialog
        open={addOpen}
        onOpenChange={(open) => {
          if (!open) closeAdd();
        }}
      >
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>{t("Add Role", "إضافة دور")}</DialogTitle>
            <DialogDescription>
              {t(
                "Create a new role. Pick a unique snake_case slug — it cannot be changed after creation.",
                "أنشئ دورًا جديدًا. اختر معرّفًا فريدًا بصيغة snake_case — لا يمكن تغييره بعد الإنشاء.",
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-2">
            <EditField
              id="addSlug"
              label={t("Slug (snake_case)", "المعرّف (snake_case)")}
              error={
                addSlugTouched || addError
                  ? (() => {
                      const live = liveSlugError(addForm.slug);
                      if (live) return errorText(live);
                      if (addError && addError.startsWith("slug-"))
                        return errorText(addError);
                      return undefined;
                    })()
                  : undefined
              }
              isRtl={isRtl}
            >
              <Input
                id="addSlug"
                value={addForm.slug}
                onChange={(e) => {
                  setAddForm((f) => ({ ...f, slug: e.target.value }));
                  if (!addSlugTouched) setAddSlugTouched(true);
                  if (addError) setAddError(null);
                }}
                dir="ltr"
                placeholder="qa_supervisor"
                autoComplete="off"
                spellCheck={false}
              />
            </EditField>

            <EditField
              id="addLabelEn"
              label={t("Label (English)", "التسمية (إنجليزي)")}
              error={
                addError === "label-required" ? errorText(addError) : undefined
              }
              isRtl={isRtl}
            >
              <Input
                id="addLabelEn"
                value={addForm.labelEn}
                onChange={(e) => {
                  setAddForm((f) => ({ ...f, labelEn: e.target.value }));
                  if (addError) setAddError(null);
                }}
                placeholder="QA Supervisor"
              />
            </EditField>
            <EditField
              id="addLabelAr"
              label={t("Label (Arabic)", "التسمية (عربي)")}
              error={
                addError === "label-ar-required"
                  ? errorText(addError)
                  : undefined
              }
              isRtl={isRtl}
            >
              <Input
                id="addLabelAr"
                value={addForm.labelAr}
                onChange={(e) => {
                  setAddForm((f) => ({ ...f, labelAr: e.target.value }));
                  if (addError) setAddError(null);
                }}
                dir="rtl"
                placeholder="مشرف الجودة"
              />
            </EditField>
            <EditField
              id="addDescriptionEn"
              label={t("Description (English)", "الوصف (إنجليزي)")}
              error={
                addError === "description-required"
                  ? errorText(addError)
                  : undefined
              }
              isRtl={isRtl}
            >
              <Input
                id="addDescriptionEn"
                value={addForm.descriptionEn}
                onChange={(e) => {
                  setAddForm((f) => ({
                    ...f,
                    descriptionEn: e.target.value,
                  }));
                  if (addError) setAddError(null);
                }}
                placeholder="Reviews quality control reports and approves releases."
              />
            </EditField>
            <EditField
              id="addDescriptionAr"
              label={t("Description (Arabic)", "الوصف (عربي)")}
              error={
                addError === "description-ar-required"
                  ? errorText(addError)
                  : undefined
              }
              isRtl={isRtl}
            >
              <Input
                id="addDescriptionAr"
                value={addForm.descriptionAr}
                onChange={(e) => {
                  setAddForm((f) => ({
                    ...f,
                    descriptionAr: e.target.value,
                  }));
                  if (addError) setAddError(null);
                }}
                dir="rtl"
                placeholder="يراجع تقارير ضبط الجودة ويعتمد الإصدارات."
              />
            </EditField>

            <div className="grid gap-1.5">
              <Label className="text-sm font-medium">
                {t("Icon", "الأيقونة")}
              </Label>
              <Select
                value={addForm.iconName}
                onValueChange={(v) => {
                  setAddForm((f) => ({ ...f, iconName: v }));
                  if (addError) setAddError(null);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ICON_PICKER.map((p) => {
                    const PickerIcon = p.icon;
                    return (
                      <SelectItem key={p.name} value={p.name}>
                        <span className="flex items-center gap-2">
                          <PickerIcon className="h-4 w-4" />
                          <span>{isRtl ? p.labelAr : p.labelEn}</span>
                        </span>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>

            {/*
              The role FLAGS and the landing route — the same fields the
              Edit dialog carries, for the same reason: they are role
              PROPERTIES, not grantable capabilities.

              A new role is NOT a tenant admin by default. The backend
              rejects a SECOND role with `is_tenant_admin` (409), so
              ticking this here when another role already holds it
              surfaces that error rather than corrupting the last-admin
              invariant.
            */}
            <div className="grid gap-3 rounded-md border p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("Role flags", "خصائص الدور")}
              </p>

              <label className="flex items-start gap-3 cursor-pointer">
                <Checkbox
                  checked={addForm.isTenantAdmin}
                  onCheckedChange={(checked) =>
                    setAddForm((f) => ({
                      ...f,
                      isTenantAdmin: checked === true,
                    }))
                  }
                  className="mt-0.5"
                  data-testid="add-flag-tenant-admin"
                />
                <span className="flex-1">
                  <span className="block text-sm font-medium">
                    {t("Administers the laboratory", "يدير المختبر")}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {t(
                      "Only one role may hold this flag. The last remaining holder cannot be deleted.",
                      "يمكن لدور واحد فقط أن يحمل هذه الخاصية. لا يمكن حذف آخر مالك متبقٍ.",
                    )}
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-3 cursor-pointer">
                <Checkbox
                  checked={addForm.isPortalUser}
                  onCheckedChange={(checked) =>
                    setAddForm((f) => ({
                      ...f,
                      isPortalUser: checked === true,
                    }))
                  }
                  className="mt-0.5"
                  data-testid="add-flag-portal-user"
                />
                <span className="flex-1">
                  <span className="block text-sm font-medium">
                    {t(
                      "External portal user, scoped to its own client",
                      "مستخدم بوابة خارجي، مقيّد بعميله",
                    )}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {t(
                      "Holders see only the records belonging to their own client.",
                      "يرى أصحاب هذا الدور سجلات عميلهم فقط.",
                    )}
                  </span>
                </span>
              </label>

              <div className="grid gap-1.5">
                <Label className="text-sm font-medium">
                  {t("Landing route", "صفحة البداية")}
                </Label>
                <Select
                  value={
                    addForm.landingRoute === ""
                      ? "__default__"
                      : addForm.landingRoute
                  }
                  onValueChange={(v) =>
                    setAddForm((f) => ({
                      ...f,
                      landingRoute: v === "__default__" ? "" : v,
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default__">
                      {t("Default for the role", "الافتراضي للدور")}
                    </SelectItem>
                    {LANDING_ROUTE_OPTIONS.map((r) => (
                      <SelectItem key={r.value} value={r.value}>
                        {isRtl ? r.labelAr : r.labelEn}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={closeAdd}>
              {t("Cancel", "إلغاء")}
            </Button>
            <Button
              onClick={handleAddSubmit}
              disabled={api && createMut.isPending}
            >
              {t("Create", "إنشاء")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete dialog — destructive, typed-confirm. Custom roles only. */}
      <Dialog
        open={deleteRole !== null}
        onOpenChange={(open) => {
          if (!open) closeDelete();
        }}
      >
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle className="text-destructive">
              {t("Delete role permanently?", "حذف الدور نهائيًا؟")}
            </DialogTitle>
            <DialogDescription>
              {deleteRole && (
                <>
                  {t(
                    `This removes "${deleteRole}" from the role registry. Users assigned to it will lose all matrix-based menu access. The action cannot be undone.`,
                    `سيؤدي ذلك إلى إزالة "${deleteRole}" من سجل الأدوار. سيفقد المستخدمون المُسنَد إليهم هذا الدور جميع صلاحيات القائمة. لا يمكن التراجع.`,
                  )}
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          {deleteRole && (
            <div className="grid gap-2 py-2">
              <Label htmlFor="deleteConfirm" className="text-sm font-medium">
                {(() => {
                  const meta = getRole(deleteRole);
                  if (!meta) return null;
                  const label = isRtl ? meta.labelAr : meta.labelEn;
                  return t(
                    `Type "${label}" to confirm:`,
                    `اكتب "${label}" للتأكيد:`,
                  );
                })()}
              </Label>
              <Input
                id="deleteConfirm"
                value={deleteConfirm}
                onChange={(e) => setDeleteConfirm(e.target.value)}
                autoComplete="off"
                dir={isRtl ? "rtl" : "ltr"}
              />
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={closeDelete}>
              {t("Cancel", "إلغاء")}
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteConfirm}
              disabled={(() => {
                if (!deleteRole) return true;
                const meta = getRole(deleteRole);
                if (!meta) return true;
                const expected = isRtl ? meta.labelAr : meta.labelEn;
                return deleteConfirm.trim() !== expected;
              })()}
            >
              {t("Delete permanently", "حذف نهائي")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * Local label + children wrapper for the Edit and Add dialogs.
 */
function EditField({
  id,
  label,
  error,
  isRtl,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  isRtl: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-sm font-medium">
        {label}
      </Label>
      {children}
      {error && (
        <span className="text-xs text-destructive">
          {isRtl ? "خطأ" : error}
        </span>
      )}
    </div>
  );
}