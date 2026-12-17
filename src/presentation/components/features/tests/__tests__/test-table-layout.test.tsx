/**
 * @vitest-environment jsdom
 *
 * The sample detail page's Test List — its layout contract and the doubled
 * name fix.
 *
 * ── What this pins ─────────────────────────────────────────────────────────
 *
 * TWO defects are pinned here.
 *
 * 1. THE DOUBLED NAME. A handful of catalogue rows were seeded with the
 *    name stored TWICE in one cell, and the API's per-parameter row carries
 *    only ONE name field — which the SPA uses as both the test name and the
 *    parameter name. So the row printed the same text twice, separated by a
 *    "/". `testRowLabels()` collapses the doubled string and returns a
 *    `null` parameter when there is nothing to separate, so the row renders
 *    the name ONCE.
 *
 * 2. THE HORIZONTAL SCROLL. The table's nine fixed-pixel columns were
 *    wider than the viewport, so the user had to scroll left and right.
 *    The fix is `table-fixed` plus a percentage `<colgroup>`: the columns
 *    are then sized by their SHARE of the table, so a long test name WRAPS
 *    instead of stretching the table.
 *
 * ── Why the widths are checked as GEOMETRY, not as pixels ─────────────────
 *
 * `table-fixed` gives a cell exactly its column's share and never more, so
 * the layout question is not "how many pixels is this column" but "is this
 * column's SHARE big enough for the value it holds". That is a pure
 * arithmetic question, and the answer does not depend on the viewport — which
 * is exactly why the table can be guaranteed never to scroll sideways.
 */

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { TestTable, TEST_TABLE_COLUMNS } from "../TestTable";
import { AppProvider } from "@/presentation/providers/AppContext";
import { testRowLabels } from "@/shared/lib/doubled-name";

/**
 * The permission set is stubbed at the HOOK boundary.
 *
 * `usePermissions` resolves the set through `useMyPermissions()` — a
 * TanStack query gated on `isApiEnabled()`. Without a stub it would reach
 * the real backend from a test.
 */
const { mockUsePermissions } = vi.hoisted(() => ({
  mockUsePermissions: vi.fn(),
}));

vi.mock("@/presentation/hooks/usePermissions", async () => {
  const actual = await vi.importActual<
    typeof import("@/presentation/hooks/usePermissions")
  >("@/presentation/hooks/usePermissions");
  return { ...actual, usePermissions: mockUsePermissions };
});

/**
 * The analyst lookup is stubbed too.
 *
 * `useTestAnalysts` reads the staff directory through the auth context's
 * token, so it would need a whole `AuthProvider` around it. The analyst's
 * name is not what this file is about — the layout and the name are.
 */
vi.mock("@/presentation/hooks/useTestAnalysts", () => ({
  useTestAnalysts: () => ({ summary: "Test Analyst", analysts: [] }),
}));

mockUsePermissions.mockReturnValue({
  permissions: new Set(["tests.read", "tests.write"]),
  has: (key: string) => key === "tests.read" || key === "tests.write",
  hasAny: (...keys: string[]) => keys.some((k) => k.startsWith("tests.")),
  isResolved: true,
  isSuperadmin: false,
});

/** The width of a column, in percent. */
const widthOf = (key: string): number => {
  const column = TEST_TABLE_COLUMNS.find((c) => c.key === key);
  if (!column) throw new Error(`no column "${key}"`);
  return Number.parseFloat(column.width);
};

/**
 * The action column's three buttons.
 *
 * They are 32px (`h-8 w-8`), not the shared `size="icon"` 36px. Three
 * 36px buttons plus their gaps needed 132px, which did not fit in the
 * action column without forcing the whole table past the viewport.
 */
const ACTION_BUTTONS = 3;
const ACTION_BUTTON_PX = 32;
const ACTION_GAP_PX = 2;
const ACTION_PADDING_PX = 8;
const ACTION_CELL_PADDING_PX = 16; // `p-2` on the `TableCell`

/**
 * The narrowest viewport the table is expected to work in.
 *
 * 1280px is the width the user reported the problem at.
 */
