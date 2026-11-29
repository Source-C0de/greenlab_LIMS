// =========================================================================
// useReissueSample — clone an approved sample into a new one with id
// `<base>-R<next>`. The copy preserves every byte of test work
// (approvals, review history, parameter values); only the wrapper fields
// (id, status, a handful of dates) are refreshed. Chains are allowed:
// FD/2024/0001-R1 -> -R2 -> -R3.
//
// The cloning machinery lives in `useCloneSample`; this hook binds it to
// the reissue suffix and status.
// =========================================================================

import { useCloneSample, nextCloneId } from "./useCloneSample";
import type { ReissueSampleInput, ReissueSampleResult } from "./types";

/**
 * Pure — exported for testability.
 *
 * Given the source id and the current set of ids in the store, compute the
 * next available `<base>-R<n>` suffix. Chains are supported: reissuing
 * `FD/2024/0001-R1` yields the same base `FD/2024/0001`. Suffixes are
 * monotonic — a deleted middle link does NOT reuse its number.
 */
export function nextReissueId(sourceId: string, existingIds: string[]): string {
  return nextCloneId(sourceId, existingIds, "R");
}

export function useReissueSample() {
  const { clone, error } = useCloneSample("R", "Reissue");

  const reissue = (input: ReissueSampleInput): ReissueSampleResult | null =>
    clone(input);

  return { reissue, error };
}

// Re-exported for the supplementary hook and for tests.
export {
  maxExistingParamNumber,
  maxExistingTestNumber,
} from "./useCloneSample";
export type {
  CloneSampleInput,
  CloneSampleResult,
} from "./useCloneSample";
