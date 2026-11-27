// =========================================================================
// useSupplementarySample — clone an approved sample into a new one with
// id `<base>-S<next>`. Mirrors useReissueSample: preserves every byte of
// test work on the new sample, but the new sample's status is
// "Supplementary" instead of "Reissue", and the user is expected to add
// additional tests/parameters via the existing "Add Test" flow on the
// detail page. Chains: FD/2024/0001-S1 -> -S2 -> -S3.
//
// The cloning machinery lives in `useCloneSample`; this hook binds it to
// the supplementary suffix and status.
// =========================================================================

import { useCloneSample, nextCloneId } from "./useCloneSample";
import type {
  SupplementarySampleInput,
  SupplementarySampleResult,
} from "./types";

/**
 * Pure — exported for testability.
 *
 * Compute the next available `<base>-S<n>` id. Independent from
 * nextReissueId's counter — reissuing and supplementing a sample produce
 * parallel chains.
 */
export function nextSupplementaryId(
  sourceId: string,
  existingIds: string[],
): string {
  return nextCloneId(sourceId, existingIds, "S");
}

export function useSupplementarySample() {
  const { clone, error } = useCloneSample("S", "Supplementary");

  const supplementary = (
    input: SupplementarySampleInput,
  ): SupplementarySampleResult | null => clone(input);

  return { supplementary, error };
}
