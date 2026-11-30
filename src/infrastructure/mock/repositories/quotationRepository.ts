/**
 * In-memory `QuotationRepository` adapter.
 *
 * Implements the port declared in `domain/quotation/ports.ts` over an
 * in-memory store, so the app stays MOCK-FIRST: the quotation pages behave
 * identically whether `VITE_USE_API` is set or not.
 *
 * ## Drafts are server records now — so they are here too
 *
 * The port was ported to the backend, and with it the localStorage draft
 * store (`infrastructure/domain-support/quotation-storage.ts`) was retired:
 * a draft is a row with `status === "draft"`, not a browser artifact. This
 * adapter keeps the two halves of that behaviour:
 *
 *   - issued quotations live in `mockQuotations` — the array the pages and
 *     the PDF helpers already read, kept here so mock mode still behaves
 *     exactly as it did before;
 *   - drafts live in a module-level array of their own, because a draft has
 *     no issued number yet and must not pollute the issued array.
 *
 * ## The counters are MONOTONIC
 *
 * `nextDraftNumber` / `nextReferenceNumber` (in `quotation-utils.ts`) scan
 * the live rows for the highest number, which means a DELETED draft would
 * free its number for reuse. The backend solves this with a persistent
 * counter table (`quotation_number_counters`), and this adapter mirrors
 * that with a module-level high-water mark per sequence — so mock mode and
 * API mode agree on the rule that a number is never handed out twice.
 *
 * ## The error codes MATCH the HTTP adapter
 *
 * The same condition must produce the same `RepositoryErrorCode` in both
 * modes, or the UI's error handling differs between them:
 *
 *   - an unknown reference           → `not_found`
 *   - an empty client / no line items → `validation_failed`
 *   - editing or issuing an issued one → `validation_failed` (the backend
 *     answers 400, which the HTTP adapter maps to `validation_failed`)
 *
 * ## A REISSUE IS A DRAFT, THEN AN ISSUE
 *
 * `reissue` does NOT mint a new issued number. It copies the issued
 * quotation into an editable DRAFT — the user edits it in the wizard and
 * issues it afterwards. The ORIGINAL STAYS `issued` until that draft is
 * itself issued; only then does the original become `superseded` and the
 * new version become `reissued`. The backend does exactly the same.
 */

import type {
  CreateQuotationInput,
  QuotationQuery,
  QuotationRepository,
} from "@/domain/quotation/ports";
import type {
  Quotation,
  QuotationLineItem,
  QuotationStatus,
} from "@/domain/quotation/model";
import { LIFECYCLE_STATUSES } from "@/domain/quotation/model";
import {
  Err,
  Ok,
  notFound,
  validationFailed,
} from "@/domain/shared/result";
import type { Result } from "@/domain/shared/result";
import { paginate } from "@/domain/shared/pagination";
import type { Page } from "@/domain/shared/pagination";

import {
  computeTotals,
  localUid,
} from "@/infrastructure/domain-support/quotation-utils";
import { mockQuotations } from "@/infrastructure/mock/data/quotations";
import {
  currentMockRole,
  mockUserFor,
} from "@/infrastructure/mock/repositories/authSession";

// ---------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------

/** The drafts — quotations that have not been issued yet. */
const mockDrafts: Quotation[] = [];

/**
 * The high-water mark of each number sequence.
 *
 * A number is never reused, even after the row that held it is deleted —
 * the same guarantee the backend's `quotation_number_counters` table gives.
 * The scan-based `nextDraftNumber` cannot provide it (it only sees the
 * rows that still exist), so the mark is remembered here.
 */
const sequenceMarks: { draft: number; issued: number } = {
  draft: 0,
  issued: 0,
};

const YEAR = new Date().getFullYear();

/** The numeric part of an organised number (`QUO-2026-D0007` → 7). */
function sequenceOf(number: string): number {
  const tail = number.slice(number.lastIndexOf("-") + 1);
  const digits = parseInt(tail.replace(/^D/, ""), 10);
  return Number.isFinite(digits) ? digits : 0;
}

/** Advance the high-water mark past every number already handed out. */
function observeSequence(): void {
  for (const q of [...mockQuotations, ...mockDrafts]) {
    if (q.id) sequenceMarks.issued = Math.max(sequenceMarks.issued, sequenceOf(q.id));
    if (q.draftNumber) {
      sequenceMarks.draft = Math.max(sequenceMarks.draft, sequenceOf(q.draftNumber));
    }
  }
}

/** The next unused draft number, honouring the high-water mark. */
function allocateDraftNumber(): string {
  observeSequence();
  sequenceMarks.draft += 1;
  return `QUO-${YEAR}-D${String(sequenceMarks.draft).padStart(4, "0")}`;
}

