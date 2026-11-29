/**
 * Stage parity — the frontend's client-request state machine must agree with
 * the backend's.
 *
 * The backend owns the authoritative table
 * (`backend/app/domains/client_requests/service_workflow.py`), and the frontend
 * mirrors it in `domain/workOrder/model.ts` so the UI can grey out impossible
 * actions before the server rejects them.
 *
 * These two copies CAN drift: the backend adds a stage or a rework edge and
 * the frontend's mirror goes stale. The failure mode is nasty — the UI offers
 * a transition that the server then 400s, or hides one that the server would
 * have accepted. So the expected values are transcribed here from the backend
 * source, with the citation on each block.
 *
 * If you change the backend's stage machine, change this file in the same
 * commit. The backend's own `test_service_workflow.py` pins the server side;
 * this pins the client side.
 */

import { describe, expect, it } from "vitest";
import {
  WORK_ORDER_STAGES,
  WORK_ORDER_TRANSITIONS,
  TE_DECISION_STAGES,
  TERMINAL_WORK_ORDER_STAGES,
  EARLY_WORK_ORDER_STAGES,
  CSR_VISIBLE_WORK_ORDER_STAGES,
  WORK_ORDER_RECEIVED_VIA,
  WORK_ORDER_TEST_STATUSES,
} from "@/domain/workOrder/model";

describe("client-request stage catalogue", () => {
  it("has the nine canonical stages, in the backend's order", () => {
    // `STAGE_ORDER` in service_workflow.py.
    expect([...WORK_ORDER_STAGES]).toEqual([
      "client_requested",
      "csr_drafting",
      "te_pending",
      "te_approved",
      "te_rejected",
      "quotation_drafting",
      "sales_order_pending",
      "sales_order_confirmed",
      "ready_for_receiving",
    ]);
  });

  it("has exactly the backend's legal transition edges", () => {
    // `ALLOWED_TRANSITIONS` in service_workflow.py.
    const expected: Record<string, readonly string[]> = {
      client_requested: ["csr_drafting"],
      csr_drafting: ["te_pending"],
      te_pending: ["te_approved", "te_rejected"],
      te_rejected: ["csr_drafting"],
      te_approved: ["quotation_drafting"],
      quotation_drafting: ["sales_order_pending"],
      sales_order_pending: ["sales_order_confirmed"],
      sales_order_confirmed: ["ready_for_receiving"],
      ready_for_receiving: [],
    };
    expect(WORK_ORDER_TRANSITIONS).toEqual(expected);
  });

  it("defines an edge for every stage and no others", () => {
    for (const stage of WORK_ORDER_STAGES) {
      expect(WORK_ORDER_TRANSITIONS[stage]).toBeDefined();
    }
    expect(Object.keys(WORK_ORDER_TRANSITIONS).sort()).toEqual(
      [...WORK_ORDER_STAGES].sort(),
    );
  });

  it("agrees with the backend on the technical-evaluation decision stages", () => {
    // `TE_DECISION_STAGES` in service_workflow.py.
    expect([...TE_DECISION_STAGES].sort()).toEqual(["te_approved", "te_rejected"]);
  });

  it("agrees with the backend on the terminal stage", () => {
    // `TERMINAL_STAGES` in service_workflow.py.
    expect([...TERMINAL_WORK_ORDER_STAGES]).toEqual(["ready_for_receiving"]);
    // A terminal stage must have no outgoing edges.
    expect(WORK_ORDER_TRANSITIONS.ready_for_receiving).toEqual([]);
  });

  it("agrees with the backend on the early-stage set the CSR list shows", () => {
    // The client-requests list page shows the pre-TE stages plus the rework
    // stage. This is a frontend concern, but it must not include the stages
    // owned by technical evaluation's own list.
    expect([...EARLY_WORK_ORDER_STAGES].sort()).toEqual([
      "client_requested",
      "csr_drafting",
      "te_pending",
      "te_rejected",
    ]);
    expect(EARLY_WORK_ORDER_STAGES).not.toContain("te_approved");
    expect(EARLY_WORK_ORDER_STAGES).not.toContain("quotation_drafting");
  });

  it("keeps te_approved visible on the CSR list", () => {
    // A request must NOT vanish from the CSR's list the moment technical
    // evaluation approves it — the CSR still owns it until it moves on to
    // the quotation flow. A row that silently disappears reads as lost work.
    expect(CSR_VISIBLE_WORK_ORDER_STAGES).toContain("te_approved");
    // It is the early set plus exactly one stage.
    expect([...CSR_VISIBLE_WORK_ORDER_STAGES].sort()).toEqual([
      "client_requested",
      "csr_drafting",
      "te_approved",
      "te_pending",
      "te_rejected",
    ]);
    // Past `te_approved` the quotation/sales flow owns the request, so those
    // stages stay off the CSR list.
    expect(CSR_VISIBLE_WORK_ORDER_STAGES).not.toContain("quotation_drafting");
    expect(CSR_VISIBLE_WORK_ORDER_STAGES).not.toContain("sales_order_pending");
    expect(CSR_VISIBLE_WORK_ORDER_STAGES).not.toContain("ready_for_receiving");
    // Every visible stage is a real stage.
    for (const s of CSR_VISIBLE_WORK_ORDER_STAGES) {
      expect(WORK_ORDER_STAGES).toContain(s);
    }
  });

  it("never allows a stage to transition to itself", () => {
    // Backend rule 1: no self-transition.
    for (const stage of WORK_ORDER_STAGES) {
      expect(WORK_ORDER_TRANSITIONS[stage]).not.toContain(stage);
    }
  });

  it("has exactly one backward edge, and it is the documented rework path", () => {
    // Backend rule: `te_rejected → csr_drafting` is the only rework edge.
    const order = new Map<string, number>(
      WORK_ORDER_STAGES.map((s, i) => [s as string, i]),
    );
    const backwards: string[] = [];
    for (const [from, targets] of Object.entries(WORK_ORDER_TRANSITIONS)) {
      for (const to of targets) {
        if ((order.get(to) ?? 0) < (order.get(from) ?? 0)) {
          backwards.push(`${from}->${to}`);
        }
      }
    }
    // `te_rejected` sorts AFTER `te_approved` in the canonical order, so the
    // rework edge is the only one that reads as backwards.
    expect(backwards).toEqual(["te_rejected->csr_drafting"]);
  });
});

describe("client-request enumerations", () => {
  it("has the backend's four request channels", () => {
    // `WorkOrderReceivedVia` in backend/app/domains/shared/enums.py.
    expect([...WORK_ORDER_RECEIVED_VIA].sort()).toEqual([
      "email",
      "in_person",
      "phone",
      "portal",
    ]);
  });

  it("has the backend's six test-row statuses", () => {
    // `WorkOrderTestStatus` in backend/app/domains/shared/enums.py.
    expect([...WORK_ORDER_TEST_STATUSES].sort()).toEqual([
      "applicable",
      "applicable_need_requirements",
      "applicable_need_samples",
      "applicable_two_samples_per_day",
      "not_applicable",
      "outsource",
    ]);
  });
});
