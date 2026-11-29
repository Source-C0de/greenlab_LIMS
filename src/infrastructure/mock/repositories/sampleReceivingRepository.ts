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
 */

import type {
  ReceivingSample,
  SampleReceivingQuery,
  SampleReceivingRepository,
} from "@/domain/sample/ports";
import type { SamplePriority } from "@/domain/sample/model";
import { Err, Ok, notFound, validationFailed } from "@/domain/shared/result";
import type { Result } from "@/domain/shared/result";
import { paginate } from "@/domain/shared/pagination";
import type { Page } from "@/domain/shared/pagination";

import { SAMPLE_TYPE_PREFIXES } from "@/shared/lib/sample-id";

/** The prefix used when the sample type is not one of the known eight. */
const UNKNOWN_PREFIX = "MISC";

/** The receiving desk's rows. */
const store: ReceivingSample[] = [];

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

/** Reset the store — used by the mock-mode tests. */
export function __resetSampleReceivingStore(): void {
  store.length = 0;
  sequenceMarks.clear();
}

export type { SamplePriority };
