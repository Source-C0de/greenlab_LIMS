/**
 * Mock `QuotationRepository` — the in-memory half of the quotation
 * contract.
 *
 * The mock adapter is what runs when `VITE_USE_API` is off, which is the
 * DEFAULT. Its behaviour must not drift from what the backend enforces, so
 * these tests pin the same rules the backend's service layer does
 * (`app/domains/quotations/service.py`):
 *
 *   - a draft is a row with `status === "draft"`, addressed by its
 *     organised draft number `QUO-YYYY-DNNNN`
 *   - issuing allocates the ISSUED number `QUO-YYYY-NNNN` and retires the
 *     draft number, so the two can never disagree
 *   - a number is NEVER reused, even after the row holding it is deleted
 *   - the draft and issued sequences are INDEPENDENT
 *   - an issued quotation cannot be edited, re-issued or deleted
 *   - a REISSUE is two steps: it starts an editable DRAFT copy, and only
 *     when that draft is issued does the original become `superseded`
 *   - the error CODE for a given condition matches the HTTP adapter's
 *
 * The store is module-level and mutable, so every test resets it.
 */

import { describe, expect, it, beforeEach, afterEach } from "vitest";
import {
  mockQuotationRepository,
  filterQuotations,
} from "@/infrastructure/mock/repositories/quotationRepository";
import { mockQuotations } from "@/infrastructure/mock/data/quotations";
import type { Quotation, QuotationLineItem } from "@/domain/quotation/model";

const repo = mockQuotationRepository;

/** A minimal but valid line item. */
function line(name = "pH", price = 100): QuotationLineItem {
  return {
    id: `li-${name}`,
    source: "catalog",
    specificationId: null,
    name,
    quantity: 2,
    unitPrice: price,
    lineTotal: price * 2,
  };
}

/** A minimal create payload. */
function input(overrides: Record<string, unknown> = {}) {
  return {
    clientId: "client-1",
    clientSnapshot: { nameEn: "Acme Ltd" },
    lineItems: [line()],
    discountType: "percent" as const,
    discountValue: 0,
    vatRate: 0.15,
    issueDate: "2026-01-01",
    validUntil: "2026-01-15",
    ...overrides,
  };
}

/** The numeric part of an organised number (`QUO-2026-D0007` → 7). */
function seq(number: string): number {
  return parseInt(number.slice(number.lastIndexOf("-") + 1).replace(/^D/, ""), 10);
}

// The store is module-level and mutable — snapshot it so each test starts
// from a known state.
let snapshot: Quotation[];

beforeEach(() => {
  snapshot = mockQuotations.map((q) => ({ ...q }));
});

afterEach(() => {
  mockQuotations.splice(0, mockQuotations.length, ...snapshot);
});

describe("create — a draft is a server row", () => {
  it("allocates a draft number in the D-marked format", async () => {
    const result = await repo.create(input());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.status).toBe("draft");
    expect(result.value.draftNumber).toMatch(/^QUO-\d{4}-D\d{4}$/);
    // A draft has no issued number yet.
    expect(result.value.id).toBeUndefined();
  });

  it("computes the money from the line items", async () => {
    const result = await repo.create(input());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 2 × 100 = 200 subtotal, no discount, 15% VAT.
    expect(result.value.subtotal).toBe(200);
    expect(result.value.discountAmount).toBe(0);
    expect(result.value.vatAmount).toBe(30);
    expect(result.value.total).toBe(230);
  });

  it("hands out a different draft number each time", async () => {
    const first = await repo.create(input());
    const second = await repo.create(input());
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.value.draftNumber).not.toBe(second.value.draftNumber);
    expect(seq(second.value.draftNumber!)).toBe(seq(first.value.draftNumber!) + 1);
  });

  it("accepts a draft with no line items yet", async () => {
    // The wizard creates the draft row the moment a client is picked — which
    // is before any test has been added. The backend accepts that
    // (`line_items: list[...] = []`), so the mock must too.
    const result = await repo.create(input({ lineItems: [] }));
    expect(result.ok).toBe(true);
  });
});

