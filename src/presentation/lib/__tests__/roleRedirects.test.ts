/**
 * Unit tests for `redirectForRole` — where a TENANT session lands after login.
 *
 * ── Why a PURE test ────────────────────────────────────────────────────────
 *
 * The module is a navigation table: no React, no DOM, no storage. So it is
 * tested directly, without the jsdom/localStorage fragility the component
 * tests work around.
 *
 * ── The rule under test ────────────────────────────────────────────────────
 *
 * A tenant session must never be redirected into the PLATFORM console. The
 * console is guarded by `platformOnly` (`ProtectedRoute.tsx:289-308`), which
 * consults ONLY the superadmin session — so a tenant user who lands there is
 * bounced straight to `/superadmin`, a login screen they have no credentials
 * for. That is the same dead end the root redirect used to create.
 *
 * Two sources could deliver one:
 *
 *  1. the SERVER's `landing_route`, honoured unconditionally — an ordinary
 *     tenant-admin action through the Roles page;
 *  2. a tenant role slug that happens to equal a platform slug — the `Role`
 *     type is widened to `string & {}` because a tenant admin can create a
 *     role slug at runtime.
 *
 * The platform IDENTITY is unaffected: it never comes through this function.
 * `redirectForRole` has exactly two call sites — `pages/login.tsx:82` and
 * `pages/otp-verify.tsx:44` — both on the tenant surface. The superadmin
 * login routes to `/admin` directly (`pages/superadmin-login.tsx:30`).
 */

import { describe, expect, it } from "vitest";

import { DEFAULT_LANDING_ROUTE, redirectForRole } from "@/presentation/lib/roleRedirects";

describe("redirectForRole", () => {
  it("routes a KNOWN tenant role to its constant", () => {
    expect(redirectForRole("lab_manager", null)).toBe("/dashboard");
    expect(redirectForRole("analyst", null)).toBe("/dashboard");
    expect(redirectForRole("receptionist", null)).toBe("/samples/receiving");
    expect(redirectForRole("client", null)).toBe("/client-portal");
  });

  it("honours a CUSTOM role's server landing_route", () => {
    // The guard must NOT reject a custom tenant role's configured route —
    // that is the whole point of the server's `landing_route`.
    expect(redirectForRole("qa_lead", "/samples")).toBe("/samples");
  });

  it("honours a CUSTOM role's landing_route under an unknown slug", () => {
    expect(redirectForRole("some_runtime_role", "/client-portal")).toBe(
      "/client-portal",
    );
  });

  it("refuses a server landing_route pointing at the platform console", () => {
    // Hazard B: `landing_route` is configured through the Roles admin page,
    // so it is one admin typo away from sending every user of that role into
    // a screen they cannot open.
    expect(redirectForRole("lab_manager", "/admin")).toBe(
      DEFAULT_LANDING_ROUTE,
    );
  });

  it("refuses a server landing_route pointing INTO the console", () => {
    expect(redirectForRole("lab_manager", "/admin/users")).toBe(
      DEFAULT_LANDING_ROUTE,
    );
    expect(redirectForRole("lab_manager", "/admin/roles")).toBe(
      DEFAULT_LANDING_ROUTE,
    );
  });

  it("refuses the console for a TENANT role whose slug is 'superadmin'", () => {
    // Hazard A: the `Role` type is widened, so a tenant admin can create a
    // role literally named `superadmin`. The platform identity is resolved by
    // the SESSION FAMILY, not by a role string.
    expect(redirectForRole("superadmin", null)).toBe(DEFAULT_LANDING_ROUTE);
  });

  it("refuses the console for a tenant role whose slug is a platform slug", () => {
    expect(redirectForRole("platform_support", null)).toBe(
      DEFAULT_LANDING_ROUTE,
    );
    expect(redirectForRole("platform_billing", null)).toBe(
      DEFAULT_LANDING_ROUTE,
    );
    expect(redirectForRole("platform_readonly", null)).toBe(
      DEFAULT_LANDING_ROUTE,
    );
  });

  it("falls back to the default for an unknown role with no landing_route", () => {
    expect(redirectForRole("qa_lead", null)).toBe(DEFAULT_LANDING_ROUTE);
  });

  it("ignores a blank landing_route", () => {
    // An empty string is not a route — it must not be returned as one.
    expect(redirectForRole("lab_manager", "   ")).toBe("/dashboard");
  });
});
