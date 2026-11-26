/**
 * Quotation numbering — the organised identifiers shown in the list, on the
 * printed document and in the PDF filename.
 *
 * ── Why this file exists ───────────────────────────────────────────────────
 *
 * A quotation carries THREE identifiers, and confusing them is a real
 * defect surface:
 *
 *   id           `QUO-YYYY-NNNN`   the issued number — what the client sees
 *   draftNumber  `QUO-YYYY-DNNNN`  the draft's own display number
 *   draftId      `m8x2k3p-9fj2a1`  the internal localStorage key — a uid
 *
 * The uid must NEVER reach the screen: it looks like a database id, it is
 * meaningless to a reader, and it changes if the draft is ever migrated.
 *
 * These tests pin the two properties that make the numbers trustworthy:
 * the D marker keeps drafts distinguishable from issued quotations, and the
 * counter is continuous and never reuses a deleted number.
 */

import { describe, expect, it } from "vitest";

import {
  nextDraftNumber,
  nextReferenceNumber,
} from "@/infrastructure/domain-support/quotation-utils";
import type { Quotation } from "@/domain/quotation/model";

/** A quotation carrying only the field the counters read. */
const withId = (id: string): Quotation =>
  ({ id }) as unknown as Quotation;

const withDraftNumber = (draftNumber: string): Quotation =>
  ({ draftNumber }) as unknown as Quotation;

describe("nextReferenceNumber — issued quotations", () => {
  it("starts at 0001 in the current year", () => {
    expect(nextReferenceNumber([], 2026)).toBe("QUO-2026-0001");
  });

  it("continues from the highest existing number", () => {
    const existing = [withId("QUO-2026-0001"), withId("QUO-2026-0002")];
    expect(nextReferenceNumber(existing, 2026)).toBe("QUO-2026-0003");
  });

  it("does not reuse a number after the highest is deleted", () => {
    // 0003 was deleted; 0004 must not be reissued as 0003.
    const existing = [withId("QUO-2026-0001"), withId("QUO-2026-0004")];
    expect(nextReferenceNumber(existing, 2026)).toBe("QUO-2026-0005");
  });

  it("counts each year separately", () => {
    const existing = [withId("QUO-2025-0099"), withId("QUO-2026-0002")];
    expect(nextReferenceNumber(existing, 2026)).toBe("QUO-2026-0003");
  });

  it("ignores a draft number when counting issued numbers", () => {
    // A draft's D number must not consume an issued number.
    const existing = [
      withId("QUO-2026-0001"),
      withDraftNumber("QUO-2026-D0001"),
    ];
    expect(nextReferenceNumber(existing, 2026)).toBe("QUO-2026-0002");
  });
});

describe("nextDraftNumber — draft display numbers", () => {
  it("uses the D-marked format, never the issued format", () => {
    const number = nextDraftNumber([], 2026);
    expect(number).toBe("QUO-2026-D0001");
    // The D marker is the whole point: a draft number must not be
    // mistakable for an issued quotation number.
    expect(number).not.toBe("QUO-2026-0001");
    expect(/^QUO-2026-D\d{4}$/.test(number)).toBe(true);
  });

  it("continues from the highest existing draft number", () => {
    const existing = [
      withDraftNumber("QUO-2026-D0001"),
      withDraftNumber("QUO-2026-D0002"),
    ];
    expect(nextDraftNumber(existing, 2026)).toBe("QUO-2026-D0003");
  });

  it("does not reuse a number after the highest is deleted", () => {
    // D0002 was deleted — D0003 must not be handed out again.
    const existing = [
      withDraftNumber("QUO-2026-D0001"),
      withDraftNumber("QUO-2026-D0003"),
    ];
    expect(nextDraftNumber(existing, 2026)).toBe("QUO-2026-D0004");
  });

  it("counts each year separately", () => {
    const existing = [
      withDraftNumber("QUO-2025-D0099"),
      withDraftNumber("QUO-2026-D0002"),
    ];
    expect(nextDraftNumber(existing, 2026)).toBe("QUO-2026-D0003");
  });

  it("ignores issued quotation numbers when counting draft numbers", () => {
    // The issued counter and the draft counter are independent.
    const existing = [
      withId("QUO-2026-0042"),
      withDraftNumber("QUO-2026-D0001"),
    ];
    expect(nextDraftNumber(existing, 2026)).toBe("QUO-2026-D0002");
  });

  it("never produces a number that collides with an issued number", () => {
    const issued = nextReferenceNumber([], 2026);
    const draft = nextDraftNumber([], 2026);
    expect(draft).not.toBe(issued);
  });
});
