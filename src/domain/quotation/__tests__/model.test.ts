/**
 * `quotationsForWorkOrder` — the "already quoted" index.
 *
 * WHY THIS EXISTS: the "New from TE" dialog lists approved Technical
 * Evaluations. A TE that already produced a quotation must NOT vanish from
 * that list — a row that silently disappears reads as lost work — so the
 * dialog MARKS it instead of hiding it. This file pins the grouping rule
 * that makes the marker correct.
 *
 * Node environment on purpose: this is a pure function, and the jsdom
 * `localStorage` failures are a known Node v26 issue in this repo.
 */

import { describe, expect, it } from "vitest";
import {
  quotationsForWorkOrder,
  quotationNumber,
  type Quotation,
} from "@/domain/quotation/model";

function quotation(patch: Partial<Quotation> & { id?: string }): Quotation {
  return {
    id: "QUO-2026-0001",
    draftId: "uid-1",
    clientId: "C001",
    clientSnapshot: { nameEn: "Probe Client" },
    status: "issued",
    lineItems: [],
    subtotal: 0,
    discountType: "percent",
    discountValue: 0,
    discountAmount: 0,
    vatRate: 0.15,
    vatAmount: 0,
    total: 0,
    issueDate: "2026-01-01",
    validUntil: "2026-02-01",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    createdBy: "probe",
    ...patch,
  };
}

describe("quotationsForWorkOrder", () => {
  it("returns only the quotations raised from that TE", () => {
    const found = quotationsForWorkOrder(
      [
        quotation({ id: "QUO-2026-0001", workOrderId: "WO-1" }),
        quotation({ id: "QUO-2026-0002", workOrderId: "WO-2" }),
        quotation({ id: "QUO-2026-0003", workOrderId: "WO-1" }),
        // A quotation with no source TE at all.
        quotation({ id: "QUO-2026-0004" }),
      ],
      "WO-1",
    );

    // Same timestamp → the higher number wins, so the order is stable.
    expect(found.map((q) => q.id)).toEqual([
      "QUO-2026-0003",
      "QUO-2026-0001",
    ]);
  });

  it("puts issued quotations before drafts", () => {
    const found = quotationsForWorkOrder(
      [
        quotation({
          id: "QUO-2026-D0007",
          draftNumber: "QUO-2026-D0007",
          status: "draft",
          workOrderId: "WO-1",
        }),
        quotation({ id: "QUO-2026-0001", status: "issued", workOrderId: "WO-1" }),
      ],
      "WO-1",
    );

    expect(found.map((q) => q.status)).toEqual(["issued", "draft"]);
  });

  it("puts the newest of a group first", () => {
    const found = quotationsForWorkOrder(
      [
        quotation({
          id: "QUO-2026-0001",
          updatedAt: "2026-01-01T00:00:00.000Z",
          workOrderId: "WO-1",
        }),
        quotation({
          id: "QUO-2026-0002",
          updatedAt: "2026-06-01T00:00:00.000Z",
          workOrderId: "WO-1",
        }),
      ],
      "WO-1",
    );

    expect(found.map((q) => q.id)).toEqual([
      "QUO-2026-0002",
      "QUO-2026-0001",
    ]);
  });

  it("returns nothing for a TE that was never quoted", () => {
    const found = quotationsForWorkOrder(
      [quotation({ id: "QUO-2026-0001", workOrderId: "WO-9" })],
      "WO-1",
    );

    expect(found).toEqual([]);
  });

  it("does not mutate the list it was given", () => {
    const quotations = [
      quotation({
        id: "QUO-2026-D0007",
        status: "draft",
        workOrderId: "WO-1",
      }),
      quotation({ id: "QUO-2026-0001", status: "issued", workOrderId: "WO-1" }),
    ];
    const before = quotations.map((q) => q.id);

    quotationsForWorkOrder(quotations, "WO-1");

    expect(quotations.map((q) => q.id)).toEqual(before);
  });
});

describe("quotationNumber", () => {
  it("prefers the issued number over the draft number", () => {
    expect(
      quotationNumber({ id: "QUO-2026-0001", draftNumber: "QUO-2026-D0001" }),
    ).toBe("QUO-2026-0001");
  });

  it("falls back to the draft number", () => {
    expect(quotationNumber({ draftNumber: "QUO-2026-D0001" })).toBe(
      "QUO-2026-D0001",
    );
  });
});
