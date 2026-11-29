/**
 * The mock catalogue must cover the seeded work orders' tests.
 *
 * "New from TE" seeds the quotation's lines from the TE's `testRows`, and
 * the picker lists `testMasterData`. A TE test that is missing from that
 * collection cannot be found — the picker said "No tests match your search"
 * for a test the TE itself had named.
 */

import { describe, it, expect } from "vitest";
import { testMasterData } from "@/infrastructure/mock/data/specifications";
import { mockWorkOrders } from "@/infrastructure/mock/data/workOrders";

describe("the mock test catalogue", () => {
  it("covers every test a seeded work order asks for", () => {
    const wanted = mockWorkOrders.flatMap((wo) =>
      wo.testRows.map((r) => r.testRequired?.trim() ?? "").filter(Boolean),
    );
    expect(wanted.length).toBeGreaterThan(0);

    // The picker matches on the test's NAME and PARAMETER, so a catalogue
    // entry whose fields differ from the TE's `testRequired` value would not
    // be found.
    const names = new Set(
      testMasterData.flatMap((t) => [t.testName, t.testParameter]),
    );

    const missing = wanted.filter((name) => !names.has(name));
    expect(missing).toEqual([]);
  });
});