describe("issue", () => {
  it("allocates the issued number and retires the draft number", async () => {
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const issued = await repo.issue(created.value.draftNumber!);
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    expect(issued.value.status).toBe("issued");
    expect(issued.value.id).toMatch(/^QUO-\d{4}-\d{4}$/);
    // The draft number is gone — the two can never disagree.
    expect(issued.value.draftNumber).toBeUndefined();
  });

  it("does not let a draft consume an issued number", async () => {
    const first = await repo.create(input());
    const second = await repo.create(input());
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;

    const issued = await repo.issue(first.value.draftNumber!);
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    // The first issued number of the year, even though two drafts existed.
    expect(seq(issued.value.id!)).toBeLessThanOrEqual(
      seq(second.value.draftNumber!),
    );
  });

  it("refuses to issue an already-issued quotation", async () => {
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const issued = await repo.issue(created.value.draftNumber!);
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    const again = await repo.issue(issued.value.id!);
    expect(again.ok).toBe(false);
    if (again.ok) return;
    // The backend answers 400 for this, which the HTTP adapter maps to
    // `validation_failed`. The mock must report the SAME code.
    expect(again.error.code).toBe("validation_failed");
  });
});

describe("the number sequences never reuse a number", () => {
  it("does not reuse a DRAFT number after the draft is deleted", async () => {
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const firstNumber = created.value.draftNumber!;

    const removed = await repo.remove(firstNumber);
    expect(removed.ok).toBe(true);

    const next = await repo.create(input());
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.value.draftNumber).not.toBe(firstNumber);
    expect(seq(next.value.draftNumber!)).toBe(seq(firstNumber) + 1);
  });

  it("does not reuse an ISSUED number after the quotation is deleted", async () => {
    // An issued quotation cannot be deleted — that is a contractual
    // document — so the only way its number could be freed is a bug in the
    // counter. This pins the counter's independence from the row.
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const issued = await repo.issue(created.value.draftNumber!);
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    const issuedNumber = issued.value.id!;

    const removed = await repo.remove(issuedNumber);
    expect(removed.ok).toBe(false);

    const next = await repo.create(input());
    const nextIssued = await repo.issue(next.ok ? next.value.draftNumber! : "");
    expect(nextIssued.ok).toBe(true);
    if (!nextIssued.ok) return;
    expect(nextIssued.value.id).not.toBe(issuedNumber);
  });
});