/** The next unused issued number, honouring the high-water mark. */
function allocateIssuedNumber(): string {
  observeSequence();
  sequenceMarks.issued += 1;
  return `QUO-${YEAR}-${String(sequenceMarks.issued).padStart(4, "0")}`;
}

/**
 * Every quotation, drafts included.
 *
 * The list route returns the union — the backend's list route does the same
 * (a draft is a row in the `quotations` table).
 */
function allQuotations(): Quotation[] {
  return [...mockDrafts, ...mockQuotations];
}

// ---------------------------------------------------------------------------
// Filtering
// ---------------------------------------------------------------------------

/**
 * Case-insensitive substring match across the fields the quotations list
 * page actually searches.
 *
 * THE FIELDS MATCH THE BACKEND: the backend's `search` LIKEs the code, the
 * draft code, the subject and the author. The client NAME is deliberately
 * NOT searched here — the backend has no client-name column on the
 * quotation row, so searching it in mock mode would match rows an API-mode
 * search would not.
 */
function matchesSearch(q: Quotation, needle: string): boolean {
  const hay = [
    q.id ?? "",
    q.draftNumber ?? "",
    q.subject ?? "",
    q.createdBy ?? "",
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(needle);
}

/**
 * Apply a `QuotationQuery` to the full store. Exported so a consumer can
 * use the *same* filter predicate for its client-side passes without
 * duplicating the rules.
 */
export function filterQuotations(
  query: QuotationQuery = {},
): Quotation[] {
  const needle = query.search?.trim().toLowerCase();
  return allQuotations().filter((q) => {
    if (query.status && q.status !== query.status) return false;
    if (query.clientId && q.clientId !== query.clientId) return false;
    if (needle && !matchesSearch(q, needle)) return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

/** Find a quotation by EITHER its issued number or its draft number. */
function findByReference(reference: string): Quotation | undefined {
  return allQuotations().find(
    (q) => q.id === reference || q.draftNumber === reference,
  );
}

/**
 * Whether a quotation is in a state the lifecycle actions apply to.
 *
 * The rule itself lives in the domain (`LIFECYCLE_STATUSES`) — the detail
 * page reads it too, and the backend keeps a copy pinned by
 * `backend/tests/test_quotation_enums.py`.
 */
function isIssued(q: Quotation): boolean {
  return LIFECYCLE_STATUSES.has(q.status);
}

/**
 * The username of the acting user.
 *
 * The backend takes the actor from the token, never from the body, so a
 * caller cannot approve in somebody else's name. The mock has no token,
 * so it reads the ambient mock role — the same identity the mock session
 * presents.
 */
function currentActor(): string {
  return mockUserFor(currentMockRole()).username;
}

/** Recompute the money from the line items — the server is the source of truth. */
function recalculate(q: Quotation): Quotation {
  const totals = computeTotals(
    q.lineItems,
    q.discountType,
    q.discountValue,
    q.vatRate,
  );
  return {
    ...q,
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    vatAmount: totals.vatAmount,
    total: totals.total,
    updatedAt: new Date().toISOString(),
  };
}

/** Strip the fields the server owns — they are never client-settable. */
function withoutServerFields(q: Quotation): Quotation {
  return {
    ...q,
    id: undefined,
    draftNumber: undefined,
    status: "draft",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

export const mockQuotationRepository: QuotationRepository = {
  async list(query: QuotationQuery = {}): Promise<Result<Page<Quotation>>> {
    const matching = filterQuotations(query);
    return Ok(paginate(matching, query));
  },

  async get(id: string): Promise<Result<Quotation>> {
    const quotation = findByReference(id);
    if (!quotation) return Err(notFound(`Quotation ${id} not found`));
    return Ok(quotation);
  },

  async create(
    input: CreateQuotationInput,
  ): Promise<Result<Quotation>> {
    // NOTE: neither the client nor the line items are REQUIRED here. The
    // backend's `QuotationCreate` has `client_id: str | None` and
    // `line_items: list[...] = []`, so it accepts a bare draft — and the
    // wizard relies on that: it creates the draft row the moment a client
    // is picked, which is before any test has been added. Rejecting an
    // empty line-item list here would make mock mode fail where API mode
    // succeeds.
    const draft: Quotation = recalculate({
      ...withoutServerFields({
        clientId: input.clientId ?? "",
        clientSnapshot: input.clientSnapshot ?? { nameEn: "" },
        lineItems: [...(input.lineItems ?? [])],
        subtotal: 0,
        discountType: input.discountType ?? "percent",
        discountValue: input.discountValue ?? 0,
        discountAmount: 0,
        vatRate: input.vatRate ?? 0.15,
        vatAmount: 0,
        total: 0,
        status: "draft",
        issueDate: input.issueDate ?? new Date().toISOString().slice(0, 10),
        validUntil: input.validUntil ?? "",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: "",
        ...(input.workOrderId ? { workOrderId: input.workOrderId } : {}),
        ...(input.subject ? { subject: input.subject } : {}),
        ...(input.notes ? { notes: input.notes } : {}),
        ...(input.terms ? { terms: input.terms } : {}),
        ...(input.paymentTerms ? { paymentTerms: input.paymentTerms } : {}),
        ...(input.clientRequirements?.length
          ? { clientRequirements: [...input.clientRequirements] }
          : {}),
        ...(input.approvedBy ? { approvedBy: input.approvedBy } : {}),
      }),
      // The server allocates the draft number — the client never sends one.
      draftNumber: allocateDraftNumber(),
      // The internal uid stays out of the display path, but it is the row's
      // local identity (the mock has no server-side UUID to borrow).
      draftId: localUid(),
    });

    mockDrafts.unshift(draft);
    return Ok(draft);
  },

  async update(
    id: string,
    patch: Partial<Quotation>,
  ): Promise<Result<Quotation>> {
    const index = mockDrafts.findIndex(
      (d) => d.id === id || d.draftNumber === id,
    );
    if (index === -1) {
      // Maybe it is an issued quotation — the backend rejects that with a
      // 400, which the HTTP adapter maps to `validation_failed`.
      const issued = findByReference(id);
      if (issued) {
        return Err(
          validationFailed("Issued quotations cannot be edited."),
        );
      }
      return Err(notFound(`Quotation ${id} not found`));
    }

    const existing = mockDrafts[index];

    // `undefined` values are DROPPED first — `Object.assign` would happily
    // set a field to `undefined`, wiping a value the caller never meant to
    // change. This keeps the mock adapter behaviourally comparable with
    // the HTTP one, which never puts an absent field on the wire.
    const defined = Object.fromEntries(
      Object.entries(patch).filter(([, v]) => v !== undefined),
    );

    mockDrafts[index] = recalculate({
      ...existing,
      ...defined,
      // The numbers and the status are the server's to give.
      draftNumber: existing.draftNumber,
      draftId: existing.draftId,
      status: "draft",
    });

    return Ok(mockDrafts[index]);
  },

  async issue(id: string): Promise<Result<Quotation>> {
    const index = mockDrafts.findIndex(
      (d) => d.id === id || d.draftNumber === id,
    );
    if (index === -1) {
      const issued = findByReference(id);
      if (issued) {
        // The backend answers 400 for "only a draft can be issued", which
        // the HTTP adapter maps to `validation_failed`.
        return Err(
          validationFailed("Only a draft quotation can be issued."),
        );
      }
      return Err(notFound(`Quotation ${id} not found`));
    }

    const draft = mockDrafts[index];

    // A REISSUE DRAFT issues as `reissued` and supersedes the version it
    // replaces — in the same step, exactly as the backend does. The
    // "no longer current" guard stops two drafts from the same original
    // from both becoming a current version.
    let original: Quotation | undefined;
    if (draft.reissuedFrom) {
      original = mockQuotations.find((q) => q.id === draft.reissuedFrom);
      if (!original || !isIssued(original)) {
        return Err(
          validationFailed(
            "The quotation this reissue replaces is no longer current.",
          ),
        );
      }
    }

    const now = new Date().toISOString();
    const issued: Quotation = {
      ...recalculate(draft),
      // The issued number replaces the draft number, so the two can never
      // disagree — the same rule the backend's `issue_quotation` applies.
      id: allocateIssuedNumber(),
      draftNumber: undefined,
      status: draft.reissuedFrom ? "reissued" : "issued",
      issueDate: draft.issueDate || new Date().toISOString().slice(0, 10),
      updatedAt: now,
    };

    // The original becomes `superseded` only now — while the reissue draft
    // was being edited it was still the current version.
    if (original) {
      const originalIndex = mockQuotations.indexOf(original);
      if (originalIndex >= 0) {
        mockQuotations[originalIndex] = {
          ...original,
          status: "superseded",
          updatedAt: now,
        };
      }
    }

    mockDrafts.splice(index, 1);
    mockQuotations.unshift(issued);
    return Ok(issued);
  },

  async remove(id: string): Promise<Result<void>> {
    const index = mockDrafts.findIndex(
      (d) => d.id === id || d.draftNumber === id,
    );
    if (index === -1) {
      const issued = findByReference(id);
      if (issued) {
        // The backend answers 400 for "only a draft can be deleted", which
        // the HTTP adapter maps to `validation_failed`.
        return Err(
          validationFailed("Only a draft quotation can be deleted."),
        );
      }
      return Err(notFound(`Quotation ${id} not found`));
    }
    mockDrafts.splice(index, 1);
    return Ok(undefined);
  },

  async approve(id: string): Promise<Result<Quotation>> {
    const quotation = findByReference(id);
    if (!quotation) return Err(notFound(`Quotation ${id} not found`));
    if (!isIssued(quotation)) {
      // The backend answers 400 for "only an issued one can be approved".
      return Err(
        validationFailed("Only an issued quotation can be approved."),
      );
    }
    // The FIRST sign-off wins — a second click must not overwrite the
    // first approver's stamp with a later one. The backend does the same.
    // The guard protects the APPROVAL stamp only: a REJECTED quotation's
    // approval is stale (the rejection overrode it), so approving it must
    // NOT be swallowed by the guard.
    const wasRejected = quotation.status === "rejected";
    if (quotation.approvedBy && !wasRejected) return Ok(quotation);

    const now = new Date().toISOString();
    const index = mockQuotations.indexOf(quotation);
    const approved: Quotation = {
      ...quotation,
      approvedBy: currentActor(),
      approvedAt: now,
      updatedAt: now,
      // ONE STATE AT A TIME: the approval clears the rejection record and
      // restores the lifecycle status. `reissuedFrom` is the immutable
      // lineage marker — it is set when a reissue draft is issued and
      // never cleared, so it is the same signal the backend uses.
      ...(wasRejected
        ? {
            status: quotation.reissuedFrom ? "reissued" : "issued",
            rejectedBy: undefined,
            rejectedAt: undefined,
            rejectionReason: undefined,
          }
        : {}),
    };
    if (index >= 0) mockQuotations[index] = approved;
    return Ok(approved);
  },

  async reject(id: string, reason: string): Promise<Result<Quotation>> {
    const quotation = findByReference(id);
    if (!quotation) return Err(notFound(`Quotation ${id} not found`));
    if (!isIssued(quotation)) {
      // The backend answers 400 for "only an issued one can be rejected".
      return Err(
        validationFailed("Only an issued quotation can be rejected."),
      );
    }
    const cleaned = (reason ?? "").trim();
    if (!cleaned) {
      // The backend rejects a blank reason with a 400 — a rejection with
      // no reason tells the reader nothing.
      return Err(validationFailed("A rejection reason is required."));
    }

    const now = new Date().toISOString();
    const index = mockQuotations.indexOf(quotation);
    const rejected: Quotation = {
      ...quotation,
      // THE STATUS IS THE DISPLAYED STATE — the list badge reads it, so a
      // rejected quotation must SAY it is rejected.
      status: "rejected",
      rejectedBy: currentActor(),
      rejectedAt: now,
      rejectionReason: cleaned,
      // ONE STATE AT A TIME: a rejection supersedes an earlier approval.
      // Leaving both stamps on the row would render the approval banner
      // and the rejection banner at the same time.
      approvedBy: undefined,
      approvedAt: undefined,
      updatedAt: now,
    };
    if (index >= 0) mockQuotations[index] = rejected;
    return Ok(rejected);
  },

  async reissue(id: string): Promise<Result<Quotation>> {
    const original = findByReference(id);
    if (!original) return Err(notFound(`Quotation ${id} not found`));
    if (!isIssued(original)) {
      // The backend answers 400 for "only an issued one can be reissued" —
      // and a superseded quotation is no longer current, so reissue the
      // version that is.
      return Err(
        validationFailed("Only an issued quotation can be reissued."),
      );
    }

    // The COPY DEEP-COPIES the children: sharing the line items would
    // move them to the new row and leave the original printing empty.
    const now = new Date().toISOString();
    const draft: Quotation = {
      ...original,
      // A reissue starts as an editable DRAFT — it consumes a D number,
      // not an issued one, and it does not touch the original's status.
      id: undefined,
      draftNumber: allocateDraftNumber(),
      status: "draft",
      reissuedFrom: original.id,
      lineItems: original.lineItems.map((item) => ({ ...item })),
      clientSnapshot: { ...original.clientSnapshot },
      // The sign-off is NOT carried over: a fresh version needs its own
      // approval. The backend's fresh row has these NULL.
      approvedBy: undefined,
      approvedAt: undefined,
      rejectedBy: undefined,
      rejectedAt: undefined,
      rejectionReason: undefined,
      createdBy: currentActor(),
      createdAt: now,
      updatedAt: now,
      draftId: localUid(),
    };

    mockDrafts.unshift(draft);
    return Ok(draft);
  },
};
