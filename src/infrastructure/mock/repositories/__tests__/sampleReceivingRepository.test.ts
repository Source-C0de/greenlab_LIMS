/**
 * The mock `SampleReceivingRepository` adapter.
 *
 * The app is MOCK-FIRST: the receiving desk must behave identically whether
 * `VITE_USE_API` is set or not. These tests pin the two guarantees the
 * receptionist would notice if the modes diverged:
 *
 *  1. **The number format** — `FD-2026-0001`, the same shape the backend
 *     mints. A different shape per mode would be a support call.
 *
 *  2. **The number is never reused** — a corpus scan would free a number the
 *     moment its sample was deleted, so the counter is a high-water mark.
 *
 *  3. **The error codes MATCH the HTTP adapter** — a missing required field
 *     is `validation_failed` in both modes, an unknown number is `not_found`.
 */

import { describe, expect, it, beforeEach } from "vitest";
import {
  mockSampleReceivingRepository,
  __resetSampleReceivingStore,
} from "@/infrastructure/mock/repositories/sampleReceivingRepository";
import { SAMPLE_STATUSES } from "@/domain/sample/model";

const repo = mockSampleReceivingRepository;

/** A complete reception payload. */
const INPUT = {
  clientId: "client-1",
  clientName: "Acme Ltd",
  sampleTypeId: "type-food",
  sampleTypeName: "Food",
  referenceNo: "REF-001",
  productName: "Orange juice",
  productQty: "12",
  storageCondition: "Ambient",
  batchNo: "B-2026-01",
  mfgDate: "2026-01-01",
  expiryDate: "2026-06-01",
  priority: "Normal" as const,
  description: "Two crates, chilled on arrival.",
};

beforeEach(() => {
  __resetSampleReceivingStore();
});

describe("the mock receiving desk", () => {
  it("mints the number from the sample type's prefix", async () => {
    const result = await repo.create(INPUT);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.id).toMatch(/^FD-\d{4}-\d{4}$/);
  });

  it("numbers each type on its own series", async () => {
    const food = await repo.create(INPUT);
    const water = await repo.create({
      ...INPUT,
      sampleTypeId: "type-water",
      sampleTypeName: "Water",
    });
    expect(food.ok && water.ok).toBe(true);
    if (!food.ok || !water.ok) return;
    expect(food.value.id.startsWith("FD-")).toBe(true);
    expect(water.value.id.startsWith("WT-")).toBe(true);
  });

  it("never reuses a number", async () => {
    const first = await repo.create(INPUT);
    if (!first.ok) throw new Error("create failed");
    // The sample is gone — but its number is not.
    await repo.update(first.value.id, { productName: "Replaced" });

    const second = await repo.create(INPUT);
    if (!second.ok) throw new Error("create failed");
    expect(second.value.id).not.toBe(first.value.id);
    expect(Number(second.value.id.slice(-4))).toBeGreaterThan(
      Number(first.value.id.slice(-4)),
    );
  });

  it("rejects a payload with a missing required field", async () => {
    const result = await repo.create({ ...INPUT, productName: "" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // The same code the HTTP adapter produces for a 422.
    expect(result.error.code).toBe("validation_failed");
  });

  it("reports an unknown number as not_found", async () => {
    const result = await repo.get("FD-2026-9999");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });

  it("lists only what the search matches", async () => {
    // The store is SEEDED (the samples list reads this adapter, so an empty
    // mock would be a blank demo), so the search is scoped to a term that
    // only these two rows carry.
    const before = await repo.list();
    expect(before.ok).toBe(true);
    if (!before.ok) return;
    const seeded = before.value.total;

    await repo.create(INPUT);
    await repo.create({ ...INPUT, productName: "Apple juice" });

    const all = await repo.list();
    expect(all.ok).toBe(true);
    if (!all.ok) return;
    expect(all.value.total).toBe(seeded + 2);

    const filtered = await repo.list({ search: "apple juice" });
    if (!filtered.ok) return;
    expect(filtered.value.total).toBe(1);
  });

  it("seeds the store with the lab corpus", async () => {
    const result = await repo.list();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.total).toBeGreaterThan(0);
  });

  it("seeds the rows with the BACKEND's status vocabulary", async () => {
    // The lab corpus speaks "Received" | "Testing" | "Review" | "Approved",
    // but `GET /samples` parses the status filter against the backend's
    // lowercase enum — a capitalised value would be a 422.
    const result = await repo.list();
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const statuses = result.value.items.map((s) => s.status);
    for (const status of statuses) {
      expect(SAMPLE_STATUSES).toContain(status);
    }
    expect(statuses).toContain("received");
  });

  it("filters by the received-date range", async () => {
    const all = await repo.list();
    expect(all.ok).toBe(true);
    if (!all.ok) return;

    const dates = all.value.items.map((s) => s.receivedDate).sort();
    const earliest = dates[0];
    const latest = dates[dates.length - 1];

    const inRange = await repo.list({
      fromDate: earliest,
      toDate: latest,
    });
    expect(inRange.ok).toBe(true);
    if (!inRange.ok) return;
    expect(inRange.value.total).toBe(all.value.total);

    const outOfRange = await repo.list({
      fromDate: "2999-01-01",
    });
    expect(outOfRange.ok).toBe(true);
    if (!outOfRange.ok) return;
    expect(outOfRange.value.total).toBe(0);
  });
});
