/**
 * In-memory `SampleReceivingRepository` adapter.
 *
 * Implements the port declared in `domain/sample/ports.ts` so the app stays
 * MOCK-FIRST: the receiving desk behaves identically whether `VITE_USE_API`
 * is set or not.
 *
 * ## The number is MONOTONIC
 *
 * The counter is a module-level high-water mark per (year, prefix) — the
 * same guarantee the backend's `sample_number_counters` table gives. A
 * corpus scan would free a number when its sample is deleted, so
 * `FD-2026-0001` could be handed out twice.
 *
 * ## The number FORMAT matches the backend
 *
 * `FD-2026-0001` — a dash, matching `QUO-2026-0001` and the catalogue
 * prefixes. A receptionist must not see a different number shape depending
 * on which mode the app is in.
 *
 * ## The error codes MATCH the HTTP adapter
 *
 * The same condition must produce the same `RepositoryErrorCode` in both
 * modes: an unknown number → `not_found`, a missing required field →
 * `validation_failed`.
 *
 * ## The store is SEEDED, not empty
 *
 * The reception desk used to start empty, which was fine while it was the
 * only consumer — but the samples LIST reads this same adapter, and an empty
 * list is a broken demo. So the store is seeded from the lab-workflow mock
 * corpus (`mockSamples`), projected onto the narrower reception shape.
 *
 * THE SEED USES THE BACKEND'S STATUS VOCABULARY. The lab-workflow corpus
 * speaks `"Received" | "Testing" | "Review" | "Approved"`, but the backend's
 * `SampleStatus` enum is the six lowercase values — and the samples list
 * sends the chosen status straight to `GET /samples`, which parses it against
 * that enum. A capitalised `"Approved"` would be a 422. So the seed maps the
 * lab vocabulary onto the wire one, and the two modes agree.
 */

import type {
  ReceivingSample,
  SampleReceivingQuery,
  SampleReceivingRepository,
} from "@/domain/sample/ports";
import type { SamplePriority, SampleStatus } from "@/domain/sample/model";
import { Err, Ok, notFound, validationFailed } from "@/domain/shared/result";
import type { Result } from "@/domain/shared/result";
import { paginate } from "@/domain/shared/pagination";
import type { Page } from "@/domain/shared/pagination";

import { mockSamples } from "@/infrastructure/mock/data/samples";
import { SAMPLE_TYPE_PREFIXES } from "@/shared/lib/sample-id";

/** The prefix used when the sample type is not one of the known eight. */
const UNKNOWN_PREFIX = "MISC";

/**
 * The lab-workflow status vocabulary → the backend's.
 *
 * Anything unmapped falls through to `received`, which is where a sample
 * starts and the only status every sample can legitimately have.
 */
const STATUS_TO_WIRE: Record<string, SampleStatus> = {
  Received: "received",
  Testing: "in_progress",
  Review: "awaiting_review",
  Approved: "approved",
};

/**
 * Project a lab-workflow mock sample onto the reception shape.
 *
 * The reception shape has no `tests[]` and no `assignedAnalyst`, so the
 * reception-only fields are synthesised. They are plausible, deterministic
 * values derived from the sample — not invented data detached from it.
 */
function toReceivingSample(
  sample: (typeof mockSamples)[number],
): ReceivingSample {
  return {
    id: sample.id,
    clientId: sample.clientId,
    clientName: sample.clientName,
    // The mock corpus has no type UUID, so the name serves as the id. The
    // field is a plain string on the port for exactly this reason.
    sampleTypeId: sample.sampleType,
    sampleTypeName: sample.sampleType,
    referenceNo: `REF-${sample.id}`,
    productName: sample.sampleName ?? sample.description,
    productQty: "1",
    storageCondition: "Ambient",
    batchNo: sample.batchNumber ?? "",
    mfgDate: sample.mfgDate ?? "",
    expiryDate: sample.expiryDate ?? "",
    priority: sample.priority,
    description: sample.description,
    receivedDate: sample.receivedDate,
    status: STATUS_TO_WIRE[sample.status] ?? "received",
  };
}

/** The receiving desk's rows. */
const store: ReceivingSample[] = mockSamples.map(toReceivingSample);

