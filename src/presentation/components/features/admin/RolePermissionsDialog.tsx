import { useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Button } from "@/shared/ui/button";
import { Checkbox } from "@/shared/ui/checkbox";
import { toast } from "sonner";

import { isApiEnabled } from "@/infrastructure/api/api";
import type { TokenFamily } from "@/infrastructure/api/auth";
import { describeApiError } from "@/infrastructure/api/errors";
import {
  usePermissionCatalogue,
  usePutRolePermissions,
  useResolvedRolePermissionsApi,
  useRolePermissionsApi,
} from "@/infrastructure/api/tanstack-queries";
import type { PermissionCatalogueEntry } from "@/infrastructure/api/clients/rolesApi";
import {
  MOCK_PERMISSION_CATALOGUE,
  PERMISSION_GROUP_LABELS,
  PERMISSION_GROUP_ORDER,
} from "@/infrastructure/mock/data/rolePermissionCatalogue";
import { useRolePermissionMatrix } from "@/presentation/hooks/useRolePermissionMatrix";

/**
 * The "Assign Permissions" modal — per-role capability assignment.
 *
 * ── What this edits ───────────────────────────────────────────────────────
 * The role × PERMISSION matrix: the set of capabilities a role holds. This
 * is the layer the backend's `require_permission` guards read, so a role
 * granted `samples.write` can actually call `POST /samples`, and a role
 * without it gets a 403.
 *
 * It is a DIFFERENT matrix from the role × MENU matrix ("Assign Menus"),
 * and the two are deliberately NOT merged:
 *
 *   - the menu matrix decides what the role can SEE,
 *   - the permission matrix decides what the role can DO.
 *
 * Merging them would either widen the sidebar (showing an item whose API
 * the user cannot call) or narrow the API (denying a call the menu
 * permits). Keeping them apart lets an admin grant access without granting
 * a link, and vice versa.
 *
 * ── The full-replace contract ─────────────────────────────────────────────
 * The server's PUT is a FULL REPLACE: the body carries every cell the role
 * should hold. So the modal holds a DRAFT set and writes it wholesale on
 * Save. A body with an explicitly EMPTY `cells` list is legitimate — "this
 * role holds nothing" — and is different from a body with NO `cells` key,
 * which the backend rejects as malformed.
 *
 * ── The draft-seeding race ────────────────────────────────────────────────
 * The GET lands asynchronously. If it arrived after the user had already
 * ticked a box, it would clobber their edit. `hasEditedDraft` is the
 * guard: once the user touches anything, the late response is ignored.
 *
 * ── Which set the draft is seeded from ────────────────────────────────────
 * The draft is seeded from the role's RESOLVED permission set
 * (`GET /admin/roles/:role/resolved-permissions`), NOT from the raw
 * matrix cells (`GET /admin/roles/:role/permissions`).
 *
 * The two differ for an UNCONFIGURED role. The raw cells are the rows an
 * admin wrote; a role nobody touched has none, yet it still resolves to
 * the canonical defaults (ADR 0011's "zero rows ⇒ unconfigured ⇒
 * canonical defaults" rule). Seeding from the raw cells opened the modal
 * on such a role with EVERY checkbox unticked — on a role that really
 * held twenty capabilities. Because the Save is a FULL REPLACE, the
 * admin's first innocent Save then stripped every one of them.
 *
 * The raw cells are still read, for one reason: an explicitly DISABLED
 * cell must stay unticked, and the resolved set carries only the keys
 * that ARE held.
 */
