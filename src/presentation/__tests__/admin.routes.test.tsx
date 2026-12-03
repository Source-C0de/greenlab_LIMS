/**
 * @vitest-environment node
 *
 * A SOURCE-LEVEL assertion on `App.tsx`'s admin route table.
 *
 * ── Why this is a source test and not a render test ───────────────────────
 *
 * The bug was a route DECLARATION: `/admin/users` was declared
 * `platformOnly`, so a laboratory `admin` was redirected to `/superadmin`.
 *
 * A behavioural test that renders `<ProtectedRoute allowPlatform=…>` directly
 * CANNOT catch that: before the fix the `allowPlatform` prop did not exist,
 * so the component ignored the unknown prop and fell into the plain tenant
 * branch — where a tenant admin *would* have rendered. Such a test passes
 * VACUOUSLY before the fix.
 *
 * Reading the file as text keeps the test hermetic and unambiguous: no page
 * module is imported, no provider is mounted, no storage is touched, and the
 * assertion fails before the fix and passes after it, regardless of whether
 * the prop exists yet.
 *
 * The behavioural half lives in
 * `src/presentation/components/auth/__tests__/ProtectedRoute.dual.test.tsx`.
 * Together they pin the declaration AND the semantics.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const appSource = readFileSync(
  fileURLToPath(new URL("../../App.tsx", import.meta.url)),
  "utf8",
);

/**
 * The source line that declares a route.
 *
 * Each route in `App.tsx` is declared on a single line, so the whole
 * `<Route …/>` element — path, guard props, and component — is on one line.
 * Matching on the path and returning that line lets the assertions inspect
 * the guard props without being brittle about whitespace.
 */
function routeLine(path: string): string {
  const line = appSource
    .split("\n")
    .find((l) => l.includes(`path="${path}"`));
  if (!line) {
    throw new Error(`no route declared for ${path}`);
  }
  return line;
}

describe("App.tsx — the admin route table", () => {
  it("declares /admin/users as a DUAL-FAMILY route, not platformOnly", () => {
    const line = routeLine("/admin/users");

    expect(line).not.toContain("platformOnly");
    // ADR 0011: the guard is PERMISSION-based, not role-based. A role slug
    // is tenant-defined, so the SPA asks the server which capabilities the
    // signed-in role holds (`GET /auth/me/permissions`) rather than
    // carrying its own copy of the policy. `users.directory.write` is the
    // permission the backend requires for this directory's WRITES, so it is
    // the one that gates the whole page.
    expect(line).toContain('permissions={["users.directory.write"]}');
    expect(line).toContain("allowPlatform={PLATFORM_ROLES}");
  });

  it("declares /admin/users/:id as a DUAL-FAMILY route, not platformOnly", () => {
    const line = routeLine("/admin/users/:id");

    expect(line).not.toContain("platformOnly");
    expect(line).toContain('permissions={["users.directory.write"]}');
    expect(line).toContain("allowPlatform={PLATFORM_ROLES}");
  });

  it("keeps /admin/roles platformOnly", () => {
    // Every write on the role matrix is superadmin-only server-side
    // (`backend/app/domains/roles/router.py:133,160,183,212,233,259`), so
    // a tenant `admin` token gets 401 "Wrong token type". Un-gating it
    // would give a lab admin a page where every save fails.
    const line = routeLine("/admin/roles");

    expect(line).toContain("platformOnly");
    expect(line).not.toContain("allowPlatform");
  });

  it("keeps /admin (the SaaS console) platformOnly", () => {
    // `src/presentation/pages/admin.tsx` renders `mockTenants` (every
    // platform's tenant row with MRR in SAR), pricing plans, global feature
    // flags, and the GLOBAL menu/role permission stores that the whole
    // tenant fleet reads. It is also the superadmin's landing route.
    const line = routeLine("/admin");

    expect(line).toContain("platformOnly");
    expect(line).not.toContain("allowPlatform");
  });

  it("keeps /admin/settings platformOnly", () => {
    // The platform console's OWN settings route. The tenant `/settings`
    // (Laboratory Details, CR number, VAT) stays available to the lab
    // roles — see the `settings` route further down.
    const line = routeLine("/admin/settings");

    expect(line).toContain("platformOnly");
    expect(line).not.toContain("allowPlatform");
  });
});
