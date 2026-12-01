/**
 * The line-items table's layout contract.
 *
 * The bug this file pins: the printed quotation's items table is
 * `table-fixed`, so a cell can never be wider than its declared share. Long
 * free text had no word-breaking, so it SPILLED over the neighbouring
 * column instead of wrapping — two columns' content printed on top of each
 * other.
 *
 * The fix has three parts, and all three must hold:
 *
 *   1. The free-text columns get enough room, and their cells carry
 *      `break-words` (pinned in `quotation-preview-items.test.tsx`).
 *   2. The widths sum to exactly 100%, because a fixed-layout table whose
 *      columns overflow their container is its own kind of defect.
 *   3. EVERY OTHER column is still wide enough for the value it holds.
 *      Those cells have no `break-words` — a numeric column that is too
 *      narrow overflows exactly the way the prose column used to. This is
 *      the rule that bit the first attempt at the rebalance: `total` and
 *      `vat` were squeezed below the width of a five-digit amount.
 *
 * These are pure values, so this file runs in the `node` environment — no
 * jsdom, no React.
 */

import { describe, expect, it } from "vitest";
import {
  ITEM_TABLE_COLUMNS,
  ITEM_TABLE_TEXT_COLUMN_KEYS,
  ITEM_TABLE_WIDTH_TOTAL,
} from "../QuotationPreview";

const widthOf = (key: string): number => {
  const column = ITEM_TABLE_COLUMNS.find((c) => c.key === key);
  if (!column) throw new Error(`no column "${key}"`);
  return Number.parseFloat(column.width);
};

// ── The page's geometry ───────────────────────────────────────────────────
//
// A4 is 210mm wide = 794px at 96dpi. The page body carries `px-5` (20px
// each side), so the table's content width is 754px.
const A4_WIDTH_PX = 794;
const PAGE_PADDING_PX = 40;
const CONTENT_WIDTH_PX = A4_WIDTH_PX - PAGE_PADDING_PX;

/**
 * The cell padding, per kind of column.
 *
 * The prose cells carry `px-1` (4px each side) and the numeric cells
 * `px-0.5` (2px each side). The numeric cells are the ones that must fit a
 * value on ONE line, so they get the tighter padding — the 4px that the
 * difference is worth is what buys the money columns their share.
 */
const TEXT_CELL_PADDING_PX = 8;
const NUMERIC_CELL_PADDING_PX = 4;

/**
 * A monospace character at 10px is ~0.6em wide.
 *
 * The numeric cells use `font-mono text-[10px]`, so this is the advance
 * width that decides whether a number fits its column.
 */
const MONO_ADVANCE_PX = 10 * 0.6;

/** The text area inside a column, in pixels. */
const textAreaPx = (key: string): number => {
  const padding = ITEM_TABLE_TEXT_COLUMN_KEYS.includes(key as never)
    ? TEXT_CELL_PADDING_PX
    : NUMERIC_CELL_PADDING_PX;
  return (CONTENT_WIDTH_PX * widthOf(key)) / 100 - padding;
};

/**
 * The longest value each non-prose column is expected to hold.
 *
 * These are the values that must fit on ONE line. `formatNumber` uses
 * `toLocaleString`, so a five-digit amount renders as `12,500.00` — nine
 * characters. The `code` column holds a test code, whose longest form in
 * the catalogue is nine characters (`TC-MB-001`).
 */
const EXPECTED_CONTENT: Record<string, string> = {
  code: "TC-MB-001",
  quantity: "99",
  unitPrice: "1,250.00",
  discount: "10%",
  total: "12,500.00",
  vatPct: "15%",
  vat: "1,875.00",
  vatTotal: "14,375.00",
};

/**
 * The money columns' HEADINGS, in the Arabic and English the document
 * prints for each.
 *
 * The headings are STACKED — the Arabic on one line, the English on the
 * next — so a heading fits its column when the WIDER of the two fits. This
 * is the rule that catches the header overflow: at 5% the "VAT %" column
 * is 34px wide, and its two labels wrapped mid-word into "V A T" and
 * "الإجمالي %" — headings that read as typos rather than as labels.
 *
 * The Arabic advances ~0.55em at 10px (the heading's Arabic size) and the
 * English ~0.7em at 9px (uppercase, with the 0.12em tracking).
 */
