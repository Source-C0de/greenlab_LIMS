/**
 * Unit tests for `rootRedirectTarget` — where `/` sends the visitor.
 *
 * ── Why a PURE test ────────────────────────────────────────────────────────
 *
 * The decision is a pure function over four booleans, so it is tested
 * directly — no React, no DOM, no storage. That matters here for a practical
 * reason as well as a stylistic one: the decision used to be an inline IIFE
 * inside `App.tsx`'s `Router` component, and the only way to test THAT was to
 * render `<App />` in jsdom, which imports every one of the app's 60+ page
 * modules. Extracting the function is what makes this regression testable at
 * all.
 *
 * NOTE ON STORAGE: this file never touches `window.localStorage`. The
 * pre-existing DOM-suite failures come from `window.localStorage` being
 * `undefined` under this Node/jsdom combination, so a test that read or wrote
 * storage would fail for an unrelated reason. The root redirect is driven
 * entirely by the session ports, not by storage.
 *
 * ── The bug this pins ──────────────────────────────────────────────────────
 *
 * A laboratory user whose browser ALSO held a stale platform token was
 * redirected into the PLATFORM console on `/` — a screen for an identity that
 * is not theirs, and which their account dropdown then listed alongside their
 * own ("Shayma Ali / Lab Manager" AND "Initial Superadmin / superadmin").
 *
 * The cause was an inverted precedence: the root route checked the platform
 * session FIRST, so a stale platform session won over the live tenant
 * session. The rest of the codebase already had the opposite — and correct —
 * rule (`ProtectedRoute.tsx:253`, `useTokenFamily.ts:60-65`), pinned by
 * `ProtectedRoute.dual.test.tsx:316`.
 *
 * THE TENANT SESSION GOVERNS when both exist.
 */

import { describe, expect, it } from "vitest";

import { rootRedirectTarget } from "@/App";
import type { RootRedirectState } from "@/App";

/** Every flag settled — the bootstrap has finished in every family. */
function settled(
  overrides: Partial<RootRedirectState> = {},
): RootRedirectState {
  return {
    isLoading: false,
    isSuperadminLoading: false,
    isAuthenticated: false,
    isSuperadminAuthenticated: false,
    ...overrides,
  };
}

describe("rootRedirectTarget", () => {
  it("prefers the TENANT session when BOTH exist — the headline regression", () => {
    // Before the fix the platform session was checked FIRST and won, so the
    // tenant user was dropped into the platform console.
    expect(
      rootRedirectTarget(
        settled({ isAuthenticated: true, isSuperadminAuthenticated: true }),
      ),
    ).toBe("/dashboard");
  });

  it("prefers the TENANT session when it is the only one", () => {
    expect(
      rootRedirectTarget(settled({ isAuthenticated: true })),
    ).toBe("/dashboard");
  });

  it("sends a PLATFORM-ONLY session to the console", () => {
    // `/dashboard` is guarded by the tenant permission set, so a platform-only
    // operator would bounce straight back out to `/login` — a dead end. The
    // console is the only surface their credentials can open.
    expect(
      rootRedirectTarget(settled({ isSuperadminAuthenticated: true })),
    ).toBe("/admin");
  });

  it("sends an ANONYMOUS visitor to the tenant login", () => {
    expect(rootRedirectTarget(settled())).toBe("/login");
  });

  it("renders NOTHING while the TENANT bootstrap is in flight", () => {
    // The tenant session may still be restored, so the answer is not yet
    // decidable. Rendering a redirect now would flash the wrong screen.
    expect(
      rootRedirectTarget(
        settled({
          isLoading: true,
          isAuthenticated: true,
          isSuperadminAuthenticated: true,
        }),
      ),
    ).toBeNull();
  });

  it("renders NOTHING while the PLATFORM bootstrap is in flight", () => {
    // The platform session may turn out to be the ONLY session — in which
    // case the answer is `/admin`, not `/login`.
    expect(
      rootRedirectTarget(
        settled({
          isSuperadminLoading: true,
          isSuperadminAuthenticated: true,
        }),
      ),
    ).toBeNull();
  });

  it("never sends a TENANT session into the platform console", () => {
    // The invariant, stated directly: whatever else is true, a tenant
    // session must never land on a `platformOnly` route.
    const tenant = settled({ isAuthenticated: true });
    expect(rootRedirectTarget(tenant)).not.toBe("/admin");
  });
});
