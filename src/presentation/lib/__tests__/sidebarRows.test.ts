/**
 * Unit tests for `buildSidebarRows` — the visibility-aware flatten.
 *
 * ── Why a PURE test ────────────────────────────────────────────────────────
 *
 * This module holds the rule that makes the sub-items independently
 * grantable, and it is pure: no React, no DOM, no storage. So it can be
 * tested directly, without the jsdom/localStorage fragility the component
 * tests have to work around (see the header note in
 * `Sidebar.submenu.test.tsx`).
 *
 * ── The rule under test ────────────────────────────────────────────────────
 *
 * Each key is decided on its OWN merits. A parent that is denied but has
 * granted children is still shown — as a HEADING, not a link.
 */

import { describe, expect, it } from "vitest";

import {
  buildSidebarRows,
  type SidebarRowSpec,
} from "@/presentation/lib/sidebarRows";
import type { NavNode } from "@/presentation/lib/navCatalogue";
import { FlaskConical, FileText, type LucideIcon } from "lucide-react";

function node(
  key: string,
  opts: {
    children?: NavNode[];
    requiredPermission?: string | null;
    href?: string;
  } = {},
): NavNode {
  return {
    key,
    labelEn: key,
    labelAr: key,
    href: opts.href ?? `/${key}`,
    group: "lab",
    displayOrder: 10,
    icon: (FlaskConical as unknown) as LucideIcon,
    requiredPermission: opts.requiredPermission ?? null,
    children: opts.children,
  };
}

/** Build the rows with a visible-set and a permitted-set. */
function rows(
  items: NavNode[],
  visible: string[],
  permitted: string[] = [],
): SidebarRowSpec[] {
  return buildSidebarRows(items, {
    isVisible: (key) => visible.includes(key),
    isPermitted: (n) =>
      !n.requiredPermission || permitted.includes(n.requiredPermission),
  });
}

describe("buildSidebarRows", () => {
  it("emits the parent at depth 0 and its children at depth 1", () => {
    const result = rows(
      [
        node("samples", {
          children: [
            node("samples_list", { href: "/samples" }),
            node("samples_receiving", { href: "/samples/receiving" }),
          ],
        }),
      ],
      ["samples", "samples_list", "samples_receiving"],
    );

    expect(result.map((r) => [r.key, r.depth])).toEqual([
      ["samples", 0],
      ["samples_list", 1],
      ["samples_receiving", 1],
    ]);
    expect(result[0].isHeading).toBe(false);
    expect(result[0].isPromoted).toBe(false);
  });

  it("keeps a granted child when the parent is denied, and heads the group", () => {
    const result = rows(
      [
        node("samples", {
          children: [
            node("samples_list", { href: "/samples" }),
            node("samples_receiving", { href: "/samples/receiving" }),
          ],
        }),
      ],
      ["samples_receiving"],
    );

    // The parent survives as a HEADING — it labels the group but links
    // nowhere, because its own capability was not granted.
    expect(result.map((r) => r.key)).toEqual(["samples", "samples_receiving"]);
    expect(result[0].isHeading).toBe(true);
    expect(result[0].isPromoted).toBe(true);
    expect(result[0].depth).toBe(0);

    // The granted child keeps its own key and hangs under the parent.
    expect(result[1].depth).toBe(1);
    expect(result[1].parentKey).toBe("samples");
    expect(result[1].isHeading).toBe(false);
  });

  it("drops the whole group when neither the parent nor a child is granted", () => {
    const result = rows(
      [
        node("samples", {
          children: [node("samples_receiving", { href: "/samples/receiving" })],
        }),
      ],
      [],
    );

    expect(result).toEqual([]);
  });

  it("filters the children independently of the parent", () => {
    // The parent is granted, "Samples List" is not, "Sample Receiving" is.
    const result = rows(
      [
        node("samples", {
          children: [
            node("samples_list", { href: "/samples" }),
            node("samples_receiving", { href: "/samples/receiving" }),
          ],
        }),
      ],
      ["samples", "samples_receiving"],
    );

    expect(result.map((r) => r.key)).toEqual(["samples", "samples_receiving"]);
    expect(result[0].isHeading).toBe(false);
  });

  it("applies the permission filter to the parent and to each child separately", () => {
    const result = rows(
      [
        node("samples", {
          requiredPermission: "samples.read",
          children: [
            node("samples_receiving", {
              href: "/samples/receiving",
              requiredPermission: "samples.write",
            }),
          ],
        }),
      ],
      ["samples", "samples_receiving"],
      ["samples.write"], // the parent lacks `samples.read`
    );

    // The parent is dropped by the permission filter, but the child is
    // permitted — so the child survives and the parent heads the group.
    expect(result.map((r) => r.key)).toEqual(["samples", "samples_receiving"]);
    expect(result[0].isHeading).toBe(true);
  });

  it("drops a child the permission filter denies", () => {
    const result = rows(
      [
        node("samples", {
          requiredPermission: "samples.read",
          children: [
            node("samples_receiving", {
              href: "/samples/receiving",
              requiredPermission: "samples.write",
            }),
          ],
        }),
      ],
      ["samples", "samples_receiving"],
      ["samples.read"], // the child lacks `samples.write`
    );

    expect(result.map((r) => r.key)).toEqual(["samples"]);
    expect(result[0].isHeading).toBe(false);
  });

  it("preserves the tree's order", () => {
    const result = rows(
      [
        node("dashboard", { href: "/dashboard" }),
        node("samples", {
          children: [node("samples_receiving", { href: "/samples/receiving" })],
        }),
        node("workflow", { href: "/workflow" }),
      ],
      ["dashboard", "samples", "samples_receiving", "workflow"],
    );

    expect(result.map((r) => r.key)).toEqual([
      "dashboard",
      "samples",
      "samples_receiving",
      "workflow",
    ]);
  });

  it("carries the label and icon through to the row", () => {
    const parent: NavNode = {
      ...node("samples"),
      labelEn: "Samples",
      labelAr: "العينات",
      icon: (FileText as unknown) as LucideIcon,
    };

    const result = rows([parent], ["samples"]);

    expect(result[0].labelEn).toBe("Samples");
    expect(result[0].labelAr).toBe("العينات");
    expect(result[0].icon).toBe(FileText);
  });

  it("marks a depth-1 row with the parent it hangs under", () => {
    const result = rows(
      [
        node("samples", {
          children: [node("samples_receiving", { href: "/samples/receiving" })],
        }),
      ],
      ["samples", "samples_receiving"],
    );

    expect(result[0].parentKey).toBeNull();
    expect(result[1].parentKey).toBe("samples");
  });
});
