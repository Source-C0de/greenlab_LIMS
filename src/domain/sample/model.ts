/**
 * Sample domain model.
 *
 * Mirrors the shape currently declared in
 * `infrastructure/mock/data/samples.ts` (`MockSample`) — but declared HERE, in
 * the domain, with the infrastructure implementing it rather than the other way
 * round. That inversion is the core of the Phase 2–3 work: today the mock data
 * owns the interface, so swapping in a real backend means rewriting every
 * consumer.
 *
 * This file must stay pure: no React, no fetch, no imports outside `shared/`.
 *
 * MUTABILITY: these fields are deliberately NOT `readonly`. `mockSamples` is a
 * live in-memory store that ~15 presentation hooks mutate in place (approve,
 * reject, reissue, supplementary, update-parameters). An earlier draft marked
 * every field `readonly`, which was aspirational rather than descriptive — it
 * produced 29 compile errors that were all real in-place assignments. The
 * domain model describes what a sample *is*; it does not, by itself, constrain
 * who may change it. Enforcing immutability is the job of the repository
 * interface written in Phase 3, not of the shape.
 */

import type { Role } from "@/shared/lib/types";

/**
 * Sample lifecycle.
 *
 * NOTE: the data carries `status: string` (untyped) and the UI branches on
 * free-text values — including values outside any fixed set, such as
 * "Approved" and "Reissue" (see `useReissueSample.ts`). A closed union was
 * declared here for a future "Phase 3" reconciliation, but nothing consumed
 * it, so it was removed rather than left as a second, unwired vocabulary.
 * `Sample.status` stays `string`.
 */

export type ParameterStatus = "pending" | "pass" | "fail";

/** How urgently a sample must be processed. */
export type SamplePriority = "Normal" | "High" | "Urgent";

/**
 * The sample status vocabulary the BACKEND owns.
 *
 * THIS IS A DIFFERENT VOCABULARY FROM `Sample.status` (which stays `string`).
 * The backend's `SampleStatus` enum is closed — `GET /samples` parses the
 * `status` query parameter against it, so an unrecognised value is a 422.
 * The lab-workflow statuses ("Reissue", "Supplementary") have no wire
 * equivalent and exist only in the mock approval store.
 *
 * It lives here, beside `SamplePriority`, because both are server-owned closed
 * sets that the SPA must mirror exactly. The status dropdown on the samples
 * list reads this list rather than the rows it happens to be looking at —
 * deriving the options from the visible rows would make the dropdown useless
 * for broadening a search.
 */
const SAMPLE_STATUS_VALUES = [
  "received",
  "in_progress",
  "awaiting_review",
  "approved",
  "reported",
  "cancelled",
] as const;

export type SampleStatus = (typeof SAMPLE_STATUS_VALUES)[number];

/** The six backend statuses, in workflow order. */
export const SAMPLE_STATUSES: readonly SampleStatus[] = SAMPLE_STATUS_VALUES;

/**
 * The bilingual label for each backend status.
 *
 * The AR labels are the ones a Saudi laboratory user reads on the list and on
 * the sample badges.
 */
export const SAMPLE_STATUS_LABELS: Record<
  SampleStatus,
  { en: string; ar: string }
> = {
  received: { en: "Received", ar: "مستلمة" },
  in_progress: { en: "In Progress", ar: "قيد الفحص" },
  awaiting_review: { en: "Awaiting Review", ar: "بانتظار المراجعة" },
  approved: { en: "Approved", ar: "معتمدة" },
  reported: { en: "Reported", ar: "مُصدرة" },
  cancelled: { en: "Cancelled", ar: "ملغاة" },
};

/** Which of the three approval stages a review entry belongs to. */
const APPROVAL_STAGES = [
  "lab_supervisor",
  "tech_manager",
  "qa",
] as const;

export type ApprovalStage = (typeof APPROVAL_STAGES)[number];

export type ReviewDecision = "approved" | "changes_requested";

/**
 * Test review lifecycle. `"draft"` was added in Phase 0 — a freshly-created
 * test that has not entered the approval chain.
 */
const TEST_REVIEW_STATUSES = [
  "draft",
  "pending",
  "in_progress",
  "changes_requested",
  "awaiting_lab_supervisor",
  "awaiting_tech_manager",
  "awaiting_qa",
  "qa_approved",
] as const;

export type TestReviewStatus = (typeof TEST_REVIEW_STATUSES)[number];

