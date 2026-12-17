import { describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import {
  login,
  superadminLogin,
  forgotPassword,
  verifyOtp,
  requestRegister,
  resendOtp,
} from "@/infrastructure/api/auth";
import { listUsers, listLabStaff } from "@/infrastructure/api/clients/usersApi";
import { listRoles } from "@/infrastructure/api/clients/rolesApi";
import {
  listTestParameters,
  getTestParameter,
  createTestParameter,
  updateTestParameter,
  deleteTestParameter,
} from "@/infrastructure/api/clients/testParametersApi";
import {
  listTestList,
  getTestListItem,
  createTestListItem,
  updateTestListItem,
  deleteTestListItem,
} from "@/infrastructure/api/clients/testListApi";
import { getMyMenus } from "@/infrastructure/api/clients/myMenusApi";
import {
  listClientRequests,
  getClientRequest,
  createClientRequest,
  updateClientRequest,
  transitionClientRequest,
  listClientRequestHistory,
  listClientRequestTestRows,
  createClientRequestTestRow,
  updateClientRequestTestRow,
  deleteClientRequestTestRow,
  listClientRequestAttachments,
  downloadClientRequestAttachment,
  uploadClientRequestAttachments,
  deleteClientRequestAttachment,
  listClientRequestStages,
} from "@/infrastructure/api/clients/clientRequestsApi";
import {
  listClients,
  getClient,
  createClient,
  updateClient,
  deleteClient,
} from "@/infrastructure/api/clients/clientsApi";
import {
  listQuotations,
  getQuotation,
  createQuotationDraft,
  updateQuotation,
  issueQuotation,
  deleteQuotation,
  approveQuotation,
  rejectQuotation,
  reissueQuotation,
} from "@/infrastructure/api/clients/quotationsApi";
import {
  listSamples,
  getSample,
  createSample,
  updateSample,
  listSampleTypes,
} from "@/infrastructure/api/clients/samplesApi";
import { patchTestParameter, deleteSampleTest } from "@/infrastructure/api/clients/testsApi";

/**
 * Contract test — asserts that **every endpoint path the frontend calls
 * actually exists on the backend**.
 *
 * This is the structural fix for the whole class of defect the Task 4 audit
 * found (F2–F7): the frontend had drifted from the backend's route table, and
 * every drift was a runtime 404/422 that no type-checker could catch.
 *
 * The expectations below are transcribed from the backend source, with the
 * citation in each comment. When the backend's routes change, this file must
 * change with them — that is the point.
 *
 * Run with: `npm test` (it is hermetic — it does not need a live backend).
 */

// ---------------------------------------------------------------------------
// The route table, transcribed from the backend.
// ---------------------------------------------------------------------------

/** `app/domains/auth/router.py` — the tenant auth router. */
const TENANT_AUTH_ROUTES = [
  "POST /api/v1/auth/login",
  "POST /api/v1/auth/refresh",
  "POST /api/v1/auth/logout",
  "POST /api/v1/auth/forgot-password",
  "POST /api/v1/auth/otp-verify",
  "GET /api/v1/auth/me",
  "PATCH /api/v1/auth/me",
  // The signed-in user's RESOLVED effective menu set. Guarded by
  // `get_current_user` (tenant `access` token only) — see
  // `backend/app/domains/auth/router.py`.
  "GET /api/v1/auth/me/menus",
] as const;

/** `app/domains/superadmin/router_auth.py` — mounted at `/api/superadmin`. */
const SUPERADMIN_AUTH_ROUTES = [
  "POST /api/superadmin/auth/login",
  "POST /api/superadmin/auth/refresh",
  "POST /api/superadmin/auth/logout",
  "GET /api/superadmin/auth/me",
  "PATCH /api/superadmin/auth/me/password",
  "POST /api/superadmin/auth/forgot-password",
  "POST /api/superadmin/auth/reset-password",
] as const;

/** `app/domains/users/router_admin.py` — prefix `/admin/users`. */
const ADMIN_USER_ROUTES = [
  "GET /api/v1/admin/users",
  "POST /api/v1/admin/users",
  "GET /api/v1/admin/users/{user_id}",
  "PATCH /api/v1/admin/users/{user_id}",
  "DELETE /api/v1/admin/users/{user_id}",
  "POST /api/v1/admin/users/{user_id}/reset-password",
  "POST /api/v1/admin/users/{user_id}/suspend",
  "POST /api/v1/admin/users/{user_id}/activate",
  "GET /api/v1/admin/users/{user_id}/menu-overrides",
  "PUT /api/v1/admin/users/{user_id}/menu-overrides",
  "DELETE /api/v1/admin/users/{user_id}/menu-overrides",
] as const;

/**
 * `app/domains/users/router_lab_staff.py` — prefix `/lab-staff`.
 *
 * The ASSIGNMENT picker's staff list. It is deliberately NOT under
 * `/admin/users`: that path is the admin-only DIRECTORY (it exposes
 * personal data), whereas this one is guarded by `tests.write` — "you may
 * list the people you may assign work to" — and carries a thin projection
 * with no email.
 */
const LAB_STAFF_ROUTES = [
  "GET /api/v1/lab-staff",
] as const;

/** `app/domains/roles/router.py` — prefix `/admin`. */
const ADMIN_ROLE_ROUTES = [
  "GET /api/v1/admin/menu-keys",
  "GET /api/v1/admin/roles",
  "GET /api/v1/admin/roles/{role}",
  "PATCH /api/v1/admin/roles/{role}",
  "PATCH /api/v1/admin/roles/{role}/status",
  "POST /api/v1/admin/roles",
  "DELETE /api/v1/admin/roles/{role}",
  "GET /api/v1/admin/roles/{role}/menu-permissions",
  "PUT /api/v1/admin/roles/{role}/menu-permissions",
] as const;

/** `app/domains/tests/router_parameter.py` and `router_list.py`. */
const TEST_CATALOGUE_ROUTES = [
  "GET /api/v1/test-parameters",
  "GET /api/v1/test-parameters/{tp_id}",
  "POST /api/v1/test-parameters",
  "PATCH /api/v1/test-parameters/{tp_id}",
  "DELETE /api/v1/test-parameters/{tp_id}",
  "GET /api/v1/test-list",
  "GET /api/v1/test-list/{tl_id}",
  "POST /api/v1/test-list",
  "PATCH /api/v1/test-list/{tl_id}",
  "DELETE /api/v1/test-list/{tl_id}",
] as const;

/**
 * `app/domains/client_requests/router.py` — the pre-sample pipeline.
 *
 * These fourteen routes were **absent** when the client-request feature was
 * built: the frontend shipped a complete, working UI backed entirely by mock
 * data, with no backend counterpart at all. The domain was built to close
 * that gap, and this table is the tripwire that would catch a future drift
 * in either direction.
 */
const CLIENT_REQUEST_ROUTES = [
  "GET /api/v1/client-request-stages",
  "GET /api/v1/client-requests",
  "POST /api/v1/client-requests",
  "GET /api/v1/client-requests/{work_order_id}",
  "PATCH /api/v1/client-requests/{work_order_id}",
  "POST /api/v1/client-requests/{work_order_id}/transitions",
  "GET /api/v1/client-requests/{work_order_id}/history",
  "GET /api/v1/client-requests/{work_order_id}/test-rows",
  "POST /api/v1/client-requests/{work_order_id}/test-rows",
  "PATCH /api/v1/client-requests/{work_order_id}/test-rows/{test_row_id}",
  "DELETE /api/v1/client-requests/{work_order_id}/test-rows/{test_row_id}",
  "GET /api/v1/client-requests/{work_order_id}/attachments",
  "POST /api/v1/client-requests/{work_order_id}/attachments",
  "GET /api/v1/client-requests/{work_order_id}/attachments/{attachment_id}/content",
  "DELETE /api/v1/client-requests/{work_order_id}/attachments/{attachment_id}",
] as const;

/**
 * The client directory — the customer master.
 *
 * `app/domains/clients/router.py` — the customer-company CRUD plus the
 * portal-user linking routes. These five routes back the customer pickers
 * on the client-request, quotation and samples pages, which read them
 * through `container.clients` rather than from a fixture.
 */
const CLIENT_ROUTES = [
  "GET /api/v1/clients",
  "POST /api/v1/clients",
  "GET /api/v1/clients/{client_id}",
  "PATCH /api/v1/clients/{client_id}",
  "DELETE /api/v1/clients/{client_id}",
] as const;

/**
 * `app/domains/quotations/router.py` — the pre-sale price quotes.
 *
 * Like the client requests, the quotation domain was **absent** from the
 * backend when the SPA's quotation module was built: the whole feature ran
 * on an in-memory array plus a localStorage draft store. The domain was
 * built to close that gap, and this table is the tripwire against that
 * drifting back.
 *
 * The `{quotation_id}` path parameter accepts EITHER the organised number
 * (`QUO-2026-0001` issued / `QUO-2026-D0001` draft) OR the row's UUID —
 * see `service.resolve_quotation`.
 */
const QUOTATION_ROUTES = [
  "GET /api/v1/quotations",
  "POST /api/v1/quotations",
  "GET /api/v1/quotations/{quotation_id}",
  "PATCH /api/v1/quotations/{quotation_id}",
  "POST /api/v1/quotations/{quotation_id}/issue",
  "DELETE /api/v1/quotations/{quotation_id}",
  // The lifecycle actions on an ISSUED quotation: a sign-off, a
  // rejection with a required reason, and a reissue that starts an
  // editable draft copy.
  "POST /api/v1/quotations/{quotation_id}/approve",
  "POST /api/v1/quotations/{quotation_id}/reject",
  "POST /api/v1/quotations/{quotation_id}/reissue",
] as const;

/**
 * The samples surface — the reception desk's routes.
 *
 * The sample is addressed by its ORGANISED NUMBER (`FD-2026-0001`), not by
 * a uuid: that is what the SPA displays, prints and puts in the URL.
 */
const SAMPLE_ROUTES = [
  "GET /api/v1/samples",
  "POST /api/v1/samples",
  "GET /api/v1/samples/{sample_id}",
  "PATCH /api/v1/samples/{sample_id}",
  "GET /api/v1/sample-types",
] as const;

/**
 * `app/domains/tests/router.py` — a sample's TEST LIST.
 *
 * `parameter_id` is a plain string, NOT a uuid: the stored parameter rows
 * carry the TEST LIST catalogue's own ids (`"P-1"`).
 *
 * Only the per-row route is listed. The list / create / whole-test patch
 * routes predate this table and are deliberately NOT back-filled — adding
 * them here would change what the bidirectional check covers, which is a
 * separate decision from adding the route the SPA now calls.
 */
const TEST_RESULT_ROUTES = [
  "PATCH /api/v1/tests/{test_id}/parameters/{parameter_id}",
  "DELETE /api/v1/tests/{test_id}",
] as const;

/**
 * Every route the backend actually exposes.
 *
 * The two API surfaces are **siblings**: the tenant API is mounted at
 * `/api/v1` (`app/api/v1/__init__.py:26`) and the superadmin API at
 * `/api/superadmin` (`app/api/v1/superadmin.py:17`).
 */
const BACKEND_ROUTES: readonly string[] = [
  ...TENANT_AUTH_ROUTES,
  ...SUPERADMIN_AUTH_ROUTES,
  ...ADMIN_USER_ROUTES,
  ...LAB_STAFF_ROUTES,
  ...ADMIN_ROLE_ROUTES,
  ...TEST_CATALOGUE_ROUTES,
  ...CLIENT_REQUEST_ROUTES,
  ...CLIENT_ROUTES,
  ...QUOTATION_ROUTES,
  ...SAMPLE_ROUTES,
  ...TEST_RESULT_ROUTES,
];

/**
 * Routes the frontend calls that have **no backend counterpart**.
 *
 * These are known dead ends awaiting a product decision (hide the UI vs. add
 * a backend route). They are listed explicitly so that adding a backend route
 * forces a deliberate edit here rather than a silent divergence.
 */
const FRONTEND_ROUTES_WITH_NO_BACKEND = [
  "POST /api/v1/auth/register",
  "POST /api/v1/auth/otp/resend",
] as const;

// ---------------------------------------------------------------------------
// The assertion.
// ---------------------------------------------------------------------------

describe("frontend ↔ backend route contract", () => {
  it("has a non-trivial backend route table to check against", () => {
    // A guard against the table silently emptying out, which would make every
    // other assertion vacuously true.
    expect(BACKEND_ROUTES.length).toBeGreaterThan(30);
  });

  it("records the two known frontend routes with no backend counterpart", () => {
    for (const route of FRONTEND_ROUTES_WITH_NO_BACKEND) {
      expect(BACKEND_ROUTES).not.toContain(route);
    }
  });

  it("does not mix the two prefixes", () => {
    // `/api/v1/auth/superadmin/...` was the bug (F2). Guard the shape.
    for (const route of BACKEND_ROUTES) {
      expect(route).not.toMatch(/^\/api\/v1\/auth\/superadmin/);
      expect(route).not.toMatch(/^\/api\/v1\/api\//);
    }
  });
});

/**
 * The LIVE backend route table, read from the backend repo's own baseline.
 *
 * The tables above are hard-coded in THIS file, so checking them against each
 * other can never detect that the backend lacks a route — both sides would
 * drift together and the test would keep passing. The backend repo pins its
 * real route table in `docs/openapi_baseline.json` (its own tripwire is
 * `scripts/check_routes.py`), so this reads THAT.
 *
 * The backend has no `quotations` domain and no `client-requests` domain
 * yet, so every call to those endpoints 404s. Asserting that would make the
 * frontend suite permanently red for a reason the FRONTEND cannot fix, so
 * the routes the backend still lacks are RECORDED here instead of asserted.
 *
 * That list is now EMPTY — the backend ships both domains. The check stays
 * because the two sides must keep agreeing in BOTH directions: a route that
 * disappears from the backend has to be recorded here, or the frontend
 * would call a 404 it never planned for.
 *
 * If the backend repo is not on this machine the check SKIPS — the frontend
 * suite must stay runnable on its own.
 */
describe("the backend's real route table", () => {
  /**
   * The backend working copies this machine may have.
   *
   * The same GitHub project has been checked out at more than one path over
   * time, and the copies are at different commits — so reading a STALE copy
   * reports routes the backend actually dropped, and reports as MISSING
   * routes the backend has had for months. The first copy whose baseline
   * exists wins, and the list is ordered newest-first.
   */
  const BACKEND_REPOS = [
    "F:/Project/Lims Project/backend",
    "F:/Project/lims_backend",
  ];
  const BASELINE =
    BACKEND_REPOS.map((repo) => `${repo}/docs/openapi_baseline.json`).find(
      (path) => existsSync(path),
    ) ?? `${BACKEND_REPOS[0]}/docs/openapi_baseline.json`;

  /**
   * Routes the frontend calls that the backend does not expose yet.
   *
   * EMPTY: the backend now ships the quotations and client-requests domains
   * and the `/auth/me/menus` endpoint, so every route the frontend calls
   * resolves. The list stays — a route that disappears from the backend
   * must be recorded here, so the two sides agree in BOTH directions.
   */
  const EXPECTED_MISSING_BACKEND_ROUTES: readonly string[] = [];

  /** The paths the backend actually exposes, or `null` if it is unavailable. */
  function backendPaths(): string[] | null {
    if (!existsSync(BASELINE)) return null;
    const parsed = JSON.parse(readFileSync(BASELINE, "utf8")) as {
      paths?: string[] | Record<string, unknown>;
    };
    const raw = parsed.paths;
    if (Array.isArray(raw)) return raw;
    return raw ? Object.keys(raw) : [];
  }

  it("lists exactly the routes the backend is still missing", () => {
    const paths = backendPaths();
    if (!paths) return; // Backend repo not present — skip, do not fail.

    // Every route the frontend calls, checked against the backend's real
    // table. A route that appears in the backend must be dropped from
    // EXPECTED_MISSING_BACKEND_ROUTES, and a route that is still absent must
    // be recorded there — the list and the reality agree in BOTH directions.
    const noBackend = new Set<string>(FRONTEND_ROUTES_WITH_NO_BACKEND);
    const missing = BACKEND_ROUTES.map((route) => route.split(" ")[1]!)
      .filter((path) => !paths.includes(path))
      .filter((path) => !noBackend.has(path));

    expect([...new Set(missing)].sort()).toEqual(
      [
        ...new Set(
          EXPECTED_MISSING_BACKEND_ROUTES.map((r) => r.split(" ")[1]!),
        ),
      ].sort(),
    );
  });

  it("exposes every route the frontend already depends on", () => {
    const paths = backendPaths();
    if (!paths) return; // Backend repo not present — skip, do not fail.

    // The routes that are NOT in the expected-missing list must exist in the
    // backend's real table — otherwise the frontend calls a 404 it never
    // planned for.
    const missing = new Set(
      EXPECTED_MISSING_BACKEND_ROUTES.map((r) => r.split(" ")[1]!),
    );
    const expectedPresent = BACKEND_ROUTES.map((route) => route.split(" ")[1]!)
      .filter((path) => !missing.has(path));

    expect(expectedPresent.filter((path) => !paths.includes(path))).toEqual(
      [],
    );
  });
});

describe("the auth client targets real backend routes", () => {
  /**
   * A live check: stub the network, invoke each client, and assert the URL it
   * actually requested is in the backend route table.
   */
  async function requestedUrl(fn: () => Promise<unknown>): Promise<string> {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(String(url));
        return {
          ok: true,
          status: 200,
          headers: { get: () => "application/json" },
          json: async () => ({ data: [], meta: { pagination: { limit: 50, offset: 0, total: 0 } } }),
          text: async () => "",
        } as unknown as Response;
      }),
    );
    try {
      await fn().catch(() => undefined);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(calls.length).toBeGreaterThan(0);
    return calls[0];
  }

  it("login hits POST /api/v1/auth/login", async () => {
    const url = await requestedUrl(() => login({ email: "a@b.com", password: "pw" }));
    expect(url).toBe("/api/v1/auth/login");
  });

  it("superadminLogin hits POST /api/superadmin/auth/login", async () => {
    const url = await requestedUrl(() =>
      superadminLogin({ email: "a@b.com", password: "pw" }),
    );
    expect(url).toBe("/api/superadmin/auth/login");
  });

  it("forgotPassword hits POST /api/v1/auth/forgot-password", async () => {
    const url = await requestedUrl(() => forgotPassword("a@b.com"));
    expect(url).toBe("/api/v1/auth/forgot-password");
  });

  it("verifyOtp hits POST /api/v1/auth/otp-verify", async () => {
    const url = await requestedUrl(() => verifyOtp({ email: "a@b.com", code: "123456" }));
    expect(url).toBe("/api/v1/auth/otp-verify");
  });

  it("listUsers hits GET /api/v1/admin/users", async () => {
    const url = await requestedUrl(() => listUsers());
    expect(url.split("?")[0]).toBe("/api/v1/admin/users");
  });

  it("listLabStaff hits GET /api/v1/lab-staff", async () => {
    // The assignment picker's read path. It must NOT go through
    // `/admin/users`: that directory is admin-only, and reading it is what
    // left the "Assign technician" list empty for a `lab_manager`.
    const url = await requestedUrl(() => listLabStaff());
    expect(url.split("?")[0]).toBe("/api/v1/lab-staff");
    expect(BACKEND_ROUTES).toContain("GET /api/v1/lab-staff");
  });

  it("listRoles hits GET /api/v1/admin/roles", async () => {
    const url = await requestedUrl(() => listRoles());
    expect(url.split("?")[0]).toBe("/api/v1/admin/roles");
  });

  it("listTestParameters hits GET /api/v1/test-parameters", async () => {
    const url = await requestedUrl(() => listTestParameters());
    expect(url.split("?")[0]).toBe("/api/v1/test-parameters");
  });

  it("listTestList hits GET /api/v1/test-list", async () => {
    const url = await requestedUrl(() => listTestList());
    expect(url.split("?")[0]).toBe("/api/v1/test-list");
  });

  it("getTestParameter hits GET /api/v1/test-parameters/{id}", async () => {
    const url = await requestedUrl(() => getTestParameter("tp-1"));
    expect(url.split("?")[0]).toBe("/api/v1/test-parameters/tp-1");
    expect(BACKEND_ROUTES).toContain("GET /api/v1/test-parameters/{tp_id}");
  });

  it("createTestParameter hits POST /api/v1/test-parameters", async () => {
    const url = await requestedUrl(() =>
      createTestParameter({ code: "TP-1", parameter: "pH" }),
    );
    expect(url.split("?")[0]).toBe("/api/v1/test-parameters");
    expect(BACKEND_ROUTES).toContain(`POST ${url.split("?")[0]}`);
  });

  it("updateTestParameter hits PATCH /api/v1/test-parameters/{id}", async () => {
    const url = await requestedUrl(() =>
      updateTestParameter("tp-1", { parameter: "pH" }),
    );
    expect(url.split("?")[0]).toBe("/api/v1/test-parameters/tp-1");
    expect(BACKEND_ROUTES).toContain("PATCH /api/v1/test-parameters/{tp_id}");
  });

  it("deleteTestParameter hits DELETE /api/v1/test-parameters/{id}", async () => {
    const url = await requestedUrl(() => deleteTestParameter("tp-1"));
    expect(url.split("?")[0]).toBe("/api/v1/test-parameters/tp-1");
    expect(BACKEND_ROUTES).toContain("DELETE /api/v1/test-parameters/{tp_id}");
  });

  it("getTestListItem hits GET /api/v1/test-list/{id}", async () => {
    const url = await requestedUrl(() => getTestListItem("tl-1"));
    expect(url.split("?")[0]).toBe("/api/v1/test-list/tl-1");
    expect(BACKEND_ROUTES).toContain("GET /api/v1/test-list/{tl_id}");
  });

  it("createTestListItem hits POST /api/v1/test-list", async () => {
    const url = await requestedUrl(() =>
      createTestListItem({ code: "GL-TL-001", parameter: "pH" }),
    );
    expect(url.split("?")[0]).toBe("/api/v1/test-list");
    expect(BACKEND_ROUTES).toContain(`POST ${url.split("?")[0]}`);
  });

  it("updateTestListItem hits PATCH /api/v1/test-list/{id}", async () => {
    const url = await requestedUrl(() =>
      updateTestListItem("tl-1", { parameter: "pH" }),
    );
    expect(url.split("?")[0]).toBe("/api/v1/test-list/tl-1");
    expect(BACKEND_ROUTES).toContain("PATCH /api/v1/test-list/{tl_id}");
  });

  it("deleteTestListItem hits DELETE /api/v1/test-list/{id}", async () => {
    const url = await requestedUrl(() => deleteTestListItem("tl-1"));
    expect(url.split("?")[0]).toBe("/api/v1/test-list/tl-1");
    expect(BACKEND_ROUTES).toContain("DELETE /api/v1/test-list/{tl_id}");
  });

  it("getMyMenus hits GET /api/v1/auth/me/menus", async () => {
    // The sidebar's server read path. Before this route existed the
    // sidebar used `GET /admin/roles/:role/menu-permissions`, which is
    // superadmin-only — so a tenant user's call 401'd and the sidebar fell
    // back to its local seed.
    const url = await requestedUrl(() => getMyMenus());
    expect(url.split("?")[0]).toBe("/api/v1/auth/me/menus");
    expect(BACKEND_ROUTES).toContain(`GET ${url.split("?")[0]}`);
  });

  it("requestRegister hits a route the backend does not expose", async () => {
    const url = await requestedUrl(() =>
      requestRegister({ labName: "L", contactName: "A", contactEmail: "a@b.com" }),
    );
    expect(url).toBe("/api/v1/auth/register");
    expect(BACKEND_ROUTES).not.toContain(`POST ${url}`);
    expect(FRONTEND_ROUTES_WITH_NO_BACKEND).toContain(`POST ${url}`);
  });

  it("resendOtp hits a route the backend does not expose", async () => {
    const url = await requestedUrl(() => resendOtp("a@b.com"));
    expect(url).toBe("/api/v1/auth/otp/resend");
    expect(BACKEND_ROUTES).not.toContain(`POST ${url}`);
    expect(FRONTEND_ROUTES_WITH_NO_BACKEND).toContain(`POST ${url}`);
  });
});