/**
 * The high-water mark of each number sequence, keyed by `prefix-year`.
 *
 * A number is never reused, even after the row that held it is deleted.
 */
const sequenceMarks = new Map<string, number>();

const YEAR = new Date().getFullYear();

/** Resolve a sample type name to its number prefix. */
function resolvePrefix(sampleTypeName: string): string {
  const normalized = sampleTypeName.trim().toLowerCase();
  for (const [key, prefix] of Object.entries(SAMPLE_TYPE_PREFIXES)) {
    if (key.toLowerCase() === normalized) return prefix;
  }
  return UNKNOWN_PREFIX;
}

/** Mint the next organised number for a prefix. */
function nextCode(prefix: string): string {
  const key = `${prefix}-${YEAR}`;
  const next = (sequenceMarks.get(key) ?? 0) + 1;
  sequenceMarks.set(key, next);
  return `${prefix}-${YEAR}-${String(next).padStart(4, "0")}`;
}

/** Case-insensitive substring match over the fields the desk searches. */
function matchesSearch(sample: ReceivingSample, needle: string): boolean {
  const hay = [
    sample.id,
    sample.clientName,
    sample.productName,
    sample.referenceNo,
    sample.batchNo,
    sample.sampleTypeName,
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(needle);
}

function filterSamples(
  query: SampleReceivingQuery,
  source: readonly ReceivingSample[] = store,
): ReceivingSample[] {
  const needle = query.search?.trim().toLowerCase() ?? "";
  return source.filter((s) => {
    if (needle && !matchesSearch(s, needle)) return false;
    if (query.clientId && s.clientId !== query.clientId) return false;
    if (query.status && s.status !== query.status) return false;
    if (query.sampleTypeId && s.sampleTypeId !== query.sampleTypeId) return false;
    // The date bounds are inclusive on both ends, matching the HTTP adapter's
    // `date_from` / `date_to`.
    if (query.fromDate && s.receivedDate < query.fromDate) return false;
    if (query.toDate && s.receivedDate > query.toDate) return false;
    return true;
  });
}

/** The fields the form must fill in. */
const REQUIRED_FIELDS = [
  "referenceNo",
  "productName",
  "productQty",
  "storageCondition",
  "batchNo",
  "description",
] as const;

export const mockSampleReceivingRepository: SampleReceivingRepository = {
  async list(
    query: SampleReceivingQuery = {},
  ): Promise<Result<Page<ReceivingSample>>> {
    return Ok(paginate(filterSamples(query), query));
  },

  async get(id: string): Promise<Result<ReceivingSample>> {
    const sample = store.find((s) => s.id === id);
    if (!sample) {
      return Err(notFound(`Sample ${id} not found`));
    }
    return Ok(sample);
  },

  async create(
    input: Omit<ReceivingSample, "id" | "status" | "receivedDate">,
  ): Promise<Result<{ id: string }>> {
    const missing = REQUIRED_FIELDS.filter((f) => !input[f]?.trim());
    if (missing.length > 0) {
      return Err(
        validationFailed(
          `Missing required field(s): ${missing.join(", ")}`,
          missing.map((field) => ({ field, message: "Required" })),
        ),
      );
    }

    // The number is minted here, not in the form — the same place the
    // backend mints it.
    const id = nextCode(resolvePrefix(input.sampleTypeName));
    const sample: ReceivingSample = {
      ...input,
      id,
      status: "received",
      receivedDate: new Date().toISOString(),
    };
    store.unshift(sample);
    return Ok({ id });
  },

  async update(
    id: string,
    patch: Partial<ReceivingSample>,
  ): Promise<Result<ReceivingSample>> {
    const index = store.findIndex((s) => s.id === id);
    if (index === -1) {
      return Err(notFound(`Sample ${id} not found`));
    }
    Object.assign(store[index], patch);
    return Ok(store[index]);
  },
};

/**
 * Reset the store — used by the mock-mode tests.
 *
 * It RE-SEEDS rather than clearing: the seeded corpus is the mock mode's
 * "real" data, and emptying it would leave the samples list blank.
 */
export function __resetSampleReceivingStore(): void {
  store.length = 0;
  store.push(...mockSamples.map(toReceivingSample));
  sequenceMarks.clear();
}

export type { SamplePriority };