describe("update", () => {
  it("patches a draft and recomputes the money", async () => {
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const updated = await repo.update(created.value.draftNumber!, {
      lineItems: [line("pH", 200)],
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.value.subtotal).toBe(400);
    expect(updated.value.total).toBe(460);
  });

  it("refuses to edit an issued quotation", async () => {
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const issued = await repo.issue(created.value.draftNumber!);
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    const updated = await repo.update(issued.value.id!, { subject: "nope" });
    expect(updated.ok).toBe(false);
    if (updated.ok) return;
    expect(updated.error.code).toBe("validation_failed");
  });

  it("reports an unknown reference as not_found", async () => {
    const updated = await repo.update("QUO-1999-D9999", { subject: "nope" });
    expect(updated.ok).toBe(false);
    if (updated.ok) return;
    expect(updated.error.code).toBe("not_found");
  });
});

describe("remove", () => {
  it("deletes a draft", async () => {
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const reference = created.value.draftNumber!;

    const removed = await repo.remove(reference);
    expect(removed.ok).toBe(true);

    const fetched = await repo.get(reference);
    expect(fetched.ok).toBe(false);
  });

  it("refuses to delete an issued quotation", async () => {
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const issued = await repo.issue(created.value.draftNumber!);
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    const removed = await repo.remove(issued.value.id!);
    expect(removed.ok).toBe(false);
    if (removed.ok) return;
    expect(removed.error.code).toBe("validation_failed");
  });
});

describe("list", () => {
  it("filters by status", async () => {
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const drafts = await repo.list({ status: "draft", limit: 200, offset: 0 });
    expect(drafts.ok).toBe(true);
    if (!drafts.ok) return;
    for (const q of drafts.value.items) {
      expect(q.status).toBe("draft");
    }
  });

  it("searches the organised number case-insensitively", async () => {
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const number = created.value.draftNumber!;

    const hit = await repo.list({ search: number.toLowerCase(), limit: 200, offset: 0 });
    expect(hit.ok).toBe(true);
    if (!hit.ok) return;
    expect(hit.value.items.map((q) => q.draftNumber)).toContain(number);
  });

  it("paginates with a total that counts every matching row", async () => {
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const page = await repo.list({ status: "draft", limit: 1, offset: 0 });
    expect(page.ok).toBe(true);
    if (!page.ok) return;
    expect(page.value.items.length).toBeLessThanOrEqual(1);
    expect(page.value.limit).toBe(1);
    expect(page.value.offset).toBe(0);
    expect(page.value.total).toBeGreaterThanOrEqual(1);
  });

  it("filters by client id", async () => {
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const hit = await repo.list({ clientId: "client-1", limit: 200, offset: 0 });
    expect(hit.ok).toBe(true);
    if (!hit.ok) return;
    for (const q of hit.value.items) {
      expect(q.clientId).toBe("client-1");
    }
  });
});

describe("filterQuotations", () => {
  it("excludes an issued quotation from a draft filter", async () => {
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const issued = await repo.issue(created.value.draftNumber!);
    expect(issued.ok).toBe(true);

    const drafts = filterQuotations({ status: "draft" });
    expect(drafts.map((q) => q.draftNumber)).not.toContain(
      created.value.draftNumber,
    );
  });
});

describe("client requirements", () => {
  it("stores the requirements on a created draft", async () => {
    const result = await repo.create(
      input({ clientRequirements: ["Provide 5 samples", "Send the CoA"] }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.clientRequirements).toEqual([
      "Provide 5 samples",
      "Send the CoA",
    ]);
  });

  it("leaves the requirements absent when none were given", async () => {
    const result = await repo.create(input());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.clientRequirements).toBeUndefined();
  });

  it("persists requirements through a patch", async () => {
    // The wizard's autosave is PATCH-only, so this is the path that carries
    // the BDM's typed requirements to the server.
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const reference = created.value.draftNumber!;

    const patched = await repo.update(reference, {
      clientRequirements: ["Provide 5 samples"],
    });
    expect(patched.ok).toBe(true);

    const reloaded = await repo.get(reference);
    expect(reloaded.ok).toBe(true);
    if (!reloaded.ok) return;
    expect(reloaded.value.clientRequirements).toEqual(["Provide 5 samples"]);
  });

  it("keeps a requirement on its own line when another is edited", async () => {
    // The array is stored VERBATIM — an emptied line is not removed, because
    // removing it would shift the lines below it up.
    const created = await repo.create(
      input({ clientRequirements: ["first", "", "third"] }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const reference = created.value.draftNumber!;

    await repo.update(reference, {
      clientRequirements: ["first", "second", "third"],
    });
    const reloaded = await repo.get(reference);
    expect(reloaded.ok).toBe(true);
    if (!reloaded.ok) return;
    expect(reloaded.value.clientRequirements).toEqual([
      "first",
      "second",
      "third",
    ]);
  });
});

/** Create a quotation and issue it, so the lifecycle actions apply to it. */
async function issuedQuotation(): Promise<Quotation> {
  const created = await repo.create(input());
  if (!created.ok) throw new Error("create failed");
  const issued = await repo.issue(created.value.draftNumber!);
  if (!issued.ok) throw new Error("issue failed");
  return issued.value;
}

describe("approve", () => {
  it("records the approver and the time on an issued quotation", async () => {
    const issued = await issuedQuotation();

    const result = await repo.approve(issued.id!);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.approvedBy).toBeTruthy();
    expect(result.value.approvedAt).toBeTruthy();
    // The DOCUMENT is untouched — the sign-off is a record on top of it.
    // Approving a quotation that was NOT rejected moves nothing.
    expect(result.value.status).toBe("issued");
    expect(result.value.total).toBe(issued.total);
  });

  it("keeps the FIRST approver when approved twice", async () => {
    const issued = await issuedQuotation();

    const first = await repo.approve(issued.id!);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const second = await repo.approve(issued.id!);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value.approvedBy).toBe(first.value.approvedBy);
    expect(second.value.approvedAt).toBe(first.value.approvedAt);
  });

  it("refuses to approve a draft", async () => {
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const result = await repo.approve(created.value.draftNumber!);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // The backend answers 400, which the HTTP adapter maps to
    // `validation_failed`. The mock must report the SAME code.
    expect(result.error.code).toBe("validation_failed");
  });
});

describe("reject", () => {
  it("records the rejecter, the time and the reason", async () => {
    const issued = await issuedQuotation();

    const result = await repo.reject(issued.id!, "Prices too low");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.rejectedBy).toBeTruthy();
    expect(result.value.rejectedAt).toBeTruthy();
    expect(result.value.rejectionReason).toBe("Prices too low");
    // The STATUS is the displayed state — the list badge reads it, so a
    // rejected quotation must SAY it is rejected. The document itself is
    // unchanged.
    expect(result.value.status).toBe("rejected");
  });

  it("refuses a blank reason", async () => {
    const issued = await issuedQuotation();

    const result = await repo.reject(issued.id!, "   ");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // A rejection with no reason tells the reader nothing.
    expect(result.error.code).toBe("validation_failed");
  });

  it("refuses to reject a draft", async () => {
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const result = await repo.reject(created.value.draftNumber!, "nope");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("validation_failed");
  });
});