describe("the client-requests client targets real backend routes", () => {
  /**
   * The client-request domain was built into the backend specifically so this
   * surface could exist. Before it did, the whole feature was mock-only and
   * every one of these calls would have 404'd. These assertions are the
   * tripwire against that drifting back.
   */
  async function requestedUrl(fn: () => Promise<unknown>): Promise<string> {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(String(url));
        return {
          ok: true,
          status: 200,
          headers: { get: () => "application/json" },
          json: async () => ({
            data: [],
            meta: { pagination: { limit: 50, offset: 0, total: 0 } },
          }),
          text: async () => "",
        } as unknown as Response;
      }),
    );
    try {
      await fn().catch(() => undefined);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(calls.length).toBeGreaterThan(0);
    return calls[0].split("?")[0];
  }

  it("listClientRequests hits GET /api/v1/client-requests", async () => {
    const url = await requestedUrl(() => listClientRequests());
    expect(url).toBe("/api/v1/client-requests");
    expect(BACKEND_ROUTES).toContain(`GET ${url}`);
  });

  it("getClientRequest hits GET /api/v1/client-requests/{id}", async () => {
    const url = await requestedUrl(() => getClientRequest("WO-2026-0001"));
    expect(url).toBe("/api/v1/client-requests/WO-2026-0001");
    expect(BACKEND_ROUTES).toContain(
      "GET /api/v1/client-requests/{work_order_id}",
    );
  });

  it("createClientRequest hits POST /api/v1/client-requests", async () => {
    const url = await requestedUrl(() =>
      createClientRequest({ client_name: "Acme" }),
    );
    expect(url).toBe("/api/v1/client-requests");
    expect(BACKEND_ROUTES).toContain(`POST ${url}`);
  });

  it("updateClientRequest hits PATCH /api/v1/client-requests/{id}", async () => {
    const url = await requestedUrl(() =>
      updateClientRequest("WO-2026-0001", { client_name: "Acme" }),
    );
    expect(url).toBe("/api/v1/client-requests/WO-2026-0001");
    expect(BACKEND_ROUTES).toContain(
      "PATCH /api/v1/client-requests/{work_order_id}",
    );
  });

  it("transitionClientRequest hits POST /api/v1/client-requests/{id}/transitions", async () => {
    const url = await requestedUrl(() =>
      transitionClientRequest("WO-2026-0001", { to_stage: "csr_drafting" }),
    );
    expect(url).toBe("/api/v1/client-requests/WO-2026-0001/transitions");
    expect(BACKEND_ROUTES).toContain(
      "POST /api/v1/client-requests/{work_order_id}/transitions",
    );
  });

  it("listClientRequestHistory hits GET /api/v1/client-requests/{id}/history", async () => {
    const url = await requestedUrl(() => listClientRequestHistory("WO-2026-0001"));
    expect(url).toBe("/api/v1/client-requests/WO-2026-0001/history");
    expect(BACKEND_ROUTES).toContain(
      "GET /api/v1/client-requests/{work_order_id}/history",
    );
  });

  it("listClientRequestTestRows hits GET /api/v1/client-requests/{id}/test-rows", async () => {
    const url = await requestedUrl(() => listClientRequestTestRows("WO-2026-0001"));
    expect(url).toBe("/api/v1/client-requests/WO-2026-0001/test-rows");
    expect(BACKEND_ROUTES).toContain(
      "GET /api/v1/client-requests/{work_order_id}/test-rows",
    );
  });

  it("createClientRequestTestRow hits POST /api/v1/client-requests/{id}/test-rows", async () => {
    const url = await requestedUrl(() =>
      createClientRequestTestRow("WO-2026-0001", { test_required: "pH" }),
    );
    expect(url).toBe("/api/v1/client-requests/WO-2026-0001/test-rows");
    expect(BACKEND_ROUTES).toContain(
      "POST /api/v1/client-requests/{work_order_id}/test-rows",
    );
  });

  it("updateClientRequestTestRow hits PATCH /api/v1/client-requests/{id}/test-rows/{row}", async () => {
    const url = await requestedUrl(() =>
      updateClientRequestTestRow("WO-2026-0001", "row-1", { test_required: "pH" }),
    );
    expect(url).toBe("/api/v1/client-requests/WO-2026-0001/test-rows/row-1");
    expect(BACKEND_ROUTES).toContain(
      "PATCH /api/v1/client-requests/{work_order_id}/test-rows/{test_row_id}",
    );
  });

  it("deleteClientRequestTestRow hits DELETE /api/v1/client-requests/{id}/test-rows/{row}", async () => {
    const url = await requestedUrl(() =>
      deleteClientRequestTestRow("WO-2026-0001", "row-1"),
    );
    expect(url).toBe("/api/v1/client-requests/WO-2026-0001/test-rows/row-1");
    expect(BACKEND_ROUTES).toContain(
      "DELETE /api/v1/client-requests/{work_order_id}/test-rows/{test_row_id}",
    );
  });

  it("listClientRequestAttachments hits GET /api/v1/client-requests/{id}/attachments", async () => {
    const url = await requestedUrl(() =>
      listClientRequestAttachments("WO-2026-0001"),
    );
    expect(url).toBe("/api/v1/client-requests/WO-2026-0001/attachments");
    expect(BACKEND_ROUTES).toContain(
      "GET /api/v1/client-requests/{work_order_id}/attachments",
    );
  });

  it("uploadClientRequestAttachments hits POST /api/v1/client-requests/{id}/attachments", async () => {
    const url = await requestedUrl(() =>
      uploadClientRequestAttachments("WO-2026-0001", [
        new File(["a"], "form.pdf", { type: "application/pdf" }),
      ]),
    );
    expect(url).toBe("/api/v1/client-requests/WO-2026-0001/attachments");
    expect(BACKEND_ROUTES).toContain(
      "POST /api/v1/client-requests/{work_order_id}/attachments",
    );
  });

  it("downloadClientRequestAttachment hits GET /api/v1/client-requests/{id}/attachments/{att}/content", async () => {
    const url = await requestedUrl(() =>
      downloadClientRequestAttachment("WO-2026-0001", "att-1"),
    );
    expect(url).toBe(
      "/api/v1/client-requests/WO-2026-0001/attachments/att-1/content",
    );
    expect(BACKEND_ROUTES).toContain(
      "GET /api/v1/client-requests/{work_order_id}/attachments/{attachment_id}/content",
    );
  });

  it("deleteClientRequestAttachment hits DELETE /api/v1/client-requests/{id}/attachments/{att}", async () => {
    const url = await requestedUrl(() =>
      deleteClientRequestAttachment("WO-2026-0001", "att-1"),
    );
    expect(url).toBe("/api/v1/client-requests/WO-2026-0001/attachments/att-1");
    expect(BACKEND_ROUTES).toContain(
      "DELETE /api/v1/client-requests/{work_order_id}/attachments/{attachment_id}",
    );
  });

  it("listClientRequestStages hits GET /api/v1/client-request-stages", async () => {
    const url = await requestedUrl(() => listClientRequestStages());
    expect(url).toBe("/api/v1/client-request-stages");
    expect(BACKEND_ROUTES).toContain(`GET ${url}`);
  });

  it("does not confuse client-request-stages with the samples workflow-stages route", async () => {
    // `/client-request-stages` (nine work-order stages) and
    // `/workflow-stages` (the samples domain) are different resources with a
    // confusingly similar shape. Mixing them up would render the wrong
    // pipeline.
    const url = await requestedUrl(() => listClientRequestStages());
    expect(url).not.toBe("/api/v1/workflow-stages");
    expect(BACKEND_ROUTES).toContain(`GET ${url}`);
  });
});