/** A completed sign-off for one of the three approval stages. */
export interface StageApproval {
  /** Stage this approval covers. */
  stage: ApprovalStage;
  /** Role that owns this stage — used to gate UI actions. */
  approverRole: Role;
  /** Display name of the person who approved. */
  approverName: string;
  approverId: string;
  approverEmail: string;
  /** ISO timestamp when they signed off. */
  approvedAt: string;
  /** Optional reviewer comment. */
  comment?: string;
}

/** One entry in a test's append-only review history. */
export interface TestReviewEntry {
  id: string;
  reviewerId: string;
  reviewerEmail: string;
  /** Free-form display name for the person taking this action. */
  reviewerName?: string;
  /** Role that took this action — drives stage gating. */
  reviewerRole?: Role;
  decision: ReviewDecision;
  /** Which approval stage this entry advances/cancels. */
  stage?: ApprovalStage;
  reason?: string;
  comment?: string;
  previousReviewStatus: TestReviewStatus;
  newReviewStatus: TestReviewStatus;
  createdAt: string;
}

export interface ParameterValue {
  id: string;
  name: string;
  value: string;
  unit: string;
  min: number | null;
  max: number | null;
  /**
   * Numeric for Range/Max/Min limits, but textual for Pass / Fail, Text and
   * Not Detected limits (e.g. "Absent", "Clear").
   */
  target?: number | string | null;
  limitType?: string;
  /** Measurement uncertainty (e.g. "±0.05"). */
  mu?: string;
  /** Analytical method (e.g. "Titration"). */
  method?: string;
  /** Reference / standard method number (e.g. "ISO 10523"). */
  reference?: string;
  status: ParameterStatus;
  note?: string;
}

/**
 * A snapshot of an analyst assigned to a test.
 *
 * The picker needs to render a name without a second round-trip, and the
 * mock store must survive a page reload — so the display fields are copied
 * onto the test rather than looked up on demand.
 */
export interface TestAnalyst {
  /** `users.id` — a UUID in API mode, an `A0xx` id in the mock corpus. */
  id: string;
  /** `users.full_name`. */
  name: string;
  /** `users.full_name_ar` — empty when the user has no Arabic name. */
  nameAr: string;
  /** `users.email`. */
  email: string;
}

export interface Test {
  id: string;
  sampleId: string;
  name: string;
  category: string;
  method: string;
  /** User-ID of the PRIMARY assigned analyst. NOT a display name — see
   *  `presentation/components/features/tests/TestRowExpandable.tsx`. */
  assignedTo: string | null;
  /**
   * EVERY analyst assigned to this test, primary first.
   *
   * THE BACKEND CANNOT HOLD THIS. `tests.analyst_user_id` is a single
   * nullable FK — there is no join table and no migration that ever added
   * one — so `assignedTo` is the only part with a server-side home and this
   * list is the SPA's own record.
   *
   * Optional, so tests created before this field existed (and those built
   * by `useCloneSample` / `ReplicateTestsDialog`) still type-check and
   * render — the UI falls back to `assignedTo` alone.
   */
  assignedAnalysts?: TestAnalyst[];
  reviewStatus: TestReviewStatus;
  parameters: ParameterValue[];
  reviewHistory: TestReviewEntry[];
  /** Three sign-off slots — one per approval stage. */
  approvals: Record<ApprovalStage, StageApproval | null>;
  submittedAt?: string;
  /** Set when QA signs off the final stage. */
  qaApprovedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Sample {
  id: string;
  clientId: string;
  clientName: string;
  sampleType: string;
  description: string;
  status: string;
  /** Analyst DISPLAY NAME (unlike `Test.assignedTo`, which is an ID). */
  assignedAnalyst: string | null;
  receivedDate: string;
  completedDate: string | null;
  priority: SamplePriority;
  tests: Test[];

  // Extended metadata shown on the COA Sample Details card. All optional so
  // older samples without them fall back to "—".
  sampleName?: string;
  batchNumber?: string;
  mfgDate?: string;
  expiryDate?: string;
  testStartDate?: string;
  testCompletionDate?: string;
  environmentalConditions?: string;

  // The reception desk's fields. The backend's `samples` table carries these
  // but the lab-workflow store does not, so a sample loaded from the backend
  // is merged onto this shape by the sample detail page. Optional because the
  // mock corpus has no such values.
  /** The receptionist's reference number (the wire's `reference_no`). */
  referenceNo?: string;
  /** The product's storage condition, e.g. "Ambient" / "Chilled". */
  storageCondition?: string;
  /** The product quantity, as the receptionist recorded it. */
  productQty?: string;
}