describe("the rejected status", () => {
  it("approving a rejected quotation restores `issued` and clears the rejection", async () => {
    const issued = await issuedQuotation();
    await repo.reject(issued.id!, "Too expensive");

    const result = await repo.approve(issued.id!);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.status).toBe("issued");
    expect(result.value.approvedBy).toBeTruthy();
    // ONE STATE AT A TIME — the approval clears the rejection record.
    expect(result.value.rejectedBy).toBeUndefined();
    expect(result.value.rejectedAt).toBeUndefined();
    expect(result.value.rejectionReason).toBeUndefined();
  });

  it("rejecting an approved quotation clears the approval", async () => {
    const issued = await issuedQuotation();
    await repo.approve(issued.id!);

    const result = await repo.reject(issued.id!, "Sent back anyway");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.status).toBe("rejected");
    // The stale approval is cleared — otherwise the detail page would
    // render the approval banner AND the rejection banner at once.
    expect(result.value.approvedBy).toBeUndefined();
    expect(result.value.approvedAt).toBeUndefined();
  });
});

describe("reissue", () => {
  it("creates an editable DRAFT copy and leaves the original issued", async () => {
    const issued = await issuedQuotation();

    const result = await repo.reissue(issued.id!);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // The copy is a DRAFT — it carries a D number, not an issued one.
    expect(result.value.status).toBe("draft");
    expect(result.value.id).toBeUndefined();
    expect(result.value.draftNumber).toMatch(/^QUO-\d{4}-D\d{4}$/);
    expect(result.value.reissuedFrom).toBe(issued.id);

    // The original is PRESERVED and stays the current version until the
    // reissue draft is itself issued.
    const original = await repo.get(issued.id!);
    expect(original.ok).toBe(true);
    if (!original.ok) return;
    expect(original.value.status).toBe("issued");
  });

  it("lets the reissue draft be edited", async () => {
    // The whole point of the flow: the wizard's autosave PATCHes the
    // reissue draft.
    const issued = await issuedQuotation();
    const reissued = await repo.reissue(issued.id!);
    expect(reissued.ok).toBe(true);
    if (!reissued.ok) return;

    const patched = await repo.update(reissued.value.draftNumber!, {
      subject: "Revised",
    });
    expect(patched.ok).toBe(true);
    if (!patched.ok) return;
    expect(patched.value.subject).toBe("Revised");
  });

  it("COPIES the line items rather than moving them", async () => {
    // A shared child would move the original's lines to the new row — the
    // original would print empty.
    const issued = await issuedQuotation();

    const result = await repo.reissue(issued.id!);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.lineItems.length).toBe(issued.lineItems.length);
    // Distinct object identities — a copy, not an alias.
    expect(result.value.lineItems[0]).not.toBe(issued.lineItems[0]);

    const original = await repo.get(issued.id!);
    expect(original.ok).toBe(true);
    if (!original.ok) return;
    expect(original.value.lineItems.length).toBe(issued.lineItems.length);
  });

  it("starts the reissue draft with a CLEAN sign-off", async () => {
    // A fresh version needs its own approval — it must not inherit the
    // original's.
    const issued = await issuedQuotation();
    await repo.approve(issued.id!);
    await repo.reject(issued.id!, "Prices too low");

    const result = await repo.reissue(issued.id!);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.approvedBy).toBeUndefined();
    expect(result.value.approvedAt).toBeUndefined();
    expect(result.value.rejectedBy).toBeUndefined();
    expect(result.value.rejectedAt).toBeUndefined();
    expect(result.value.rejectionReason).toBeUndefined();
  });

  it("refuses to reissue a superseded quotation", async () => {
    const issued = await issuedQuotation();
    const first = await repo.reissue(issued.id!);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    // Issue the reissue draft — only then does the original become
    // `superseded`.
    const version2 = await repo.issue(first.value.draftNumber!);
    expect(version2.ok).toBe(true);

    const again = await repo.reissue(issued.id!);
    expect(again.ok).toBe(false);
    if (again.ok) return;
    expect(again.error.code).toBe("validation_failed");
  });

  it("refuses to reissue a draft", async () => {
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const result = await repo.reissue(created.value.draftNumber!);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("validation_failed");
  });
});