describe("the clients client targets real backend routes", () => {
  /**
   * The customer directory. The backend has exposed `/api/v1/clients` since
   * the client domain landed, but the frontend served the customer pickers
   * from an 8-row mock fixture — the real customer master was never read.
   * These assertions are the tripwire against that drifting back.
   */
  async function requestedUrl(fn: () => Promise<unknown>): Promise<string> {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(String(url));
        return {
          ok: true,
          status: 200,
          headers: { get: () => "application/json" },
          json: async () => ({
            data: [],
            meta: { pagination: { limit: 50, offset: 0, total: 0 } },
          }),
          text: async () => "",
        } as unknown as Response;
      }),
    );
    try {
      await fn().catch(() => undefined);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(calls.length).toBeGreaterThan(0);
    return calls[0].split("?")[0];
  }

  it("listClients hits GET /api/v1/clients", async () => {
    const url = await requestedUrl(() => listClients());
    expect(url).toBe("/api/v1/clients");
    expect(BACKEND_ROUTES).toContain(`GET ${url}`);
  });

  it("getClient hits GET /api/v1/clients/{id}", async () => {
    const url = await requestedUrl(() => getClient("c-1"));
    expect(url).toBe("/api/v1/clients/c-1");
    expect(BACKEND_ROUTES).toContain("GET /api/v1/clients/{client_id}");
  });

  it("createClient hits POST /api/v1/clients", async () => {
    const url = await requestedUrl(() => createClient({ name: "Acme" }));
    expect(url).toBe("/api/v1/clients");
    expect(BACKEND_ROUTES).toContain(`POST ${url}`);
  });

  it("updateClient hits PATCH /api/v1/clients/{id}", async () => {
    const url = await requestedUrl(() => updateClient("c-1", { name: "Acme" }));
    expect(url).toBe("/api/v1/clients/c-1");
    expect(BACKEND_ROUTES).toContain("PATCH /api/v1/clients/{client_id}");
  });

  it("deleteClient hits DELETE /api/v1/clients/{id}", async () => {
    const url = await requestedUrl(() => deleteClient("c-1"));
    expect(url).toBe("/api/v1/clients/c-1");
    expect(BACKEND_ROUTES).toContain("DELETE /api/v1/clients/{client_id}");
  });

  it("does not address the clients routes under /api/superadmin", async () => {
    // The two API surfaces are siblings, not nested. The clients routes are
    // tenant-scoped — a client company is not a superadmin resource.
    const url = await requestedUrl(() => listClients());
    expect(url).not.toContain("/api/superadmin");
  });
});

