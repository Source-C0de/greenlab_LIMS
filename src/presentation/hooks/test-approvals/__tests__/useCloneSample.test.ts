/**
 * The clone-id arithmetic behind "reissue" and "supplementary".
 *
 * ── Why this matters ──────────────────────────────────────────────────────
 *
 * Cloning a sample produces a NEW sample whose id must never collide with an
 * existing one. A collision would mean the clone overwrites its source in
 * the sample table — the copy would silently mutate the original's test
 * work, which is exactly what the "preserve everything as-is" requirement
 * forbids.
 *
 * The two clone flows share this arithmetic and differ only in the suffix
 * letter (`R` vs `S`), so they are pinned together here.
 */

import { describe, expect, it } from "vitest";
import { nextCloneId } from "@/presentation/hooks/test-approvals/useCloneSample";
import { nextReissueId } from "@/presentation/hooks/test-approvals/useReissueSample";
import { nextSupplementaryId } from "@/presentation/hooks/test-approvals/useSupplementarySample";

describe("nextCloneId", () => {
  it("starts a chain at 1 when the base is unused", () => {
    expect(nextCloneId("FD/2024/0001", [], "R")).toBe("FD/2024/0001-R1");
  });

  it("continues an existing chain", () => {
    expect(nextCloneId("FD/2024/0001", ["FD/2024/0001-R1"], "R")).toBe(
      "FD/2024/0001-R2",
    );
  });

  it("keeps the base when the source is itself a clone", () => {
    // Cloning a clone must not produce FD/2024/0001-R1-R1.
    expect(nextCloneId("FD/2024/0001-R1", ["FD/2024/0001-R1"], "R")).toBe(
      "FD/2024/0001-R2",
    );
  });

  it("does not reuse a number whose middle link was deleted", () => {
    // -R2 was deleted, so -R3 is free — but the counter must still be 3,
    // not 2, or the deleted id would be handed out again.
    expect(
      nextCloneId("FD/2024/0001", ["FD/2024/0001-R1", "FD/2024/0001-R3"], "R"),
    ).toBe("FD/2024/0001-R4");
  });

  it("keeps the two chains independent", () => {
    const existing = ["FD/2024/0001-R1", "FD/2024/0001-S1"];
    expect(nextCloneId("FD/2024/0001", existing, "R")).toBe("FD/2024/0001-R2");
    expect(nextCloneId("FD/2024/0001", existing, "S")).toBe("FD/2024/0001-S2");
  });

  it("ignores ids that only look like the chain", () => {
    // -R9 belongs to a different base and must not advance this chain.
    const existing = ["XY/2024/0001-R9", "FD/2024/0001-R1"];
    expect(nextCloneId("FD/2024/0001", existing, "R")).toBe("FD/2024/0001-R2");
  });

  it("treats regex metacharacters in the base literally", () => {
    // The base is interpolated into a RegExp, so `.` must not match
    // any character — otherwise "A.1" would match "A-1" and steal its slot.
    expect(nextCloneId("A.1", ["A-1-R1"], "R")).toBe("A.1-R1");
  });
});

describe("nextReissueId / nextSupplementaryId", () => {
  it("bind the shared arithmetic to their own suffix letter", () => {
    expect(nextReissueId("FD/2024/0001", ["FD/2024/0001-R1"])).toBe(
      "FD/2024/0001-R2",
    );
    expect(
      nextSupplementaryId("FD/2024/0001", ["FD/2024/0001-S1"]),
    ).toBe("FD/2024/0001-S2");
  });
});
