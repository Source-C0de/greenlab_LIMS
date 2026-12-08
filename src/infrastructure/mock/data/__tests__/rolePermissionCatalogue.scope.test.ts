/**
 * `scope.own_client` is granted ONLY to the role that is actually
 * row-scoped.
 *
 * ── The bug ───────────────────────────────────────────────────────────────
 *
 * `scope.own_client` means "this role's records are scoped to its own
 * client". On the server it is enforced (`is_row_scoped` ORs it with the
 * `is_portal_user` flag), but it used to be granted to EVERY built-in role
 * — including `admin`, `lab_manager`, `analyst`, `receptionist` and
 * `accountant` — while the mock catalogue granted it to every custom role
 * too.
 *
 * The SPA reads the permission set as "am I row-scoped?":
 *
 *   - `pages/samples/index.tsx`   → the page is titled "My Samples"
 *                                    instead of "Samples Management"
 *   - `components/features/samples/SampleHeader.tsx` → the "Assign
 *                                    Technician" and "Change Status" actions
 *                                    are hidden
 *   - `components/features/samples/SampleTabs.tsx`   → the "Replicate"
 *                                    action is hidden
 *   - `components/features/tests/ParameterTable.tsx` → the result inputs
 *                                    are DISABLED, so an analyst cannot type
 *                                    a test value in
 *
 * With the grant set as it was, that check was true for EVERY signed-in
 * user, so every member of internal staff was shown the client portal's
 * affordances — including a results table they could not fill in.
 *
 * The mock catalogue is the SPA's mirror of the backend's
 * `DEFAULT_ROLE_PERMISSIONS` (ADR 0011), so it must agree with it exactly.
 */

import { describe, it, expect } from "vitest";

import {
  DEFAULT_CUSTOM_ROLE_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  mockPermissionsFor,
} from "@/infrastructure/mock/data/rolePermissionCatalogue";

describe("scope.own_client — the grant set", () => {
  it("is granted only to the portal role", () => {
    const holders = Object.entries(DEFAULT_ROLE_PERMISSIONS)
      .filter(([, keys]) => keys.includes("scope.own_client"))
      .map(([role]) => role)
      .sort();

    expect(holders).toEqual(["client"]);
  });

  it("is NOT granted to the internal roles", () => {
    // Each of these manages the laboratory as a whole. A row-scoped
    // administrator would see one client's records and no others.
    for (const role of [
      "admin",
      "lab_manager",
      "analyst",
      "reviewer",
      "accountant",
      "receptionist",
    ]) {
      expect(DEFAULT_ROLE_PERMISSIONS[role]).not.toContain("scope.own_client");
    }
  });

  it("is NOT granted to a newly created custom role", () => {
    // A new role is a laboratory-operations role, not an external portal
    // user. An admin grants the scoping explicitly when they want it —
    // which is what makes it a grantable capability rather than a flag.
    expect(DEFAULT_CUSTOM_ROLE_PERMISSIONS).not.toContain("scope.own_client");
  });

  it("is granted to the portal role through the resolver too", () => {
    // `mockPermissionsFor` is the mock-mode resolver the SPA actually
    // calls, so the guarantee has to hold through it — not just through
    // the constant.
    expect(mockPermissionsFor("client")).toContain("scope.own_client");
    expect(mockPermissionsFor("admin")).not.toContain("scope.own_client");
  });
});

describe("scope.own_client — the UI consequence", () => {
  /**
   * The exact predicate the four call sites use. It is reproduced here so
   * the test states the CONTRACT rather than the implementation: a user
   * who is not row-scoped must not be told that they are.
   */
  const isOwnClientScope = (permissions: ReadonlySet<string>): boolean =>
    permissions.has("scope.own_client");

  it("does not mark an internal administrator as portal-scoped", () => {
    const admin = new Set(DEFAULT_ROLE_PERMISSIONS.admin);
    expect(isOwnClientScope(admin)).toBe(false);
  });

  it("marks the portal user as scoped", () => {
    const client = new Set(DEFAULT_ROLE_PERMISSIONS.client);
    expect(isOwnClientScope(client)).toBe(true);
  });

  it("does not mark an analyst as portal-scoped", () => {
    // The analyst is the role that most needs to TYPE test results — the
    // parameter table disables its inputs for a scoped user.
    const analyst = new Set(DEFAULT_ROLE_PERMISSIONS.analyst);
    expect(isOwnClientScope(analyst)).toBe(false);
  });
});
