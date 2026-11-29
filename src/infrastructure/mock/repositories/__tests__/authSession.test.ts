/**
 * @vitest-environment jsdom
 *
 * Regression tests for the MOCK auth session's identity.
 *
 * ── The defect ─────────────────────────────────────────────────────────────
 *
 * The mock session used to synthesise an identity:
 *
 *     id: `MOCK-${role}`, username: role, fullName: `Mock ${role}`
 *
 * That identity has NO row in the seeded user directory (`mockUsers`, ids
 * `U001`…`U008`), so it could never be matched against a real user. The
 * "Prepared by" stamp on a client request — which names the person who
 * prepared it — was therefore nameless, and the mock sandbox showed
 * "Mock receptionist" in the header instead of a person.
 *
 * The session now resolves the SEEDED directory record for the role, so the
 * mock identity is a real one: the id matches a directory row, the name is a
 * person's name, and the Position Title resolves.
 */

import { beforeEach, describe, expect, it } from "vitest";

import {
  mockAuthSession,
  setMockRole,
} from "@/infrastructure/mock/repositories/authSession";
import { mockUsers } from "@/infrastructure/mock/data/users";
import { PLATFORM_ROLES, TENANT_ROLES } from "@/shared/lib/types";

describe("mock auth session — the identity is a real directory user", () => {
  beforeEach(() => {
    // The module-level singleton keeps its session between tests, so each
    // test sets the role explicitly rather than inheriting the last one.
    setMockRole("admin");
  });

  async function signInAs(role: Parameters<typeof setMockRole>[0]) {
    // `setMockRole` only re-issues a LIVE session — `setRole` returns early
    // when there is none — so the session has to be established FIRST, then
    // the role switched. Signing in with the role already set would not
    // work either, because `signIn` reads the ambient override at the
    // moment it is called, and the override is only written by
    // `setMockRole`.
    await mockAuthSession.signIn({ email: "", password: "" });
    setMockRole(role);
    return mockAuthSession.signIn({ email: "", password: "" });
  }

  it("signs in as the seeded admin", async () => {
    const s = await signInAs("admin");

    expect(s.user.id).toBe("U002");
    expect(s.user.fullName).toBe("Khaled Al-Harbi");
    expect(s.user.fullNameAr).toBe("خالد الحربي");
    expect(s.user.username).toBe("khaled.admin");
    expect(s.user.email).toBe("khaled.alharbi@greenlablims.sa");
  });

  it("signs in as the seeded receptionist", async () => {
    const s = await signInAs("receptionist");

    expect(s.user.id).toBe("U006");
    expect(s.user.fullName).toBe("Abdulrahman Al-Ghamdi");
    expect(s.user.fullNameAr).toBe("عبدالرحمن الغامدي");
  });

  it("never signs in as the suspended admin", async () => {
    // U008 ("Majed Al-Dosari") is suspended — it must not be selectable.
    const s = await signInAs("admin");

    expect(s.user.id).not.toBe("U008");
    expect(s.user.fullName).not.toBe("Majed Al-Dosari");
    expect(s.user.isActive).toBe(true);
  });

  it("every signed-in identity is a real directory row", async () => {
    const roles = [...PLATFORM_ROLES, ...TENANT_ROLES];

    for (const role of roles) {
      const s = await signInAs(role);
      const isDirectoryRow = mockUsers.some((u) => u.id === s.user.id);
      // The `platform_*` slugs have no seeded row, so they fall back to a
      // synthetic identity in their own id namespace.
      const isPlatformFallback = s.user.id.startsWith("PLATFORM-");

      expect(
        isDirectoryRow || isPlatformFallback,
        `role "${role}" resolved to "${s.user.id}", which is neither a directory row nor a platform fallback`,
      ).toBe(true);

      // The old synthetic `MOCK-<role>` ids must be gone for good.
      expect(s.user.id).not.toContain("MOCK-");
    }
  });

  it("the client role keeps its client linkage", async () => {
    const s = await signInAs("client");

    expect(s.user.clientId).toBe("C001");
  });
});