describe("the quotations client targets real backend routes", () => {
  /**
   * The quotation module ran entirely on mock data — an in-memory array plus
   * a localStorage draft store — until the backend domain was built. Every
   * one of these calls would have 404'd against the old backend. These
   * assertions are the tripwire against that drifting back.
   */
  async function requestedUrl(fn: () => Promise<unknown>): Promise<string> {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(String(url));
        return {
          ok: true,
          status: 200,
          headers: { get: () => "application/json" },
          json: async () => ({
            data: [],
            meta: { pagination: { limit: 50, offset: 0, total: 0 } },
          }),
          text: async () => "",
        } as unknown as Response;
      }),
    );
    try {
      await fn().catch(() => undefined);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(calls.length).toBeGreaterThan(0);
    return calls[0].split("?")[0];
  }

  it("listQuotations hits GET /api/v1/quotations", async () => {
    const url = await requestedUrl(() => listQuotations());
    expect(url).toBe("/api/v1/quotations");
    expect(BACKEND_ROUTES).toContain(`GET ${url}`);
  });

  it("getQuotation hits GET /api/v1/quotations/{id}", async () => {
    const url = await requestedUrl(() => getQuotation("QUO-2026-0001"));
    expect(url).toBe("/api/v1/quotations/QUO-2026-0001");
    expect(BACKEND_ROUTES).toContain("GET /api/v1/quotations/{quotation_id}");
  });

  it("createQuotationDraft hits POST /api/v1/quotations", async () => {
    const url = await requestedUrl(() =>
      createQuotationDraft({ client_id: "c-1", line_items: [] }),
    );
    expect(url).toBe("/api/v1/quotations");
    expect(BACKEND_ROUTES).toContain(`POST ${url}`);
  });

  it("updateQuotation hits PATCH /api/v1/quotations/{id}", async () => {
    const url = await requestedUrl(() =>
      updateQuotation("QUO-2026-D0001", { subject: "Water testing" }),
    );
    expect(url).toBe("/api/v1/quotations/QUO-2026-D0001");
    expect(BACKEND_ROUTES).toContain("PATCH /api/v1/quotations/{quotation_id}");
  });

  it("issueQuotation hits POST /api/v1/quotations/{id}/issue", async () => {
    const url = await requestedUrl(() => issueQuotation("QUO-2026-D0001"));
    expect(url).toBe("/api/v1/quotations/QUO-2026-D0001/issue");
    expect(BACKEND_ROUTES).toContain(
      "POST /api/v1/quotations/{quotation_id}/issue",
    );
  });

  it("deleteQuotation hits DELETE /api/v1/quotations/{id}", async () => {
    const url = await requestedUrl(() => deleteQuotation("QUO-2026-D0001"));
    expect(url).toBe("/api/v1/quotations/QUO-2026-D0001");
    expect(BACKEND_ROUTES).toContain("DELETE /api/v1/quotations/{quotation_id}");
  });

  it("approveQuotation hits POST /api/v1/quotations/{id}/approve", async () => {
    const url = await requestedUrl(() => approveQuotation("QUO-2026-0001"));
    expect(url).toBe("/api/v1/quotations/QUO-2026-0001/approve");
    expect(BACKEND_ROUTES).toContain(
      "POST /api/v1/quotations/{quotation_id}/approve",
    );
  });

  it("rejectQuotation hits POST /api/v1/quotations/{id}/reject", async () => {
    const url = await requestedUrl(() =>
      rejectQuotation("QUO-2026-0001", "Prices too low"),
    );
    expect(url).toBe("/api/v1/quotations/QUO-2026-0001/reject");
    expect(BACKEND_ROUTES).toContain(
      "POST /api/v1/quotations/{quotation_id}/reject",
    );
  });

  it("reissueQuotation hits POST /api/v1/quotations/{id}/reissue", async () => {
    const url = await requestedUrl(() => reissueQuotation("QUO-2026-0001"));
    expect(url).toBe("/api/v1/quotations/QUO-2026-0001/reissue");
    expect(BACKEND_ROUTES).toContain(
      "POST /api/v1/quotations/{quotation_id}/reissue",
    );
  });

  it("addresses a quotation by its organised number, not by a uuid", async () => {
    // The SPA shows `QUO-2026-D0001`, so that is what it sends. The uuid
    // never crosses the wire.
    const url = await requestedUrl(() => getQuotation("QUO-2026-D0001"));
    expect(url).toContain("QUO-2026-D0001");
    expect(url).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
  });

  it("does not address the quotations routes under /api/superadmin", async () => {
    // The two API surfaces are siblings, not nested. A quotation is a
    // tenant-scoped resource.
    const url = await requestedUrl(() => listQuotations());
    expect(url).not.toContain("/api/superadmin");
  });
});

