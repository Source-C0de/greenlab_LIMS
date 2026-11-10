/**
 * LIVE integration test — the real `httpWorkOrderRepository` against a real
 * running backend.
 *
 * This is NOT a unit test. The unit tests (`workOrderRepository.test.ts`)
 * stub `fetch` and therefore prove the mapping against a *transcribed* wire
 * shape. This file proves the mapping against the **actual** bytes the
 * backend emits — which is the only way to catch a transcription error that
 * is symmetric (both the transcription and the assertion are wrong in the
 * same way).
 *
 * SKIPPED unless `E2E_API_BASE_URL` is set, so `npm test` stays hermetic:
 *
 *   # terminal 1 — backend on an isolated SQLite database
 *   cd backend
 *   DATABASE_URL="sqlite+aiosqlite:///_e2e_cr.db" \
 *   ALEMBIC_DATABASE_URL="sqlite+aiosqlite:///_e2e_cr.db" \
 *   APP_ENV=development python -m uvicorn app.main:app --port 8099
 *
 *   # terminal 2 — this test
 *   cd frontend
 *   E2E_API_BASE_URL=http://127.0.0.1:8099 \
 *   VITE_API_BASE_URL=http://127.0.0.1:8099 \
 *   E2E_API_EMAIL=admin@example.com E2E_API_PASSWORD=ChangeMe!123 \
 *   npx vitest run src/infrastructure/api/repositories/__tests__/workOrderRepository.live.test.ts
 *
 * `VITE_API_BASE_URL` must be set as well: `import.meta.env` is statically
 * replaced at transform time, so `apiFetch` cannot read it at runtime.
 *
 * WHY THE TOKEN GOES THROUGH `VITE_API_TOKEN` AND NOT `setToken`:
 * `apiFetch` reads the Bearer token from `getToken()`, which reads
 * `window.localStorage`. This repo's Vitest jsdom environment has **no
 * origin configured**, so `window.localStorage` is `undefined` and the
 * `setToken` write silently no-ops — the same jsdom quirk that makes the
 * 51 pre-existing admin/sidebar test failures. `apiFetch` also accepts
 * `VITE_API_TOKEN` as a fallback (a documented dev convenience), and that
 * path needs no DOM at all. The live test therefore runs in the default
 * `node` environment and passes the token by env var.
 *
 * The test creates its own client request and drives it through the legal
 * stage chain, so it does not depend on pre-existing data.
 */

import { describe, expect, it, beforeAll } from "vitest";
import { httpWorkOrderRepository } from "@/infrastructure/api/repositories/workOrderRepository";
import { setToken } from "@/infrastructure/api/auth";

const BASE_URL = process.env.E2E_API_BASE_URL;
const EMAIL = process.env.E2E_API_EMAIL ?? "admin@example.com";
const PASSWORD = process.env.E2E_API_PASSWORD ?? "ChangeMe!123";

const live = BASE_URL ? describe : describe.skip;