export function RolePermissionsDialog({
  role,
  open,
  onOpenChange,
  family,
  isRtl,
}: {
  /** The role being edited, or `null` when the modal is closed. */
  role: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  family: TokenFamily;
  isRtl: boolean;
}) {
  const api = isApiEnabled();
  const t = (en: string, ar: string) => (isRtl ? ar : en);

  const localMatrix = useRolePermissionMatrix();

  // ── The catalogue ───────────────────────────────────────────────────────
  // API mode: the server's `GET /admin/permissions` — the authoritative
  // list of capabilities, with the bilingual labels.
  // Mock mode: the local mirror.
  const catalogueQuery = usePermissionCatalogue(family);
  const allCatalogue: readonly PermissionCatalogueEntry[] = api
    ? (catalogueQuery.data ?? [])
    : MOCK_PERMISSION_CATALOGUE;

  // ── The role's current cells ────────────────────────────────────────────
  const permissionsQuery = useRolePermissionsApi(api ? role : null, family);
  // The RESOLVED set — what the role actually holds.
  const resolvedQuery = useResolvedRolePermissionsApi(
    api ? role : null,
    family,
  );
  const putMut = usePutRolePermissions(family);

  // ── The draft ───────────────────────────────────────────────────────────
  const [draft, setDraft] = useState<Set<string>>(new Set());
  // Set once the user touches a checkbox. A late GET must not clobber
  // their edits — this is the guard for that.
  const hasEditedDraft = useRef(false);
  // Snapshot at open time, used to revert the optimistic local mirror if
  // the PUT fails.
  const preSave = useRef<string[]>([]);

  // ── Why the matrix is held in a ref ─────────────────────────────────────
  // `useRolePermissionMatrix()` returns a NEW OBJECT on every render — it
  // builds its API object inline. Putting it in a `useEffect` dependency
  // array therefore re-runs that effect on EVERY render, and because the
  // effect calls `setDraft(new Set(...))` — a new `Set` identity each time
  // — React sees a changed state and re-renders, which re-creates the
  // matrix object, which re-runs the effect. That is an infinite render
  // loop: the modal hangs the browser tab on open.
  //
  // The ref breaks the cycle. The matrix is still read on every effect
  // run — it is just not a REASON to re-run it. The effect's real trigger
  // is "the modal opened for this role", i.e. `open` and `role`.
  const localMatrixRef = useRef(localMatrix);
  localMatrixRef.current = localMatrix;

  // Seed the draft when the modal opens.
  useEffect(() => {
    if (!open || !role) return;
    const seeded = localMatrixRef.current.getRolePermissions(role);
    preSave.current = seeded;
    hasEditedDraft.current = false;
    setDraft(new Set(seeded));
  }, [open, role]);

  // Seed from the server once the GET lands — but only while the user has
  // not touched anything.
  //
  // ── WHY THE RESOLVED SET, NOT THE RAW CELLS ─────────────────────────────
  // The raw cells are the CONFIGURATION — the rows an admin wrote. A role
  // nobody configured has no rows at all, yet it still resolves to the
  // canonical defaults (ADR 0011's "zero rows ⇒ unconfigured ⇒ canonical
  // defaults" rule). Seeding from the raw cells would open the modal on
  // such a role with EVERY checkbox unticked, on a role that really holds
  // twenty capabilities — and because the Save is a FULL REPLACE, the
  // admin's first innocent Save would strip them all.
  //
  // The RESOLVED set is what the role may do. The raw cells are still
  // read, for one reason: an explicitly DISABLED cell ("enabled": false)
  // must stay unticked, and the resolved set does not carry the disabled
  // keys — it only lists what is held.
  useEffect(() => {
    if (!api || !role) return;
    if (resolvedQuery.isPending || !resolvedQuery.data) return;
    if (permissionsQuery.isPending || !permissionsQuery.data) return;
    if (hasEditedDraft.current) return;

    const explicitlyDisabled = new Set(
      permissionsQuery.data.cells
        .filter((c) => !c.enabled)
        .map((c) => c.permissionKey),
    );
    const fromServer = resolvedQuery.data.permissions.filter(
      (key) => !explicitlyDisabled.has(key),
    );

    hasEditedDraft.current = true; // server state is now the baseline
    setDraft(new Set(fromServer));
    preSave.current = fromServer;
  }, [
    api,
    role,
    resolvedQuery.isPending,
    resolvedQuery.data,
    permissionsQuery.isPending,
    permissionsQuery.data,
  ]);

  function toggle(key: string) {
    hasEditedDraft.current = true;
    setDraft((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  // ── The withdrawn permissions ───────────────────────────────────────────
  //
  // A catalogue entry with `is_active = false` is WITHDRAWN. The server
  // does not grant it (the resolver filters it out of the effective set),
  // so offering it as a tickable capability would be a lie: the admin
  // would tick it, save it, and the role would still not hold it.
  //
  // A withdrawn permission the role ALREADY holds is still LISTED — the
  // admin must be able to SEE it and un-tick it to clean the role up.
  // Hiding it would strand the row: the role would keep holding a
  // capability nobody can see or remove.
  //
  // It is also excluded from the DRAFT. The server's resolved set already
  // omits it, but the modal must not depend on that: a withdrawn
  // capability is not held, whatever the payload says, so it must not
  // render as ticked.
  const { effectiveDraft, catalogue } = useMemo(() => {
    const inactive = new Set(
      allCatalogue.filter((e) => !e.isActive).map((e) => e.key),
    );
    const held = new Set([...draft].filter((k) => !inactive.has(k)));
    return {
      effectiveDraft: held,
      // The LISTING uses the RAW draft, not `held`: a withdrawn key the
      // role's configuration still carries must stay VISIBLE so the admin
      // can un-tick it. Whether it renders as TICKED is `held`'s business.
      catalogue: allCatalogue.filter(
        (e) => e.isActive || draft.has(e.key),
      ) as readonly PermissionCatalogueEntry[],
    };
  }, [allCatalogue, draft]);

  function save() {
    if (!role) return;
    const slug = role;
    // `effectiveDraft` has the withdrawn permissions removed, so they are
    // never written back. The server would refuse to grant them anyway,
    // so persisting them would leave a row claiming the role holds a
    // capability it does not. The admin clears one by un-ticking its
    // (visible) row.
    const keys = [...effectiveDraft];

    if (api) {
      // Mirror locally so the table's count badge and any re-open reflect
      // the change immediately, then PUT the full replace. Revert to the
      // pre-save snapshot (not a fresh read) if the server rejects it.
      localMatrix.setRole(slug, keys);
      putMut.mutate(
        {
          slug,
          body: {
            cells: keys.map((permission_key) => ({
              permission_key,
              enabled: true,
            })),
          },
        },
        {
          onSuccess: () =>
            toast.success(t("Permissions updated", "تم تحديث الصلاحيات")),
          onError: (e) => {
            const m = describeApiError(e, isRtl ? "ar" : "en");
            toast.error(isRtl ? m.ar : m.en);
            localMatrix.setRole(slug, preSave.current);
          },
        },
      );
    } else {
      localMatrix.setRole(slug, keys);
      toast.success(t("Permissions updated", "تم تحديث الصلاحيات"));
    }
    onOpenChange(false);
  }

  // ── The grouped catalogue ───────────────────────────────────────────────
  const grouped = PERMISSION_GROUP_ORDER.map((group) => ({
    group,
    labelEn: PERMISSION_GROUP_LABELS[group]?.en ?? group,
    labelAr: PERMISSION_GROUP_LABELS[group]?.ar ?? group,
    entries: catalogue.filter((e) => e.group === group),
  })).filter((g) => g.entries.length > 0);

  // Any group the catalogue carries that the local order does not know
  // about — a server-shipped group must still render.
  const knownGroups = new Set(PERMISSION_GROUP_ORDER);
  const extraGroups = [...new Set(catalogue.map((e) => e.group))]
    .filter((g) => !knownGroups.has(g))
    .map((group) => ({
      group,
      labelEn: group,
      labelAr: group,
      entries: catalogue.filter((e) => e.group === group),
    }));

  const allGroups = [...grouped, ...extraGroups];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle>
            {role
              ? `${t("Assign Permissions", "تعيين الصلاحيات")} — ${role}`
              : t("Assign Permissions", "تعيين الصلاحيات")}
          </DialogTitle>
          <DialogDescription>
            {t(
              "Choose which capabilities this role holds. A role can only call an API it has been granted. Changes apply on save.",
              "اختر القدرات التي يملكها هذا الدور. لا يمكن للدور استدعاء واجهة برمجية إلا إذا مُنحت له. تُطبَّق التغييرات عند الحفظ.",
            )}
          </DialogDescription>
        </DialogHeader>

        {/* API-mode loading + error states. In mock mode the local store
            is synchronous so neither renders. */}
        {api && permissionsQuery.isPending && (
          <p className="text-sm text-muted-foreground py-2">
            {t("Loading…", "جارٍ التحميل…")}
          </p>
        )}
        {api && permissionsQuery.isError && (
          <p className="text-sm text-destructive py-2">
            {(() => {
              const m = describeApiError(
                permissionsQuery.error,
                isRtl ? "ar" : "en",
              );
              return isRtl ? m.ar : m.en;
            })()}
          </p>
        )}

        <div className="max-h-[50vh] overflow-y-auto divide-y rounded-md border">
          {allGroups.map((g) => (
            <div key={g.group}>
              <p className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground bg-muted/40">
                {isRtl ? g.labelAr : g.labelEn}
              </p>
              {g.entries.map((entry) => (
                <label
                  key={entry.key}
                  className="flex items-start gap-3 py-2.5 px-3 cursor-pointer hover:bg-muted/40"
                  data-testid={`assign-permissions-row-${entry.key}`}
                >
                  <Checkbox
                    checked={effectiveDraft.has(entry.key)}
                    onCheckedChange={() => toggle(entry.key)}
                    className="mt-0.5"
                    disabled={!entry.isActive}
                  />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm">
                      {isRtl ? entry.labelAr : entry.labelEn}
                      {!entry.isActive && (
                        <span className="ms-2 text-xs text-muted-foreground italic">
                          {t("(withdrawn)", "(مسحوبة)")}
                        </span>
                      )}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {isRtl
                        ? entry.descriptionAr
                        : entry.descriptionEn}
                    </span>
                  </span>
                  <span
                    className="text-xs text-muted-foreground font-mono shrink-0"
                    dir="ltr"
                  >
                    {entry.key}
                  </span>
                </label>
              ))}
            </div>
          ))}
        </div>

        <DialogFooter className="gap-2">
          <span className="me-auto text-xs text-muted-foreground tabular-nums">
            {t(
              `${effectiveDraft.size} / ${catalogue.length} selected`,
              `${effectiveDraft.size} / ${catalogue.length} مُحدَّد`,
            )}
          </span>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("Cancel", "إلغاء")}
          </Button>
          <Button onClick={save} disabled={api && putMut.isPending}>
            {t("Save", "حفظ")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
