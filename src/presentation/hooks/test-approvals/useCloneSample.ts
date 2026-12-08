// =========================================================================
// useCloneSample — the shared machinery behind "reissue" and "supplementary".
//
// Both actions clone an approved sample into a new one, preserving every
// byte of test work (approvals, review history, parameter values) and
// refreshing only the wrapper fields (id, status, a handful of dates).
// They differ in exactly two places:
//
//   * the id suffix letter — `R` for reissue, `S` for supplementary
//   * the new sample's status — "Reissue" / "Supplementary"
//
// The two chains are independent: reissuing `FD/2024/0001-R1` yields
// `FD/2024/0001-R2`, while supplementing the same source yields
// `FD/2024/0001-S1`. Both are monotonic — a deleted middle link does NOT
// reuse its number.
//
// This module also owns the id-suffix arithmetic, which the two callers
// previously each implemented by hand.
// =========================================================================

import { useCallback, useRef, useState } from "react";
import { useAppContext } from "@/presentation/providers/AppContext";
import { usePermissions } from "@/presentation/hooks/usePermissions";
import {
  samplesStore,
  notifyStoreChanged,
  findSample,
} from "@/infrastructure/mock/repositories/sampleStore";
import type { MockSample, Test } from "@/infrastructure/mock/data/samples";

import { todayDate } from "@/shared/lib/date-format";

/** Escape a literal for use inside a RegExp. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Pure — exported for testability.
 *
 * Given the source id, the current set of ids in the store and the suffix
 * letter, compute the next available `<base>-<letter><n>` id. Chains are
 * supported: cloning `FD/2024/0001-R1` yields the same base `FD/2024/0001`.
 * Suffixes are monotonic — a deleted middle link does NOT reuse its number.
 */
export function nextCloneId(
  sourceId: string,
  existingIds: string[],
  letter: string,
): string {
  // Strip any existing -<letter>\d+ tail to find the base id.
  const base = sourceId.replace(new RegExp(`-${letter}\\d+$`), "");
  const pattern = new RegExp(`^${escapeRegExp(base)}-${letter}(\\d+)$`);
  const used = existingIds
    .filter((id) => pattern.test(id))
    .map((id) => {
      const m = new RegExp(`-${letter}(\\d+)$`).exec(id);
      return m ? parseInt(m[1], 10) : NaN;
    })
    .filter((n) => Number.isFinite(n));
  const next = (used.length ? Math.max(...used) : 0) + 1;
  return `${base}-${letter}${next}`;
}

/** Pure. Returns the highest `T-NNN` integer across the store, or 0. */
export function maxExistingTestNumber(samples: MockSample[]): number {
  let m = 0;
  for (const s of samples) {
    for (const t of s.tests) {
      const match = /^T-(\d+)$/.exec(t.id);
      if (match) m = Math.max(m, parseInt(match[1], 10));
    }
  }
  return m;
}

/** Pure. Returns the highest `P-NN` integer across the store, or 0. */
export function maxExistingParamNumber(samples: MockSample[]): number {
  let m = 0;
  for (const s of samples) {
    for (const t of s.tests) {
      for (const p of t.parameters) {
        const match = /^P-(\d+)$/.exec(p.id);
        if (match) m = Math.max(m, parseInt(match[1], 10));
      }
    }
  }
  return m;
}

/** What a clone returns. */
export interface CloneSampleResult {
  newSample: MockSample;
  newId: string;
}

/**
 * The clone action's input. `reason` is captured for future audit; it is not
 * stored today.
 */
export interface CloneSampleInput {
  sourceSampleId: string;
  reason?: string;
}

/**
 * Build the clone action for one suffix/status pair.
 *
 * @param letter The id suffix letter — `R` or `S`.
 * @param status The status the cloned sample is given.
 */
export function useCloneSample(letter: string, status: string) {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  // The gate is now SERVER-RESOLVED: `specifications.write` is read from the
  // signed-in user's permission set, so a tenant-defined role granted the
  // permission may reissue / supplement a sample, and a built-in role that
  // was NOT granted it may not.
  const permissions = usePermissions();

  // `usePermissions` returns a fresh object on every render, so depending on
  // it directly would rebuild the callback on every render and defeat the
  // memoization the old `currentRole` dependency provided. This token is a
  // stable STRING that changes only when the resolved permission set does.
  const permissionToken = [...permissions.permissions].sort().join("|");

  const clone = useCallback(
    (input: CloneSampleInput): CloneSampleResult | null => {
      setError(null);

      if (!permissions.has("specifications.write")) {
        setError(isRtl ? "غير مصرح" : "Not authorized");
        return null;
      }
      // Guard against double-click races.
      if (inFlight.current) return null;

      const source = findSample(input.sourceSampleId);
      if (!source) {
        setError(isRtl ? "العينة غير موجودة" : "Sample not found");
        return null;
      }

      inFlight.current = true;
      try {
        const existingIds = samplesStore.map((s) => s.id);
        const newId = nextCloneId(source.id, existingIds, letter);

        // structuredClone correctly handles nested arrays (tests, parameters,
        // reviewHistory) and the nested approvals object. ISO date strings
        // clone as strings — which is what the rest of the code expects.
        const cloned: MockSample = structuredClone(source);

        const today = todayDate();
        const now = new Date().toISOString();

        // Regenerate unique test/parameter ids so the copy is safe to
        // mutate further without colliding with the source's ids.
        let testSeq = maxExistingTestNumber(samplesStore) + 1;
        cloned.id = newId;
        cloned.status = status;
        cloned.receivedDate = today;
        cloned.completedDate = null;
        cloned.testStartDate = undefined;
        cloned.testCompletionDate = undefined;
        cloned.tests = cloned.tests.map((t: Test) => {
          let paramSeq = maxExistingParamNumber(samplesStore) + 1;
          const newTestId = `T-${String(testSeq++).padStart(3, "0")}`;
          return {
            ...t,
            id: newTestId,
            sampleId: newId,
            createdAt: now,
            updatedAt: now,
            parameters: t.parameters.map((p) => ({
              ...p,
              id: `P-${String(paramSeq++).padStart(2, "0")}`,
            })),
            // approvals, reviewHistory, parameter values, submittedAt,
            // qaApprovedAt, assignedTo, reviewStatus — all carried over
            // as-is (per the "Keep everything as-is" requirement).
          };
        });

        samplesStore.push(cloned);
        notifyStoreChanged();
        return { newSample: cloned, newId };
      } finally {
        inFlight.current = false;
      }
    },
    [permissionToken, isRtl, letter, status],
  );

  return { clone, error };
}
