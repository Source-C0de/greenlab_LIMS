/**
 * Composition root — the ONE place adapters are selected.
 *
 * This file is the payoff of the ports-and-adapters work. Every other module
 * depends on a port declared in `domain/<entity>/ports.ts`; only this file
 * knows that `samples` is currently served by an in-memory mock
 * implementation. When the HTTP adapters land, this file gains a conditional
 * and nothing else in the codebase changes.
 *
 * WHY IT LIVES UNDER `infrastructure/` AND NOT `application/di/`: the plan
 * originally specified `application/di/container.ts`, but the layering guard
 * (`npm run lint:layers`) rejected that immediately —
 *
 *     ✖ src/application/di/container.ts: application/ must not depend on
 *       infrastructure/ (@/infrastructure/mock/repositories/…)
 *
 * and the guard is correct. A composition root's entire job is to import
 * concrete adapters and hand back interfaces, so by definition it sits
 * OUTSIDE both layers it joins: `application/` may only depend on
 * `shared/` + `domain/`, and `infrastructure/` may only depend on the same.
 * Putting the container inside either would make that layer depend on the
 * other, which is precisely the cycle the port indirection exists to break.
 * `infrastructure/di/` is the outermost placement that keeps the one-way rule
 * intact; presentation may import both layers and resolves adapters from here.
 *
 * WHY NOT SWAP ON `isApiEnabled()` HERE YET: today `isApiEnabled()` is read in
 * 20+ places with two incompatible patterns — an `enabled:` flag on TanStack
 * Query hooks, and an `if (apiOn)` branch inside `AuthContext`. Both are
 * deleted in Phases 4–5 once the auth and test-parameter ports exist. Wiring a
 * branch here for the two mock-only repositories today would create a third
 * pattern for no gain, because there is no HTTP alternative to select yet.
 *
 * The `Container` interface is load-bearing: it makes the container fail at
 * compile time if an adapter stops satisfying its port, rather than at some
 * call site far away.
 */

import type {
  SampleReceivingRepository,
  SampleRepository,
  SampleTestRepository,
} from "@/domain/sample/ports";
import type { ClientRepository } from "@/domain/client/ports";
import type { AuthSession } from "@/domain/identity/ports";
import type { WorkOrderRepository } from "@/domain/workOrder/ports";
import type { SpecificationRepository } from "@/domain/specification/ports";
import type { QuotationRepository } from "@/domain/quotation/ports";

import { isApiEnabled } from "@/infrastructure/api/api";
import { mockSampleRepository } from "@/infrastructure/mock/repositories/sampleRepository";
import { mockSampleReceivingRepository } from "@/infrastructure/mock/repositories/sampleReceivingRepository";
import { mockClientRepository } from "@/infrastructure/mock/repositories/clientRepository";
import { mockWorkOrderRepository } from "@/infrastructure/mock/repositories/workOrderRepository";
import { mockAuthSession, mockSuperadminSession } from "@/infrastructure/mock/repositories/authSession";
import { mockSpecificationRepository } from "@/infrastructure/mock/repositories/specificationRepository";
import { mockQuotationRepository } from "@/infrastructure/mock/repositories/quotationRepository";
import {
  httpAuthSession,
  httpSuperadminSession,
} from "@/infrastructure/api/repositories/authSession";
import { httpWorkOrderRepository } from "@/infrastructure/api/repositories/workOrderRepository";
import { httpSpecificationRepository } from "@/infrastructure/api/repositories/specificationRepository";
import { httpQuotationRepository } from "@/infrastructure/api/repositories/quotationRepository";
import { httpClientRepository } from "@/infrastructure/api/repositories/clientRepository";
import { httpSampleReceivingRepository } from "@/infrastructure/api/repositories/sampleReceivingRepository";
import {
  httpSampleTestRepository,
  mockSampleTestRepository,
} from "@/infrastructure/api/repositories/sampleTestRepository";