describe("issuing a reissue draft", () => {
  it("marks the issued reissue as reissued and supersedes the original", async () => {
    const issued = await issuedQuotation();
    const reissued = await repo.reissue(issued.id!);
    expect(reissued.ok).toBe(true);
    if (!reissued.ok) return;

    const version2 = await repo.issue(reissued.value.draftNumber!);
    expect(version2.ok).toBe(true);
    if (!version2.ok) return;
    expect(version2.value.status).toBe("reissued");
    expect(version2.value.id).toMatch(/^QUO-\d{4}-\d{4}$/);
    expect(version2.value.draftNumber).toBeUndefined();
    expect(version2.value.reissuedFrom).toBe(issued.id);

    // The original becomes `superseded` only now.
    const original = await repo.get(issued.id!);
    expect(original.ok).toBe(true);
    if (!original.ok) return;
    expect(original.value.status).toBe("superseded");
    expect(original.value.total).toBe(issued.total);
  });

  it("issues an ordinary draft as issued, not reissued", async () => {
    // Guards against an inverted branch.
    const created = await repo.create(input());
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const issued = await repo.issue(created.value.draftNumber!);
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    expect(issued.value.status).toBe("issued");
    expect(issued.value.reissuedFrom).toBeUndefined();
  });

  it("refuses to issue a reissue draft whose original was superseded", async () => {
    // The race guard — two drafts from the same original must not both
    // become the current version.
    const issued = await issuedQuotation();
    const draftA = await repo.reissue(issued.id!);
    const draftB = await repo.reissue(issued.id!);
    expect(draftA.ok && draftB.ok).toBe(true);
    if (!draftA.ok || !draftB.ok) return;

    const version2 = await repo.issue(draftA.value.draftNumber!);
    expect(version2.ok).toBe(true);

    const version3 = await repo.issue(draftB.value.draftNumber!);
    expect(version3.ok).toBe(false);
    if (version3.ok) return;
    expect(version3.error.code).toBe("validation_failed");
  });
});
