/**
 * Mock `WorkOrderRepository` — the in-memory half of the client-request
 * contract.
 *
 * The mock adapter is what runs when `VITE_USE_API` is off, which is the
 * DEFAULT. So its behaviour is the behaviour users actually see in mock mode,
 * and it must not drift from what the backend enforces. These tests pin the
 * rules that the backend's service layer also enforces:
 *
 *   - the stage machine (no skipping a stage)
 *   - a rejection reason is required for `te_rejected`
 *   - a rejection reason is only accepted for `te_rejected`
 *   - filters and pagination behave like the server's `q`/`stage` params
 *
 * The store is module-level and mutable, so every test resets it.
 */

import { describe, expect, it, beforeEach } from "vitest";
import {
  mockWorkOrderRepository,
  filterWorkOrders,
} from "@/infrastructure/mock/repositories/workOrderRepository";
import {
  resetWorkOrdersStore,
  workOrdersStore,
} from "@/infrastructure/mock/data/workOrderStore";
import { WORK_ORDER_STAGES } from "@/domain/workOrder/model";

const repo = mockWorkOrderRepository;

beforeEach(() => {
  resetWorkOrdersStore();
});

describe("list", () => {
  it("returns the seeded work orders with a total that matches the page size", async () => {
    const result = await repo.list({ limit: 10, offset: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.items.length).toBeGreaterThan(0);
    expect(result.value.total).toBeGreaterThanOrEqual(
      result.value.items.length,
    );
  });

  it("filters by stage", async () => {
    const result = await repo.list({ stage: "te_pending", limit: 100, offset: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.items.length).toBeGreaterThan(0);
    for (const wo of result.value.items) {
      expect(wo.stage).toBe("te_pending");
    }
  });

  it("filters by a case-insensitive search over id, client and AOF number", async () => {
    const all = await repo.list({ limit: 100, offset: 0 });
    expect(all.ok).toBe(true);
    if (!all.ok) return;
    const sample = all.value.items[0];
    const needle = sample.clientName.slice(0, 4).toLowerCase();

    const result = await repo.list({ search: needle, limit: 100, offset: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.items.length).toBeGreaterThan(0);
    for (const wo of result.value.items) {
      const hay = [
        wo.id,
        wo.clientName,
        wo.sampleName,
        wo.aofNumber,
        wo.description,
      ]
        .join(" ")
        .toLowerCase();
      expect(hay).toContain(needle);
    }
  });

  it("paginates without losing rows", async () => {
    const all = await repo.list({ limit: 200, offset: 0 });
    expect(all.ok).toBe(true);
    if (!all.ok) return;
    const total = all.value.total;

    const first = await repo.list({ limit: 1, offset: 0 });
    const second = await repo.list({ limit: 1, offset: 1 });
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;

    expect(first.value.items).toHaveLength(1);
    expect(first.value.total).toBe(total);
    expect(second.value.total).toBe(total);
    expect(first.value.items[0].id).not.toBe(second.value.items[0].id);
  });
});

describe("filterWorkOrders", () => {
  it("filters by clientId", () => {
    const target = workOrdersStore.find((w) => w.clientId);
    expect(target).toBeDefined();
    if (!target) return;
    const filtered = filterWorkOrders({ clientId: target.clientId! });
    expect(filtered.length).toBeGreaterThan(0);
    for (const wo of filtered) {
      expect(wo.clientId).toBe(target.clientId);
    }
  });

  it("filters by an inclusive date range", () => {
    const all = filterWorkOrders({});
    expect(all.length).toBeGreaterThan(0);
    const boundary = all[0].requestedAt.slice(0, 10);
    const from = filterWorkOrders({ fromDate: boundary });
    expect(from.length).toBeGreaterThan(0);
    for (const wo of from) {
      expect(wo.requestedAt.slice(0, 10) >= boundary).toBe(true);
    }
  });
});

describe("get", () => {
  it("returns the work order", async () => {
    const list = await repo.list({ limit: 1, offset: 0 });
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    const id = list.value.items[0].id;

    const result = await repo.get(id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.id).toBe(id);
  });

  it("returns a not-found error for an unknown id", async () => {
    const result = await repo.get("WO-does-not-exist");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("not_found");
  });
});

describe("create", () => {
  it("creates a work order in the `client_requested` stage", async () => {
    const result = await repo.create({
      clientName: "Acme Industries",
      sampleType: "Water",
      sampleName: "Borehole A",
      receivedVia: "email",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const created = await repo.get(result.value.id);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.stage).toBe("client_requested");
    expect(created.value.clientName).toBe("Acme Industries");
    expect(created.value.stageHistory.length).toBe(1);
  });

  it("rejects a create with no client name", async () => {
    const result = await repo.create({ clientName: "   " });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("validation_failed");
  });
});

describe("transition — the stage machine", () => {
  async function makeAt(stage: string): Promise<string> {
    const created = await repo.create({
      clientName: "Acme Industries",
      receivedVia: "email",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("create failed");
    let id = created.value.id;

    // Walk the legal path to the requested stage.
    const path: Record<string, string[]> = {
      csr_drafting: ["csr_drafting"],
      te_pending: ["csr_drafting", "te_pending"],
      te_approved: ["csr_drafting", "te_pending", "te_approved"],
      te_rejected: ["csr_drafting", "te_pending", "te_rejected"],
    };
    for (const step of path[stage] ?? []) {
      const moved = await repo.transition(id, {
        toStage: step as never,
        ...(step === "te_rejected" ? { rejectionReason: "Missing method" } : {}),
      });
      expect(moved.ok).toBe(true);
      if (!moved.ok) throw new Error("transition failed");
    }
    return id;
  }

  it("allows a legal transition and records it in the history", async () => {
    const id = await makeAt("csr_drafting");
    const moved = await repo.transition(id, { toStage: "te_pending" });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.value.stage).toBe("te_pending");
    expect(moved.value.fromStage).toBe("csr_drafting");

    const history = await repo.listStageHistory(id);
    expect(history.ok).toBe(true);
    if (!history.ok) return;
    expect(history.value.length).toBe(3);
    expect(history.value.at(-1)?.stage).toBe("te_pending");
  });

  it("refuses to skip a stage", async () => {
    const id = await makeAt("csr_drafting");
    // csr_drafting -> te_approved is not a legal edge.
    const moved = await repo.transition(id, { toStage: "te_approved" });
    expect(moved.ok).toBe(false);
    if (moved.ok) return;
    expect(moved.error.code).toBe("validation_failed");

    const after = await repo.get(id);
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect(after.value.stage).toBe("csr_drafting");
  });

  it("requires a rejection reason for te_rejected", async () => {
    const id = await makeAt("te_pending");
    const moved = await repo.transition(id, { toStage: "te_rejected" });
    expect(moved.ok).toBe(false);
    if (moved.ok) return;
    expect(moved.error.code).toBe("validation_failed");
  });

  it("rejects a rejection reason on a stage that is not te_rejected", async () => {
    const id = await makeAt("te_pending");
    const moved = await repo.transition(id, {
      toStage: "te_approved",
      rejectionReason: "not needed here",
    });
    expect(moved.ok).toBe(false);
    if (moved.ok) return;
    expect(moved.error.code).toBe("validation_failed");
  });

  it("allows a rejected request to be sent back for revision", async () => {
    const id = await makeAt("te_rejected");
    const moved = await repo.transition(id, { toStage: "csr_drafting" });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.value.stage).toBe("csr_drafting");
  });

  it("returns not-found for an unknown work order", async () => {
    const moved = await repo.transition("WO-nope", { toStage: "csr_drafting" });
    expect(moved.ok).toBe(false);
    if (moved.ok) return;
    expect(moved.error.code).toBe("not_found");
  });
});

describe("test rows", () => {
  it("adds, updates and removes a row", async () => {
    const created = await repo.create({
      clientName: "Acme Industries",
      receivedVia: "email",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const id = created.value.id;

    const added = await repo.addTestRow(id, {
      testRequired: "pH",
      techniqueInstrument: "pH meter",
      status: "applicable",
      reference: "",
      numberOfSamples: "1",
      columnName: "C-1",
      std: "",
      chemicalReagent: "",
      timeFrame: "",
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.value.id).toBeTruthy();
    expect(added.value.position).toBe(0);

    const updated = await repo.updateTestRow(id, added.value.id, {
      testRequired: "pH @ 25C",
      techniqueInstrument: "pH meter",
      status: "applicable",
      reference: "",
      numberOfSamples: "1",
      columnName: "C-1",
      std: "",
      chemicalReagent: "",
      timeFrame: "",
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.value.testRequired).toBe("pH @ 25C");
    expect(updated.value.id).toBe(added.value.id);

    const rows = await repo.listTestRows(id);
    expect(rows.ok).toBe(true);
    if (!rows.ok) return;
    expect(rows.value).toHaveLength(1);

    const removed = await repo.removeTestRow(id, added.value.id);
    expect(removed.ok).toBe(true);
    const after = await repo.listTestRows(id);
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect(after.value).toHaveLength(0);
  });

  it("returns not-found when removing a row that does not exist", async () => {
    const created = await repo.create({
      clientName: "Acme Industries",
      receivedVia: "email",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const removed = await repo.removeTestRow(created.value.id, "WOTR-nope");
    expect(removed.ok).toBe(false);
    if (removed.ok) return;
    expect(removed.error.code).toBe("not_found");
  });
});

describe("attachments", () => {
  it("uploads and removes an attachment", async () => {
    const created = await repo.create({
      clientName: "Acme Industries",
      receivedVia: "email",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const id = created.value.id;

    const uploaded = await repo.uploadAttachments(id, [
      new File(["request-form"], "request-form.pdf", {
        type: "application/pdf",
      }),
    ]);
    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) return;
    expect(uploaded.value).toHaveLength(1);
    expect(uploaded.value[0].id).toBeTruthy();
    expect(uploaded.value[0].name).toBe("request-form.pdf");

    const list = await repo.listAttachments(id);
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    expect(list.value).toHaveLength(1);

    const removed = await repo.removeAttachment(id, uploaded.value[0].id);
    expect(removed.ok).toBe(true);
    const after = await repo.listAttachments(id);
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect(after.value).toHaveLength(0);
  });
});

describe("listStages", () => {
  it("returns the nine-stage catalogue with its legal successors", async () => {
    const result = await repo.listStages();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toHaveLength(WORK_ORDER_STAGES.length);
    expect(result.value.map((s) => s.value)).toEqual([...WORK_ORDER_STAGES]);

    const clientRequested = result.value.find(
      (s) => s.value === "client_requested",
    );
    expect(clientRequested?.nextStages).toEqual(["csr_drafting"]);

    const tePending = result.value.find((s) => s.value === "te_pending");
    expect(tePending?.isTeDecision).toBe(false);
    expect(tePending?.nextStages).toEqual(["te_approved", "te_rejected"]);

    const ready = result.value.find((s) => s.value === "ready_for_receiving");
    expect(ready?.nextStages).toEqual([]);
  });
});