interface Container {
  readonly samples: SampleRepository;
  /**
   * The reception desk — a NARROWER port than `samples`.
   *
   * WHY A SEPARATE PORT: `samples` serves the lab workflow, whose `Sample`
   * carries `tests[]`, `assignedAnalyst` and a `description`, and whose
   * `update()` writes the test list back. The backend's `samples` table
   * carries none of those, and `PATCH /samples/{id}` accepts only
   * `sample_type_id`. The receiving desk needs the reception fields and
   * nothing else, so it gets its own port — and its own HTTP adapter —
   * over the same table. `samples` stays on the mock until the lab
   * approval workflow is ported.
   */
  readonly sampleReceiving: SampleReceivingRepository;
  /**
   * The sample's TEST LIST — read and written on its own.
   *
   * WHY A SEPARATE PORT: the test list has its own endpoints
   * (`/samples/{id}/tests`), its own permission (`tests.read` /
   * `tests.write`) and its own lifecycle. The lab workflow's `samples`
   * port is MOCK-ONLY — the backend's `samples` table carries no test
   * list — so a REAL sample has no `Sample` row and therefore no
   * `tests[]`. Modelling the list as a field of `Sample` made "add a
   * test to a real sample" silently impossible: there was nothing to
   * write to.
   */
  readonly sampleTests: SampleTestRepository;
  readonly clients: ClientRepository;
  readonly auth: AuthSession;
  /**
   * The **superadmin** session — a separate identity from the tenant one.
   *
   * The backend mounts two sibling surfaces with separate token families and
   * separate identity tables (`app/core/deps.py:49-83,109-183`), so a
   * superadmin session cannot be represented by the tenant `auth` port. It
   * gets its own port here for the same reason the HTTP layer has two
   * adapters.
   */
  readonly superadminAuth: AuthSession;
  /**
   * Client requests (work orders) — the pre-sample pipeline.
   *
   * The one domain that has BOTH adapters: the mock store has served the
   * client-request pages since before the ports existed, and the backend
   * gained a real `/api/v1/client-requests` surface. This is the seam the
   * ports-and-adapters pattern exists for — the pages do not change when the
   * source does.
   */
  readonly workOrders: WorkOrderRepository;
  /**
   * Specifications — the laboratory quality standards.
   *
   * The second domain to have BOTH adapters. The mock store served the
   * specification pages since before the ports existed; the backend gained a
   * real `/api/v1/specifications` surface with a `specification_parameter`
   * child table.
   */
  readonly specifications: SpecificationRepository;
  /**
   * Quotations — the pre-sale price quotes.
   *
   * The third domain to have BOTH adapters. The mock store served the
   * quotation pages since before the ports existed; the backend gained a
   * real `/api/v1/quotations` surface with a `quotation_line_items` child
   * table and a frozen client snapshot.
   *
   * DRAFTS ARE SERVER RECORDS HERE TOO: a draft is a row with
   * `status === "draft"`, addressed by its `QUO-YYYY-DNNNN` number, not a
   * localStorage entry. The localStorage draft store was retired when the
   * port was ported to the backend.
   */
  readonly quotations: QuotationRepository;
}

/**
 * Adapter selection happens HERE and nowhere else.
 *
 * `isApiEnabled()` is evaluated exactly once, at module load, and its result
 * chooses the auth adapter. That is the whole point of Phase 4: before this,
 * the flag was consulted in 20+ places using two incompatible idioms — an
 * `enabled:` property on TanStack Query hooks, and an `if (apiOn)` branch
 * inside `AuthContext`. Both are gone.
 *
 * `samples` has no HTTP alternative yet, so it stays mock-only
 * unconditionally. The receiving desk (`sampleReceiving`) DOES have one, so
 * it joins `auth` in the conditional below rather than growing its own
 * scattered checks. When the lab-workflow sample adapter lands (and when the
 * test-parameter repository is ported in Phase 5), `samples` joins them too.
 *
 * THE SAMPLES LIST READS `sampleReceiving`, NOT `samples`. The list renders
 * reception fields — code, client, type, product, batch, status, priority —
 * and the backend's `samples` table carries all of them but none of the
 * lab-workflow extras (`tests[]`, `assignedAnalyst`) that the wide port
 * demands. So the list uses the port the backend actually serves, and `samples`
 * stays mock-only for the surfaces that genuinely need the approval chain:
 * the sample detail page, the COA report, and the test-approval hooks.
 *
 * THE SAMPLE DETAIL PAGE READS BOTH. `/samples/{id}` loads the real reception
 * fields from `sampleReceiving` and the mock-only test list from `samples`,
 * then merges them — the reception fields win, the mock port contributes only
 * `tests[]` and the assigned analyst. Neither port alone renders the page: the
 * wide port has no row for a real sample number, and the narrow port has no
 * test surface (the backend's `samples` table carries none).
 *
 * Reading the flag at module scope is deliberate: a Vite dev-server reload of
 * `.env.local` should be a full page reload, not a mid-session adapter swap
 * that would strand the user in a half-HTTP session.
 */
const API_ENABLED = isApiEnabled();

export const container: Container = {
  samples: mockSampleRepository,
  sampleReceiving: API_ENABLED
    ? httpSampleReceivingRepository
    : mockSampleReceivingRepository,
  sampleTests: API_ENABLED ? httpSampleTestRepository : mockSampleTestRepository,
  clients: API_ENABLED ? httpClientRepository : mockClientRepository,
  auth: API_ENABLED ? httpAuthSession : mockAuthSession,
  superadminAuth: API_ENABLED ? httpSuperadminSession : mockSuperadminSession,
  workOrders: API_ENABLED ? httpWorkOrderRepository : mockWorkOrderRepository,
  specifications: API_ENABLED
    ? httpSpecificationRepository
    : mockSpecificationRepository,
  quotations: API_ENABLED ? httpQuotationRepository : mockQuotationRepository,
};