describe("the samples client targets real backend routes", () => {
  /**
   * The reception desk. It ran on mock data until the backend's samples
   * domain grew the reception fields and the per-type numbering. These
   * assertions are the tripwire against that drifting back.
   */
  async function requestedUrl(fn: () => Promise<unknown>): Promise<string> {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(String(url));
        return {
          ok: true,
          status: 200,
          headers: { get: () => "application/json" },
          json: async () => ({
            data: [],
            meta: { pagination: { limit: 50, offset: 0, total: 0 } },
          }),
          text: async () => "",
        } as unknown as Response;
      }),
    );
    try {
      await fn().catch(() => undefined);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(calls.length).toBeGreaterThan(0);
    return calls[0].split("?")[0];
  }

  it("listSamples hits GET /api/v1/samples", async () => {
    const url = await requestedUrl(() => listSamples());
    expect(url).toBe("/api/v1/samples");
    expect(BACKEND_ROUTES).toContain(`GET ${url}`);
  });

  it("getSample hits GET /api/v1/samples/{id}", async () => {
    const url = await requestedUrl(() => getSample("FD-2026-0001"));
    expect(url).toBe("/api/v1/samples/FD-2026-0001");
    expect(BACKEND_ROUTES).toContain("GET /api/v1/samples/{sample_id}");
  });

  it("createSample hits POST /api/v1/samples", async () => {
    const url = await requestedUrl(() =>
      createSample({
        sample_type_id: "t-1",
        client_id: "c-1",
        reference_no: "REF-001",
        product_name: "Orange juice",
        product_qty: "12",
        storage_condition: "Ambient",
        batch_no: "B-2026-01",
        mfg_date: "2026-01-01",
        expiry_date: "2026-06-01",
        priority: "Normal",
        description: "Two crates.",
      }),
    );
    expect(url).toBe("/api/v1/samples");
    expect(BACKEND_ROUTES).toContain(`POST ${url}`);
  });

  it("updateSample hits PATCH /api/v1/samples/{id}", async () => {
    const url = await requestedUrl(() =>
      updateSample("FD-2026-0001", { product_name: "Apple juice" }),
    );
    expect(url).toBe("/api/v1/samples/FD-2026-0001");
    expect(BACKEND_ROUTES).toContain("PATCH /api/v1/samples/{sample_id}");
  });

  it("listSampleTypes hits GET /api/v1/sample-types", async () => {
    const url = await requestedUrl(() => listSampleTypes());
    expect(url).toBe("/api/v1/sample-types");
    expect(BACKEND_ROUTES).toContain(`GET ${url}`);
  });

  it("addresses a sample by its organised number, not by a uuid", async () => {
    // The SPA shows `FD-2026-0001`, so that is what it sends. The uuid
    // never crosses the wire.
    const url = await requestedUrl(() => getSample("FD-2026-0001"));
    expect(url).toContain("FD-2026-0001");
    expect(url).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
  });

  it("does not confuse sample-types with the samples workflow-stages route", async () => {
    // The type catalogue (which carries the number prefix) is a different
    // resource from the workflow-stage pipeline.
    const url = await requestedUrl(() => listSampleTypes());
    expect(url).not.toBe("/api/v1/workflow-stages");
  });

  it("does not address the samples routes under /api/superadmin", async () => {
    // The two API surfaces are siblings, not nested. A sample is a
    // tenant-scoped resource.
    const url = await requestedUrl(() => listSamples());
    expect(url).not.toContain("/api/superadmin");
  });
});

