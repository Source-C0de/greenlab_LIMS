/**
 * Mock `SpecificationRepository` — the in-memory half of the specification
 * contract.
 *
 * The mock adapter is what runs when `VITE_USE_API` is off, which is the
 * DEFAULT. Its behaviour must not drift from what the backend enforces, so
 * these tests pin the same rules the backend's service layer does:
 *
 *   - the id IS the code (the backend's `SpecificationOut.id` carries the
 *     code, and the code is immutable after create)
 *   - a duplicate code is a conflict
 *   - a code / name is required
 *   - filters and pagination behave like the server's `search`/`status`
 *     params
 *   - an update that omits `category` PRESERVES the record's category
 *
 * The store is module-level and mutable, so every test resets it.
 */

import { describe, expect, it, beforeEach, afterEach } from "vitest";
import {
  mockSpecificationRepository,
  filterSpecifications,
} from "@/infrastructure/mock/repositories/specificationRepository";
import { mockSpecifications } from "@/infrastructure/mock/data/specifications";
import type { Specification } from "@/domain/specification/model";

const repo = mockSpecificationRepository;

/** The store is module-level and mutable — snapshot it so each test starts clean. */
let snapshot: Specification[];

beforeEach(() => {
  snapshot = mockSpecifications.map((s) => ({ ...s }));
});

afterEach(() => {
  mockSpecifications.splice(0, mockSpecifications.length, ...snapshot);
});

describe("the seeded store", () => {
  it("gives every record an id equal to its code", () => {
    // The backend's `SpecificationOut.id` carries the code, and the seeded
    // `testMasterData` FKs resolve against it. A record whose id differs
    // from its code would break every such cross-reference.
    for (const spec of mockSpecifications) {
      expect(spec.id).toBe(spec.code);
    }
  });
});

describe("list", () => {
  it("returns the seeded specifications with a matching total", async () => {
    const result = await repo.list({ limit: 10, offset: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.items.length).toBeGreaterThan(0);
    expect(result.value.total).toBe(mockSpecifications.length);
  });

  it("filters by status", async () => {
    const result = await repo.list({ status: "Pending", limit: 100, offset: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const spec of result.value.items) {
      expect(spec.status).toBe("Pending");
    }
  });

  it("filters by a case-insensitive search over the code and the name", async () => {
    const all = await repo.list({ limit: 100, offset: 0 });
    expect(all.ok).toBe(true);
    if (!all.ok) return;
    const sample = all.value.items[0];
    const needle = sample.code.slice(0, 5).toLowerCase();

    const result = await repo.list({ search: needle, limit: 100, offset: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.items.length).toBeGreaterThan(0);
    for (const spec of result.value.items) {
      const hay = [spec.id, spec.code, spec.name, spec.productName]
        .join(" ")
        .toLowerCase();
      expect(hay).toContain(needle);
    }
  });

  it("paginates like the server does", async () => {
    const first = await repo.list({ limit: 1, offset: 0 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.items).toHaveLength(1);
    expect(first.value.total).toBe(mockSpecifications.length);

    const second = await repo.list({ limit: 1, offset: 1 });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value.items[0].id).not.toBe(first.value.items[0].id);
  });

  it("exposes the same filter predicate the adapter uses", () => {
    const filtered = filterSpecifications({ status: "Approved" });
    for (const spec of filtered) {
      expect(spec.status).toBe("Approved");
    }
  });
});

describe("get", () => {
  it("finds a record by its code", async () => {
    const target = mockSpecifications[0];
    const result = await repo.get(target.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.id).toBe(target.id);
  });

  it("reports not_found for an unknown code", async () => {
    const result = await repo.get("NOPE-001");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });
});

describe("create", () => {
  it("creates a record whose id is its code", async () => {
    const result = await repo.create({
      code: "SPEC-NEW-001",
      name: "New Standard",
      issuanceDate: "2026-01-15",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.id).toBe("SPEC-NEW-001");
    expect(result.value.code).toBe("SPEC-NEW-001");
    expect(result.value.status).toBe("Draft");
    expect(result.value.parameters).toEqual([]);
  });

  it("adds the record to the store", async () => {
    const before = mockSpecifications.length;
    await repo.create({
      code: "SPEC-NEW-002",
      name: "Another Standard",
      issuanceDate: "2026-01-15",
    });
    expect(mockSpecifications.length).toBe(before + 1);
  });

  it("rejects a missing code", async () => {
    const result = await repo.create({
      code: "  ",
      name: "No Code",
      issuanceDate: "2026-01-15",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("validation_failed");
  });

  it("rejects a missing name", async () => {
    const result = await repo.create({
      code: "SPEC-NEW-003",
      name: "",
      issuanceDate: "2026-01-15",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("validation_failed");
  });

  it("rejects a duplicate code — the backend answers 409", async () => {
    const existing = mockSpecifications[0];
    const result = await repo.create({
      code: existing.code,
      name: "Duplicate",
      issuanceDate: "2026-01-15",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // The HTTP adapter maps the backend's 409 to `conflict`, so the mock must
    // report the SAME code for the SAME condition.
    expect(result.error.code).toBe("conflict");
  });
});

describe("update", () => {
  it("changes the name and the issuance date", async () => {
    const target = mockSpecifications[0];
    const result = await repo.update(target.id, {
      name: "Renamed Standard",
      issuanceDate: "2026-02-02",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.name).toBe("Renamed Standard");
    expect(result.value.issuanceDate).toBe("2026-02-02");
  });

  it("PRESERVES the category when the patch omits it", async () => {
    // Sending an empty string instead would silently wipe the record's
    // category on every edit — the bug the mock adapter's update guards
    // against.
    const target = mockSpecifications[0];
    target.category = "Water";

    const result = await repo.update(target.id, { name: "Still Named" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.category).toBe("Water");
  });

  it("keeps the id and the code immutable", async () => {
    const target = mockSpecifications[0];
    const result = await repo.update(target.id, {
      name: "Renamed",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.id).toBe(target.id);
    expect(result.value.code).toBe(target.code);
  });

  it("rejects an empty name — the backend's schema has min_length=1", async () => {
    const target = mockSpecifications[0];
    const before = target.name;
    const result = await repo.update(target.id, { name: "   " });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("validation_failed");
    // The record is left untouched.
    expect(target.name).toBe(before);
  });

  it("replaces the parameter set when the patch carries one", async () => {
    const target = mockSpecifications[0];
    const result = await repo.update(target.id, {
      parameters: [
        {
          parameterId: "PM-009",
          name: "Color",
          method: "Visual",
          unit: "Platinum-Cobalt",
          min: null,
          max: null,
          target: "Clear",
          limitType: "Text",
          mandatory: false,
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.parameters).toHaveLength(1);
    expect(result.value.parameters[0].parameterId).toBe("PM-009");
  });

  it("reports not_found for an unknown code", async () => {
    const result = await repo.update("NOPE-001", { name: "Nope" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });
});

describe("delete", () => {
  it("removes the record from the store", async () => {
    const target = mockSpecifications[0];
    const before = mockSpecifications.length;

    const result = await repo.delete(target.id);
    expect(result.ok).toBe(true);
    expect(mockSpecifications.length).toBe(before - 1);
    expect(mockSpecifications.find((s) => s.id === target.id)).toBeUndefined();
  });

  it("reports not_found for an unknown code", async () => {
    const result = await repo.delete("NOPE-001");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });
});