const MIN_VIEWPORT_PX = 1280;

describe("the test list table — column geometry", () => {
  it("declares exactly 4 columns", () => {
    // select, name, status, actions.
    //
    // Limit, Result, Unit, MU and Reference are NOT here — all five live in
    // the row's expanded panel, so the summary row carries only the verdict.
    expect(TEST_TABLE_COLUMNS).toHaveLength(4);
  });

  it("sums to exactly 100%", () => {
    // A fixed-layout table whose columns sum to more than 100% overflows its
    // container; one that sums to less leaves a gap on the right.
    const total = TEST_TABLE_COLUMNS.reduce(
      (sum, c) => sum + Number.parseFloat(c.width),
      0,
    );
    expect(total).toBe(100);
  });

  it("gives every column a positive width", () => {
    for (const column of TEST_TABLE_COLUMNS) {
      expect(Number.parseFloat(column.width)).toBeGreaterThan(0);
    }
  });

  it("fits the three action buttons into the action column", () => {
    // The rule that bit the first attempt: the buttons were the shared
    // `size="icon"` 36px, so three of them plus gaps needed 132px — wider
    // than the action column allowed, and the overflow pushed the table
    // into a horizontal scroll.
    const available =
      (MIN_VIEWPORT_PX * widthOf("actions")) / 100 - ACTION_CELL_PADDING_PX;
    const needed =
      ACTION_BUTTONS * ACTION_BUTTON_PX +
      (ACTION_BUTTONS - 1) * ACTION_GAP_PX +
      ACTION_PADDING_PX;

    expect(available).toBeGreaterThanOrEqual(needed);
  });

  it("gives the name column the largest share", () => {
    // The name is the row's identity and the longest value in it. It must
    // be the widest column, and wide enough that a long name wraps in a
    // readable number of lines rather than one word per line.
    const widest = Math.max(
      ...TEST_TABLE_COLUMNS.map((c) => Number.parseFloat(c.width)),
    );
    expect(widthOf("name")).toBe(widest);
    expect(widthOf("name")).toBeGreaterThanOrEqual(30);
  });
});

