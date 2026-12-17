/**
 * The MOCK `SampleTestRepository` adapter.
 *
 * WHY THIS IS PINNED: the mock adapter reads and writes the SAME array the
 * lab approval workflow uses (`samplesStore`). The new port must not fork
 * the mock's storage — a mock sample that loses its seeded tests, or an
 * added test that does not survive a remount, would break the approval
 * workflow that the whole lab page is built around.
 *
 * NOTE ON `localStorage`: nothing here touches it — it is broken under this
 * Node/jsdom combination.
 */

import { describe, expect, it } from "vitest";

import { mockSampleTestRepository } from "@/infrastructure/api/repositories/sampleTestRepository";
import {
  findSample,
  notifyStoreChanged,
  samplesStore,
} from "@/infrastructure/mock/repositories/sampleStore";
import type { Test } from "@/domain/sample/model";

/** A sample the mock corpus knows, with its seeded tests. */
const KNOWN = samplesStore[0];

function aTest(sampleId: string, id: string): Test {
  return {
    id,
    sampleId,
    name: "Added Test",
    category: "From Quotation",
    method: "",
    assignedTo: null,
    assignedAnalysts: [],
    reviewStatus: "draft",
    parameters: [],
    reviewHistory: [],
    approvals: { lab_supervisor: null, tech_manager: null, qa: null },
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

describe("the mock SampleTestRepository", () => {
  it("lists a mock sample's seeded tests", async () => {
    const result = await mockSampleTestRepository.list(KNOWN.id);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.length).toBe(KNOWN.tests.length);
    expect(result.value.map((t) => t.id)).toEqual(
      KNOWN.tests.map((t) => t.id),
    );
  });

  it("reports an unknown sample as NOT FOUND", async () => {
    const result = await mockSampleTestRepository.list("FD-NOPE-0001");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });

  it("adds a test to the store the approval workflow reads", async () => {
    const before = findSample(KNOWN.id)!.tests.length;

    const result = await mockSampleTestRepository.create(
      KNOWN.id,
      aTest(KNOWN.id, "T-ADDED-1"),
    );

    expect(result.ok).toBe(true);
    // The store itself carries it — not a copy the adapter kept.
    expect(findSample(KNOWN.id)!.tests.length).toBe(before + 1);
    expect(
      findSample(KNOWN.id)!.tests.some((t) => t.id === "T-ADDED-1"),
    ).toBe(true);

    // Clean up, so the corpus is unchanged for the next test.
    const sample = findSample(KNOWN.id)!;
    sample.tests = sample.tests.filter((t) => t.id !== "T-ADDED-1");
    notifyStoreChanged();
  });

  it("patches a test in place, keeping its other fields", async () => {
    const target = findSample(KNOWN.id)!.tests[0];
    const originalName = target.name;

    const result = await mockSampleTestRepository.update(target.id, {
      name: "Renamed Test",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.name).toBe("Renamed Test");
    // The rest of the row survived the patch.
    expect(result.value.id).toBe(target.id);
    expect(result.value.sampleId).toBe(target.sampleId);
    expect(result.value.createdAt).toBe(target.createdAt);

    // Restore.
    const sample = findSample(KNOWN.id)!;
    sample.tests = sample.tests.map((t) =>
      t.id === target.id ? { ...t, name: originalName } : t,
    );
    notifyStoreChanged();
  });

  it("reports an unknown test as NOT FOUND", async () => {
    const result = await mockSampleTestRepository.update("T-NOPE", {
      name: "x",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });

  it("removes a test from the store", async () => {
    await mockSampleTestRepository.create(KNOWN.id, aTest(KNOWN.id, "T-REMOVE-1"));
    const before = findSample(KNOWN.id)!.tests.length;

    const result = await mockSampleTestRepository.remove("T-REMOVE-1");

    expect(result.ok).toBe(true);
    expect(findSample(KNOWN.id)!.tests.length).toBe(before - 1);
    expect(
      findSample(KNOWN.id)!.tests.some((t) => t.id === "T-REMOVE-1"),
    ).toBe(false);
  });

  it("reports removing an unknown test as NOT FOUND", async () => {
    const result = await mockSampleTestRepository.remove("T-NOPE");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });
});