describe("the sample-tests client targets real backend routes", () => {
  /**
   * The per-PARAMETER patch — the route that lets the laboratory hierarchy
   * correct a parameter's limit, unit, MU, reference and result on a test
   * the sample already carries.
   *
   * `parameterId` is the stored row's own id (`"P-1"`), not a uuid, so the
   * assertion pins the SHAPE of the path rather than a concrete id.
   */
  async function requestedUrl(fn: () => Promise<unknown>): Promise<string> {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(String(url));
        return {
          ok: true,
          status: 200,
          headers: { get: () => "application/json" },
          json: async () => ({ data: {}, meta: {} }),
          text: async () => "",
        } as unknown as Response;
      }),
    );
    try {
      await fn().catch(() => undefined);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(calls.length).toBeGreaterThan(0);
    return calls[0].split("?")[0];
  }

  it("patchTestParameter hits PATCH /api/v1/tests/{id}/parameters/{parameter_id}", async () => {
    const url = await requestedUrl(() =>
      patchTestParameter("T-1", "P-1", { unit: "mg/kg" }),
    );
    expect(url).toBe("/api/v1/tests/T-1/parameters/P-1");
    expect(BACKEND_ROUTES).toContain(
      "PATCH /api/v1/tests/{test_id}/parameters/{parameter_id}",
    );
  });

  it("URL-encodes a parameter id that is not path-safe", async () => {
    // The stored ids come from the catalogue and are free-form strings, so
    // one containing a `/` must not split the path into a different route.
    const url = await requestedUrl(() =>
      patchTestParameter("T-1", "P/1", { unit: "mg/kg" }),
    );
    expect(url).toBe("/api/v1/tests/T-1/parameters/P%2F1");
  });

  it("deleteSampleTest hits DELETE /api/v1/tests/{id}", async () => {
    const url = await requestedUrl(() => deleteSampleTest("T-1"));
    expect(url).toBe("/api/v1/tests/T-1");
    expect(BACKEND_ROUTES).toContain("DELETE /api/v1/tests/{test_id}");
  });
});