describe("the test list table — rendering", () => {
  const DOUBLED =
    "Analysis of Hydroxy-methyl-furfural (HMF) in Honey" +
    "Analysis of Hydroxy-methyl-furfural (HMF) in Honey";

  /** A test whose parameter carries the doubled catalogue name. */
  const test = {
    id: "T-1",
    sampleId: "FD-2026-0001",
    name: DOUBLED,
    category: "Microbiology",
    method: "ISO 10523",
    assignedTo: null,
    assignedAnalysts: [],
    reviewStatus: "draft" as const,
    parameters: [
      {
        id: "P-1",
        name: DOUBLED,
        value: "0",
        unit: "CFU/g",
        min: null,
        max: 0,
        mu: "±0.05",
        reference: "Standard Methods 9222B",
        status: "pass" as const,
      },
    ],
    reviewHistory: [],
    approvals: { lab_supervisor: null, tech_manager: null, qa: null },
    createdAt: "2026-01-05T00:00:00.000Z",
    updatedAt: "2026-01-05T00:00:00.000Z",
  };

  function renderTable() {
    return render(
      <AppProvider>
        <TestTable tests={[test] as never} onViewTest={() => {}} />
      </AppProvider>,
    );
  }

  it("renders the doubled name ONCE, with no separator", () => {
    renderTable();

    // The collapsed name appears exactly once — not twice, and not once
    // followed by a "/".
    expect(
      screen.getAllByText(
        "Analysis of Hydroxy-methyl-furfural (HMF) in Honey",
      ),
    ).toHaveLength(1);

    // No doubled text anywhere on screen.
    expect(screen.queryByText(DOUBLED)).toBeNull();
  });

  it("renders the name cell without a truncate class", () => {
    // `truncate` sets `white-space:nowrap`, and `break-words` does NOT
    // undo it — so a cell carrying both keeps the truncation and a long
    // name is cut off rather than wrapped.
    const { container } = renderTable();

    // The name sits in a `<span>`; the cell is its `<td>` ancestor. The
    // wrapping class lives on the SPAN, and the cell must not carry
    // `truncate` either.
    const nameSpan = container.querySelector(
      "tbody td span.font-medium.break-words",
    );
    expect(nameSpan).toBeTruthy();
    expect(nameSpan?.textContent).toBe(
      "Analysis of Hydroxy-methyl-furfural (HMF) in Honey",
    );
    expect(nameSpan?.className).not.toContain("truncate");

    const nameCell = nameSpan?.closest("td");
    expect(nameCell).toBeTruthy();
    expect(nameCell?.className).not.toContain("truncate");

    // Nothing anywhere in the row may carry `truncate` on the name.
    expect(container.querySelector("tbody td.truncate")).toBeNull();
  });

  it("uses a fixed layout with a colgroup", () => {
    const { container } = renderTable();

    const table = container.querySelector("table");
    expect(table?.className).toContain("table-fixed");

    const cols = container.querySelectorAll("colgroup col");
    expect(cols).toHaveLength(4);
  });

  it("renders one header cell per declared column", () => {
    const { container } = renderTable();

    const heads = container.querySelectorAll("thead th");
    expect(heads).toHaveLength(TEST_TABLE_COLUMNS.length);
  });

  it("does not put any analytical value in the summary row", () => {
    // All five live in the expanded panel. Only Status stays on top.
    const { container } = renderTable();

    const headerText = Array.from(
      container.querySelectorAll("thead th"),
    ).map((th) => th.textContent?.trim());

    for (const absent of ["Limit", "Result", "Unit", "MU", "Reference"]) {
      expect(headerText).not.toContain(absent);
    }
    expect(headerText).toContain("Status");
  });

  it("does not let a cell carry whitespace-nowrap", () => {
    // A fixed-layout cell that refuses to wrap SPILLS into the neighbouring
    // column instead — the same defect the printed quotation's items table
    // had. Every cell in the row must be allowed to wrap.
    const { container } = renderTable();

    const cells = Array.from(container.querySelectorAll("tbody td"));
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) {
      expect(cell.className).not.toContain("whitespace-nowrap");
    }
  });

  it("keeps the action buttons small enough to fit", () => {
    const { container } = renderTable();

    // The action column's buttons are the ones carrying an action title
    // (View / Edit / Delete). The method badge and the approval-chain
    // chip are NOT action buttons.
    const ACTION_TITLES = ["View", "Edit", "Delete"];
    const buttons = Array.from(container.querySelectorAll("tbody button"))
      .filter((b) => ACTION_TITLES.includes(b.getAttribute("title") ?? ""));

    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(button.className).toContain("h-8");
      expect(button.className).toContain("w-8");
    }
  });

  it("aligns the header to the reading direction's start", () => {
    // The physical `text-left` the primitive bakes in must be gone —
    // tailwind-merge removes it, so exactly one text-align survives.
    const { container } = renderTable();

    const headCells = Array.from(container.querySelectorAll("thead th"));
    // select(0), name(1), status(2), actions(3).
    expect(headCells[1]?.className).toContain("text-start");
    expect(headCells[1]?.className).not.toContain("text-left");
    expect(headCells[2]?.className).toContain("text-start");
  });

  it("spans the expanded panel across every column once expanded", () => {
    const { container } = renderTable();

    // The panel only exists once the row is expanded.
    const row = container.querySelector("tbody tr");
    expect(row).toBeTruthy();
    fireEvent.click(row as HTMLElement);

    // The expanded panel's cell must span the whole table — with 4 columns
    // a `colSpan={7}` would be wrong.
    const expanded = container.querySelector("tbody tr.bg-muted\\/10 td");
    expect(expanded?.getAttribute("colspan")).toBe("4");
  });

  /**
   * Expand the first parameter row and return its panel.
   *
   * Every query below is SCOPED to the returned container rather than taken
   * from `screen`. This file has no `globals: true`, so React Testing
   * Library's automatic `cleanup()` is never registered — every earlier
   * `renderTable()` in the file is still mounted, and a `screen.getAllByText`
   * would count each of them.
   */
  function expandFirstRow(container: HTMLElement): HTMLElement {
    const row = container.querySelector("tbody tr");
    expect(row).toBeTruthy();
    fireEvent.click(row as HTMLElement);

    const panel = container.querySelector("tbody tr.bg-muted\\/10");
    expect(panel).toBeTruthy();
    return panel as HTMLElement;
  }

  /**
   * How many LEAF elements carry exactly this text.
   *
   * `children.length === 0` matters: `StatusBadge` renders `<div>pass</div>`
   * inside a `<td>`, so both the cell and the badge have the same
   * `textContent` and a naive count would see two copies of one status.
   */
  function countText(root: HTMLElement, text: string): number {
    return Array.from(root.querySelectorAll("td, th, div, span")).filter(
      (el) => el.children.length === 0 && el.textContent?.trim() === text,
    ).length;
  }

  it("shows ALL FIVE values in the expanded panel", () => {
    // The split the user asked for: every analytical value below, Status
    // above. This is the assertion that fails if a value drifts back up into
    // the summary row, or if the panel loses one.
    const { container } = renderTable();
    const panel = expandFirstRow(container);

    const panelHeaders = Array.from(panel.querySelectorAll("th")).map((th) =>
      th.textContent?.trim(),
    );
    expect(panelHeaders).toEqual([
      "Limit",
      "Result",
      "Unit",
      "MU",
      "Reference",
    ]);
  });

  it("shows the parameter's status ONCE, in the summary row", () => {
    // Status is the one value that stays on top. The fixture's parameter
    // carries `status: "pass"`, and `StatusBadge` renders the label
    // verbatim because `pass` has no entry in `STATUS_LABELS`.
    const { container } = renderTable();
    const panel = expandFirstRow(container);

    // Once in the summary row, never in the panel.
    expect(countText(container, "pass")).toBe(1);
    expect(countText(panel, "pass")).toBe(0);

    // …and the panel has no Status column at all.
    const panelHeaders = Array.from(panel.querySelectorAll("th")).map((th) =>
      th.textContent?.trim(),
    );
    expect(panelHeaders).not.toContain("Status");
  });

  it("shows each analytical value ONCE, and only in the panel", () => {
    // The duplication this whole change exists to remove: each value must
    // appear exactly once on screen, and that once must be inside the
    // expanded panel — never in the summary row above it.
    const { container } = renderTable();
    const panel = expandFirstRow(container);

    // `max: 0`, `min: null` → the half-open "≤ 0 CFU/g". The limit renders
    // through `formatLimit`, so this is the exact string it produces.
    expect(countText(container, "≤ 0 CFU/g")).toBe(1);
    expect(countText(container, "Standard Methods 9222B")).toBe(1);
    expect(countText(container, "±0.05")).toBe(1);

    // All three are inside the panel…
    expect(countText(panel, "≤ 0 CFU/g")).toBe(1);
    expect(countText(panel, "Standard Methods 9222B")).toBe(1);
    expect(countText(panel, "±0.05")).toBe(1);

    // …and the summary row's own cells hold none of them. `summaryRow` is
    // the FIRST row; the panel is the second.
    const summaryRow = container.querySelector("tbody tr") as HTMLElement;
    expect(countText(summaryRow, "≤ 0 CFU/g")).toBe(0);
    expect(countText(summaryRow, "Standard Methods 9222B")).toBe(0);
    expect(countText(summaryRow, "±0.05")).toBe(0);
  });
});

describe("testRowLabels — the doubled name at the render site", () => {
  it("collapses a doubled name and drops the redundant parameter", () => {
    const doubled =
      "Analysis of Hydroxy-methyl-furfural (HMF) in Honey" +
      "Analysis of Hydroxy-methyl-furfural (HMF) in Honey";

    expect(testRowLabels(doubled, doubled)).toEqual({
      test: "Analysis of Hydroxy-methyl-furfural (HMF) in Honey",
      parameter: null,
    });
  });

  it("keeps a distinct parameter name", () => {
    expect(testRowLabels("Microbiological analysis", "E.coli")).toEqual({
      test: "Microbiological analysis",
      parameter: "E.coli",
    });
  });
});
