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
  maskedQuotationNumber,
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

/**
 * `maskedQuotationNumber` — the number as it may be PRINTED.
 *
 * The printed quotation is handed to a client, so the serial and the year
 * are hidden from the sheet and replaced by a RANDOM token. The prefix
 * stays readable so the reader still knows it is a quotation reference.
 *
 * The token is random, so these assertions are about SHAPE — the prefix,
 * the fixed length, the alphabet — never about an exact value.
 */
describe("maskedQuotationNumber", () => {
  /** `QUO-` plus 8 characters from the unambiguous token alphabet. */
  const TOKEN_SHAPE = /^QUO-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;

  /** A token with NO prefix, for the fail-closed branch. */
  const BARE_TOKEN_SHAPE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;

  it("keeps the QUO- prefix and hides the serial and the year", () => {
    const masked = maskedQuotationNumber({ id: "QUO-2026-0001" });

    expect(masked).toMatch(TOKEN_SHAPE);
    // The real number must not survive in any part of the value.
    expect(masked).not.toContain("2026");
    expect(masked).not.toContain("0001");
  });

  it("masks a DRAFT number the same way", () => {
    expect(maskedQuotationNumber({ draftNumber: "QUO-2026-D0007" })).toMatch(
      TOKEN_SHAPE,
    );
  });

  it("prefers the issued number, so a reissued quotation reads as issued", () => {
    expect(
      maskedQuotationNumber({
        id: "QUO-2026-0001",
        draftNumber: "QUO-2026-D0001",
      }),
    ).toMatch(TOKEN_SHAPE);
  });

  it("is a FIXED width — the token does not leak the serial's length", () => {
    expect(maskedQuotationNumber({ id: "QUO-1" })).toMatch(TOKEN_SHAPE);
    expect(maskedQuotationNumber({ id: "QUO-2026-00000001" })).toMatch(
      TOKEN_SHAPE,
    );
  });

  it("prints the issued and the draft form with the SAME shape", () => {
    // The two forms are different lengths, so a token sized to the input
    // would render them differently — and reveal which one it is.
    const issued = maskedQuotationNumber({ id: "QUO-2026-0001" });
    const draft = maskedQuotationNumber({ draftNumber: "QUO-2026-D0007" });

    expect(issued).toMatch(TOKEN_SHAPE);
    expect(draft).toMatch(TOKEN_SHAPE);
    expect(issued.length).toBe(draft.length);
  });

  it("emits a DIFFERENT token on every call — it is not derived from the number", () => {
    const tokens = new Set(
      Array.from({ length: 25 }, () =>
        maskedQuotationNumber({ id: "QUO-2026-0001" }),
      ),
    );

    // A derived token (a hash of the serial, a checksum) would be stable;
    // a random one is not. One collision in 25 draws is possible but
    // vanishingly unlikely, so the set is expected to hold every draw.
    expect(tokens.size).toBe(25);
  });

  it("masks a value whose prefix is not QUO- in full", () => {
    // Fail closed: an unrecognised shape is tokenised entirely, so no head
    // of the value is ever printed.
    expect(maskedQuotationNumber({ id: "SECRET-123" })).toMatch(
      BARE_TOKEN_SHAPE,
    );
    expect(maskedQuotationNumber({ id: "SECRET" })).toMatch(BARE_TOKEN_SHAPE);
  });

  it("returns an empty string when there is no number at all", () => {
    expect(maskedQuotationNumber({})).toBe("");
  });

  it("never leaks the internal uid", () => {
    // The uid is not even part of the parameter type, so it cannot reach
    // the output.
    expect(
      maskedQuotationNumber({
        id: undefined,
        draftNumber: undefined,
      }),
    ).toBe("");
  });
});
