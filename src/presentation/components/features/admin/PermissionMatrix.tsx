import { Fragment, useMemo } from "react";

import {
  Card,
  CardContent,
} from "@/shared/ui/card";
import { Button } from "@/shared/ui/button";
import { Label } from "@/shared/ui/label";
import { MENU_GROUP_LABELS } from "@/infrastructure/mock/data/menuPermissions";
import type { MenuCatalogueEntry } from "@/infrastructure/api/clients/menuCatalogueApi";
import { useMenuCatalogue } from "@/presentation/hooks/useMenuCatalogue";
import { groupCatalogueByParent } from "@/presentation/lib/navCatalogue";
import { useAppContext } from "@/presentation/providers/AppContext";

interface UserMatrixProps {
  /** The user being edited. */
  userId: string;
  /** Read the current override (`grant` / `deny`) or `null` for inherit. */
  getOverride: (userId: string, key: string) => "grant" | "deny" | null;
  /** Set the override (or pass `null` to clear back to inherit). */
  setOverride: (
    userId: string,
    key: string,
    effect: "grant" | "deny" | null,
  ) => void;
  /** Reset every override for this user. */
  clearForUser: (userId: string) => void;
}

/**
 * Per-user override matrix. Used by `/admin/users/:id`.
 *
 * Each row is a single menu key. Each row has three buttons:
 * `Inherit` (clear), `Grant` (force-on), `Deny` (force-off). The current
 * override is highlighted. No multi-role columns here — the user has a
 * fixed role, the role's default cells are the starting point.
 *
 * ── The catalogue is server-owned ─────────────────────────────────────────
 * The rows come from `useMenuCatalogue()` — the SERVER's menu-key list in
 * API mode, the local mirror in mock mode (ADR 0012). So a menu key the
 * server added can be overridden for a user without a frontend change,
 * which is the same guarantee the "Assign Menus" modal now has.
 *
 * The group ORDER is derived from the catalogue itself rather than from a
 * hardcoded list, so a server-added group is not silently dropped.
 */