live("httpWorkOrderRepository against a live backend", () => {
  let workOrderId = "";

  beforeAll(async () => {
    if (!BASE_URL) return;

    // This repo's Vitest `node` environment has no `window`, so
    // `auth.ts`'s `readKey`/`writeKey` — which both bail out when
    // `window` is undefined — can never persist the token, and
    // `apiFetch` then sends no `Authorization` header at all.
    //
    // The same jsdom/localStorage quirk makes the 51 pre-existing
    // admin/sidebar test failures. Rather than change shared config for
    // one live test, this file installs the minimum DOM surface
    // `auth.ts` needs: a `window` with a working `localStorage`.
    const store = new Map<string, string>();
    const localStorageStub = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    };
    (globalThis as { window?: unknown }).window = {
      localStorage: localStorageStub,
    };

    const res = await fetch(`${BASE_URL}/api/v1/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-LIMS-API-Version": "enveloped",
      },
      body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
    });
    if (!res.ok) {
      throw new Error(`login failed: HTTP ${res.status}`);
    }
    const body = (await res.json()) as {
      data: { access_token: string };
    };
    setToken(body.data.access_token);
  });

  it("lists the stage catalogue with the nine canonical stages", async () => {
    const result = await httpWorkOrderRepository.listStages();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.map((s) => s.value)).toEqual([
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
    const tePending = result.value.find((s) => s.value === "te_pending");
    expect(tePending?.nextStages).toEqual(["te_approved", "te_rejected"]);
    expect(tePending?.isTeDecision).toBe(false);
  });

  it("creates a client request with children and reads it back", async () => {
    const created = await httpWorkOrderRepository.create({
      clientName: "Acme Industries",
      sampleType: "Water",
      sampleName: "Borehole A",
      description: "live integration test",
      requestedBy: "N. Al-Harbi",
      aofNumber: "AOF-LIVE-001",
      receivedVia: "email",
      testRows: [
        {
          testRequired: "pH @ 25C",
          techniqueInstrument: "pH meter",
          status: "applicable",
          reference: "SM-001",
          numberOfSamples: "2",
          columnName: "C-1",
          std: "4.5-5.5",
          chemicalReagent: "Buffer 7",
          timeFrame: "24h",
        },
      ],
      attachments: [
        {
          name: "request-form.pdf",
          size: 2048,
          contentType: "application/pdf",
          file: new File(["request-form"], "request-form.pdf", {
            type: "application/pdf",
          }),
        },
      ],
    });

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    // The domain's `id` is the human code, not the UUID.
    workOrderId = created.value.id;
    expect(workOrderId).toMatch(/^WO-\d{4}-\d{4}$/);

    const detail = await httpWorkOrderRepository.get(workOrderId);
    expect(detail.ok).toBe(true);
    if (!detail.ok) return;

    expect(detail.value.id).toBe(workOrderId);
    expect(detail.value.clientName).toBe("Acme Industries");
    expect(detail.value.aofNumber).toBe("AOF-LIVE-001");
    expect(detail.value.receivedVia).toBe("email");
    expect(detail.value.stage).toBe("client_requested");

    // The reserved-word column round-trips.
    expect(detail.value.testRows).toHaveLength(1);
    expect(detail.value.testRows[0].columnName).toBe("C-1");
    expect(detail.value.testRows[0].techniqueInstrument).toBe("pH meter");
    expect(detail.value.testRows[0].numberOfSamples).toBe("2");

    expect(detail.value.attachments).toHaveLength(1);
    expect(detail.value.attachments[0].name).toBe("request-form.pdf");
    expect(detail.value.attachments[0].size).toBe(2048);
    expect(detail.value.attachments[0].contentType).toBe("application/pdf");
  });

  it("lists the created request with a pagination envelope", async () => {
    const page = await httpWorkOrderRepository.list({
      search: "Acme",
      limit: 50,
      offset: 0,
    });
    expect(page.ok).toBe(true);
    if (!page.ok) return;
    expect(page.value.total).toBeGreaterThanOrEqual(1);
    expect(page.value.limit).toBe(50);
    expect(page.value.offset).toBe(0);
    const found = page.value.items.find((w) => w.id === workOrderId);
    expect(found).toBeDefined();
    // A list row carries no children.
    expect(found?.testRows).toEqual([]);
    expect(found?.stageHistory).toEqual([]);
    expect(found?.attachments).toEqual([]);
  });

  it("walks a legal transition and records the history", async () => {
    const moved = await httpWorkOrderRepository.transition(workOrderId, {
      toStage: "csr_drafting",
      note: "Drafting started",
    });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.value.stage).toBe("csr_drafting");
    expect(moved.value.fromStage).toBe("client_requested");
    expect(moved.value.byUserName).toBeTruthy();

    const history = await httpWorkOrderRepository.listStageHistory(workOrderId);
    expect(history.ok).toBe(true);
    if (!history.ok) return;
    // The creation entry plus the transition.
    expect(history.value.length).toBeGreaterThanOrEqual(2);
    expect(history.value[0].fromStage).toBeNull();
    expect(history.value[0].stage).toBe("client_requested");
  });

  it("rejects an illegal transition as validation_failed, not a crash", async () => {
    const bad = await httpWorkOrderRepository.transition(workOrderId, {
      toStage: "te_approved",
      note: "skipping stages",
    });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.error.code).toBe("validation_failed");
  });

  it("maps an unknown id to not_found", async () => {
    const missing = await httpWorkOrderRepository.get(
      "00000000-0000-4000-8000-000000000000",
    );
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(missing.error.code).toBe("not_found");
  });

  it("adds and removes a test row", async () => {
    const added = await httpWorkOrderRepository.addTestRow(workOrderId, {
      testRequired: "Conductivity",
      techniqueInstrument: "EC meter",
      status: "applicable",
      reference: "SM-002",
      numberOfSamples: "1",
      columnName: "C-2",
      std: "",
      chemicalReagent: "",
      timeFrame: "",
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    const rows = await httpWorkOrderRepository.listTestRows(workOrderId);
    expect(rows.ok).toBe(true);
    if (!rows.ok) return;
    expect(rows.value).toHaveLength(2);

    const removed = await httpWorkOrderRepository.removeTestRow(
      workOrderId,
      added.value.id,
    );
    expect(removed.ok).toBe(true);

    const after = await httpWorkOrderRepository.listTestRows(workOrderId);
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect(after.value).toHaveLength(1);
  });
});