const MONEY_HEADINGS: Record<string, { ar: string; en: string }> = {
  discount: { ar: "الخصم %", en: "Disc" },
  total: { ar: "الإجمالي", en: "Total" },
  vatPct: { ar: "ضريبة %", en: "VAT %" },
  vat: { ar: "الضريبة", en: "VAT" },
  vatTotal: { ar: "بالضريبة", en: "Total VAT" },
};

const ARABIC_ADVANCE_PX = 10 * 0.55;
const ENGLISH_HEADING_ADVANCE_PX = 9 * 0.7;

/** The width the wider of the two stacked heading labels needs. */
const headingPx = (heading: { ar: string; en: string }): number =>
  Math.max(
    [...heading.ar].length * ARABIC_ADVANCE_PX,
    [...heading.en].length * ENGLISH_HEADING_ADVANCE_PX,
  );

/**
 * The row-number column must hold the row's index.
 *
 * It is not monospace (it is the plain centred row number), so it is
 * measured against the same conservative advance. Three digits covers a
 * quotation with up to 999 line items.
 */
const MAX_ROW_INDEX_DIGITS = 3;

describe("line-items table — column widths", () => {
  it("declares exactly 11 columns", () => {
    // #, code, name, description, qty, unit price, disc, total, vat %, vat,
    // total (vat). The <thead> and every body row must match this count.
    expect(ITEM_TABLE_COLUMNS).toHaveLength(11);
  });

  it("sums to exactly 100%", () => {
    // A fixed-layout table whose columns sum to more than 100% overflows its
    // container; one that sums to less leaves a gap on the right.
    expect(ITEM_TABLE_WIDTH_TOTAL).toBe(100);
  });

  it("fits the value every non-prose column holds on one line", () => {
    // THE load-bearing rule. A numeric column with no `break-words` that is
    // too narrow overflows into its neighbour — the same defect the prose
    // column had. A test code that breaks reads as a DIFFERENT code.
    for (const [key, value] of Object.entries(EXPECTED_CONTENT)) {
      const available = textAreaPx(key);
      const needed = value.length * MONO_ADVANCE_PX;
      expect(
        available,
        `column "${key}" is ${available.toFixed(0)}px but "${value}" needs ${needed.toFixed(0)}px`,
      ).toBeGreaterThanOrEqual(needed);
    }
  });

  it("fits the row number in the # column", () => {
    // The row index is the one value every row carries. At 2% the column's
    // text area held only two digits, so a quotation with ten or more line
    // items pushed the index into the Product Code column.
    const available = textAreaPx("no");
    const digits = Math.floor(available / MONO_ADVANCE_PX);

    expect(digits).toBeGreaterThanOrEqual(MAX_ROW_INDEX_DIGITS);
  });

  it("fits every money column's heading on one line", () => {
    // The heading is the FIRST thing that overflows a column, and it is
    // what a reader sees before any value. A heading that wraps mid-word
    // ("V A T", "الإجمالي %") reads as a typo, and because the heading
    // cells carry `text-center` it also spills into the neighbouring
    // column — the columns' labels were colliding with each other.
    //
    // The headings are stacked, so the column must fit the WIDER of the
    // two labels plus the cell's padding.
    for (const [key, heading] of Object.entries(MONEY_HEADINGS)) {
      const padding = ITEM_TABLE_TEXT_COLUMN_KEYS.includes(key as never)
        ? TEXT_CELL_PADDING_PX
        : NUMERIC_CELL_PADDING_PX;
      const available = (CONTENT_WIDTH_PX * widthOf(key)) / 100 - padding;
      const needed = headingPx(heading);

      expect(
        available,
        `column "${key}" is ${available.toFixed(0)}px but the heading needs ${needed.toFixed(0)}px`,
      ).toBeGreaterThanOrEqual(needed);
    }
  });

  it("gives every column a positive width", () => {
    for (const column of ITEM_TABLE_COLUMNS) {
      expect(Number.parseFloat(column.width)).toBeGreaterThan(0);
    }
  });

  it("gives the two prose columns at least 18% each", () => {
    // `name` and `description` are where overflow actually happens — a test
    // name and a BDM-typed description. The `code` column is excluded: it
    // holds a short test code, not prose.
    expect(widthOf("name")).toBeGreaterThanOrEqual(18);
    expect(widthOf("description")).toBeGreaterThanOrEqual(18);
  });

  it("keeps the narrowest money column wide enough for its value", () => {
    // QTY and VAT % hold 1-2 digit values; 4% and 5% are ample. The
    // regression this guards against is re-tightening a money column and
    // re-introducing the spill.
    expect(widthOf("quantity")).toBeGreaterThanOrEqual(4);
    expect(widthOf("vatPct")).toBeGreaterThanOrEqual(5);
  });

  it("leaves the biggest money column room for a big amount", () => {
    // The money column that carries the biggest number on the page. Under
    // the current widths that is `vatTotal` (9%) — the "Total (VAT)" column
    // holds `total + vat`, the largest figure in the row. `total` is 8%.
    //
    // The guarantee that matters is not this width but the one above: every
    // money column fits the value it holds on one line. This assertion
    // exists so the widest money column keeps enough slack to hold a
    // five-digit amount with room to spare.
    const widestMoney = Math.max(
      ...ITEM_TABLE_COLUMNS.filter(
        (c) => !ITEM_TABLE_TEXT_COLUMN_KEYS.includes(c.key as never) && c.key !== "no",
      ).map((c) => Number.parseFloat(c.width)),
    );

    // 9% of 754px less the numeric padding = 64px, against a
    // `14,375.00` value that needs 54px.
    expect(widthOf("vatTotal")).toBeGreaterThanOrEqual(9);
    expect(widestMoney).toBeGreaterThanOrEqual(9);
  });

  it("does not let the money columns dominate the table", () => {
    // The seven numeric columns used to take 60% of the table while the
    // three prose columns took 37%. The rebalance moved the surplus to the
    // prose columns; the money share must stay below 55%.
    const money = ITEM_TABLE_COLUMNS.filter(
      (c) => !ITEM_TABLE_TEXT_COLUMN_KEYS.includes(c.key as never) && c.key !== "no",
    ).reduce((sum, c) => sum + Number.parseFloat(c.width), 0);

    expect(money).toBeLessThan(55);
  });

  it("keeps the prose columns at least as wide as they were before the rebalance", () => {
    // The old widths were: name 16%, description 10%. Both carry prose and
    // both got wider. The `code` column is deliberately NOT in this list: it
    // holds a short test code (e.g. `TC-MB-001`), so it was over-wide at 11%
    // and was narrowed to 8% to feed the prose columns.
    expect(widthOf("name")).toBeGreaterThanOrEqual(16);
    expect(widthOf("description")).toBeGreaterThanOrEqual(10);
  });

  it("gives the prose group more room than it had before the rebalance", () => {
    // The rebalance's whole point: the columns that overflow must end up
    // with more space than they had. The prose group (code + name +
    // description) was 37% before; it must now be larger.
    //
    // The money group stays the larger one in TOTAL — there are seven money
    // columns against three text columns — but it must have SHRUNK, because
    // the surplus was taken from it.
    const text = ITEM_TABLE_TEXT_COLUMN_KEYS.reduce(
      (sum, key) => sum + widthOf(key),
      0,
    );
    const money = ITEM_TABLE_COLUMNS.filter(
      (c) => !ITEM_TABLE_TEXT_COLUMN_KEYS.includes(c.key as never) && c.key !== "no",
    ).reduce((sum, c) => sum + Number.parseFloat(c.width), 0);

    // Before the rebalance: text 37%, money 60%.
    expect(text).toBeGreaterThan(37);
    expect(money).toBeLessThan(60);
  });

  it("gives each prose column more room than any single money column", () => {
    // The per-column rule: no single prose column is squeezed below what a
    // money column gets. `name` at 22% and `description` at 18% against the
    // widest money column at 9% — the columns that overflow have more room
    // than the widest number.
    const widestMoney = Math.max(
      ...ITEM_TABLE_COLUMNS.filter(
        (c) => !ITEM_TABLE_TEXT_COLUMN_KEYS.includes(c.key as never) && c.key !== "no",
      ).map((c) => Number.parseFloat(c.width)),
    );

    expect(widthOf("name")).toBeGreaterThanOrEqual(widestMoney);
    expect(widthOf("description")).toBeGreaterThanOrEqual(widestMoney);
  });
});

describe("line-items table — text columns", () => {
  it("names exactly the three free-text columns", () => {
    expect([...ITEM_TABLE_TEXT_COLUMN_KEYS]).toEqual([
      "code",
      "name",
      "description",
    ]);
  });

  it("names only columns that exist", () => {
    const keys = ITEM_TABLE_COLUMNS.map((c) => c.key);
    for (const key of ITEM_TABLE_TEXT_COLUMN_KEYS) {
      expect(keys).toContain(key);
    }
  });
});