export function UserOverrideMatrix({
  userId,
  getOverride,
  setOverride,
  clearForUser,
}: UserMatrixProps) {
  const { language } = useAppContext();
  const isRtl = language === "ar";

  const { entries } = useMenuCatalogue();

  // Group the catalogue, preserving the order the groups first appear in
  // (the catalogue is ordered by `displayOrder`, so the group order it
  // implies matches the sidebar's).
  //
  // The entries are also NESTED by `parentKey`, so a child renders under
  // its parent. The nesting is what makes the independence legible: an
  // admin can see that "Samples List" and "Sample Receiving" sit under
  // "Samples" and that each one is overridden on its own.
  //
  // `groupCatalogueByParent` owns the rule, so this screen and the sidebar
  // agree on the structure.
  const groups = useMemo(() => {
    const { roots, childrenOf } = groupCatalogueByParent(entries);

    const rootsByGroup = new Map<string, MenuCatalogueEntry[]>();
    for (const root of roots) {
      const bucket = rootsByGroup.get(root.group);
      if (bucket) bucket.push(root);
      else rootsByGroup.set(root.group, [root]);
    }

    return [...rootsByGroup.entries()].map(([group, groupRoots]) => ({
      group,
      nodes: groupRoots.map((root) => ({
        entry: root,
        children: childrenOf.get(root.key) ?? [],
      })),
    }));
  }, [entries]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" size="sm" onClick={() => clearForUser(userId)}>
          {isRtl ? "إعادة تعيين الكل" : "Reset All Overrides"}
        </Button>
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th className="text-start p-3 font-medium sticky start-0 bg-card z-10 min-w-[180px]">
                  {isRtl ? "عنصر القائمة" : "Menu Item"}
                </th>
                <th className="text-center p-3 font-medium">
                  {isRtl ? "الإعداد" : "Setting"}
                </th>
              </tr>
            </thead>
            <tbody>
              {groups.map(({ group, nodes }) => {
                if (nodes.length === 0) return null;
                // A group the SPA has no bilingual label for renders its
                // raw name rather than nothing.
                const label = MENU_GROUP_LABELS[group];
                return (
                  <Fragment key={group}>
                    <tr className="bg-muted/30">
                      <td
                        colSpan={2}
                        className="p-2 ps-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide"
                      >
                        {label
                          ? isRtl
                            ? label.ar
                            : label.en
                          : group}
                      </td>
                    </tr>
                    {nodes.map((node) => (
                      <Fragment key={node.entry.key}>
                        <OverrideRow
                          entry={node.entry}
                          userId={userId}
                          getOverride={getOverride}
                          setOverride={setOverride}
                          isRtl={isRtl}
                        />
                        {/*
                          The CHILDREN are indented under their parent. Each
                          one carries its OWN override — a parent "Deny"
                          deliberately does not deny its children, because
                          the point of this screen is that the sub-items are
                          granted independently.
                        */}
                        {node.children.map((child) => (
                          <OverrideRow
                            key={child.key}
                            entry={child}
                            userId={userId}
                            getOverride={getOverride}
                            setOverride={setOverride}
                            isRtl={isRtl}
                            isChild
                          />
                        ))}
                      </Fragment>
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

function OverrideButton({
  active,
  onClick,
  labelEn,
  labelAr,
  isRtl,
  tone,
}: {
  active: boolean;
  onClick: () => void;
  labelEn: string;
  labelAr: string;
  isRtl: boolean;
  tone?: "green" | "red";
}) {
  const activeClass =
    tone === "green"
      ? "bg-green-500/15 text-green-700 dark:text-green-400"
      : tone === "red"
        ? "bg-red-500/15 text-red-700 dark:text-red-400"
        : "bg-background text-foreground shadow-sm";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-3 py-1 text-xs font-medium rounded-sm transition-colors ${
        active ? activeClass : "text-muted-foreground hover:text-foreground"
      }`}
    >
      {isRtl ? labelAr : labelEn}
    </button>
  );
}

/**
 * One catalogue key's override row.
 *
 * A child row is INDENTED under its parent so the nesting is visible. The
 * three buttons are the same for parent and child: the override belongs to
 * the key, and the key decides for itself.
 */
function OverrideRow({
  entry,
  userId,
  getOverride,
  setOverride,
  isRtl,
  isChild = false,
}: {
  entry: MenuCatalogueEntry;
  userId: string;
  getOverride: (userId: string, key: string) => "grant" | "deny" | null;
  setOverride: (
    userId: string,
    key: string,
    effect: "grant" | "deny" | null,
  ) => void;
  isRtl: boolean;
  isChild?: boolean;
}) {
  const key = entry.key;
  const current = getOverride(userId, key);

  return (
    <tr className="border-b last:border-b-0">
      <td
        className={`p-3 sticky start-0 bg-card z-10 ${isChild ? "ps-8" : ""}`}
      >
        <div className="flex flex-col">
          <Label className="text-sm font-medium">
            {isRtl ? entry.labelAr : entry.labelEn}
          </Label>
          <span className="text-xs text-muted-foreground font-mono">
            {key}
          </span>
        </div>
      </td>
      <td className="text-center p-3">
        <div className="inline-flex rounded-md border bg-muted/40 p-0.5">
          <OverrideButton
            active={current === null}
            onClick={() => setOverride(userId, key, null)}
            labelEn="Inherit"
            labelAr="حسب الدور"
            isRtl={isRtl}
          />
          <OverrideButton
            active={current === "grant"}
            onClick={() => setOverride(userId, key, "grant")}
            labelEn="Grant"
            labelAr="منح"
            isRtl={isRtl}
            tone="green"
          />
          <OverrideButton
            active={current === "deny"}
            onClick={() => setOverride(userId, key, "deny")}
            labelEn="Deny"
            labelAr="منع"
            isRtl={isRtl}
            tone="red"
          />
        </div>
      </td>
    </tr>
  );
}
