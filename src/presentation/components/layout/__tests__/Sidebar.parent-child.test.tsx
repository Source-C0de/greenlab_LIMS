/**
 * @vitest-environment jsdom
 *
 * Regression tests for INDEPENDENT access to a parent menu and its children.
 *
 * ── The bug ───────────────────────────────────────────────────────────────
 *
 * The sidebar dropped the WHOLE subtree when the parent was denied:
 *
 *   if (!matrixAllows || !permissionAllows) return null;
 *
 * So a role granted "Sample Receiving" but not "Samples" saw NEITHER. The
 * grant existed in the role × menu matrix and was simply never rendered.
 *
 * Nothing in the resolution chain wanted that. `resolveVisibility` decides
 * each key independently, and so does the backend's `get_effective_menus()`.
 * The coupling lived only in this renderer.
 *
 * ── The fix ───────────────────────────────────────────────────────────────
 *
 * Each key is decided on its own merits. A denied parent that still has
 * granted children is shown as a HEADING — a non-clickable label that
 * keeps the grouping without granting the capability.
 *
 * NOTE ON STORAGE: this test never touches `window.localStorage` — the
 * role × menu matrix is read through the same hook the component uses, and
 * the seed is the mock matrix (see `role-menu-permissions.ts`).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { Sidebar } from "@/presentation/components/layout/Sidebar";
import { AppProvider } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";

// ── Fixtures ───────────────────────────────────────────────────────────────

function userFor(role: AuthUser["role"], id = "U-1"): AuthUser {
  return {
    id,
    username: role,
    email: `${role}@greenlab.com`,
    fullName: `Test ${role}`,
    fullNameAr: null,
    role,
    isActive: true,
    clientId: null,
    lastLoginAt: "2026-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function stubSession(session: AuthUser | null): AuthSession {
  const listeners = new Set<(s: Session | null) => void>();
  const built = session
    ? {
        user: session,
        token: "token",
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      }
    : null;

  return {
    async restore() {
      return built;
    },
    async signIn() {
      if (!built) throw new Error("no session");
      return built;
    },
    adoptSession(s: Session | null) {
      listeners.forEach((fn) => fn(s));
    },
    async signOut() {},
    currentToken() {
      return built?.token ?? null;
    },
    subscribe(listener: (s: Session | null) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  } as unknown as AuthSession;
}

/**
 * The RECEPTIONIST.
 *
 * `RECEPTIONIST_ENABLED` (`role-menu-permissions.ts`) grants this role
 * `samples_receiving` but NOT `samples` and NOT `samples_list` — the exact
 * orphan case the fix addresses.
 */
const RECEPTIONIST = userFor("receptionist", "U-6");

// ── Harness ────────────────────────────────────────────────────────────────

async function renderSidebarAt(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const loc = memoryLocation({ path });

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router hook={loc.hook}>
            <Sidebar isOpen={true} />
          </Router>
        </AuthProvider>
      </AppProvider>
    </QueryClientProvider>,
  );

  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

  return result;
}

/** The nav link whose visible text is exactly `label`. */
function linkByLabel(label: string): HTMLAnchorElement {
  const links = Array.from(
    document.querySelectorAll<HTMLAnchorElement>("aside nav a"),
  );
  const found = links.find((a) => a.textContent?.trim() === label);
  if (!found) {
    throw new Error(
      `No nav link labelled "${label}". Saw: ${links
        .map((a) => a.textContent?.trim())
        .join(" | ")}`,
    );
  }
  return found;
}

/** Is a nav link with this label present? */
function hasLink(label: string): boolean {
  return Array.from(
    document.querySelectorAll<HTMLAnchorElement>("aside nav a"),
  ).some((a) => a.textContent?.trim() === label);
}

/** The heading row whose visible text is exactly `label`. */
function headingByLabel(label: string): HTMLElement {
  const headings = Array.from(
    document.querySelectorAll<HTMLElement>("aside nav div[data-testid]"),
  );
  const found = headings.find((h) => h.textContent?.trim() === label);
  if (!found) {
    throw new Error(
      `No nav heading labelled "${label}". Saw: ${headings
        .map((h) => h.textContent?.trim())
        .join(" | ")}`,
    );
  }
  return found;
}

function hasHeading(label: string): boolean {
  return Array.from(
    document.querySelectorAll<HTMLElement>("aside nav div[data-testid]"),
  ).some((h) => h.textContent?.trim() === label);
}

function tokens(el: Element): string[] {
  return el.className.split(/\s+/).filter(Boolean);
}

function isActive(el: Element): boolean {
  return tokens(el).includes("bg-sidebar-active");
}

function activeLinks(): HTMLAnchorElement[] {
  return Array.from(
    document.querySelectorAll<HTMLAnchorElement>("aside nav a"),
  ).filter(isActive);
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("Sidebar — independent access to a parent and its children", () => {
  let originalAuth: AuthSession;
  let originalSuperadminAuth: AuthSession;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalSuperadminAuth = container.superadminAuth;
    (container as { auth: AuthSession }).auth = stubSession(RECEPTIONIST);
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { superadminAuth: AuthSession }).superadminAuth =
      originalSuperadminAuth;
    cleanup();
    vi.unstubAllEnvs();
  });

  it("renders a granted child even when its parent is denied", async () => {
    await renderSidebarAt("/samples/receiving");

    // The receptionist is granted `samples_receiving` but NOT `samples`.
    // The grant must be visible.
    expect(hasLink("Sample Receiving")).toBe(true);
  });

  it("shows the denied parent as a HEADING, not a link", async () => {
    await renderSidebarAt("/samples/receiving");

    // "Samples" must NOT be a link — the capability it names was not
    // granted, so linking to it would offer a route the user cannot open.
    expect(hasLink("Samples")).toBe(false);
    expect(hasHeading("Samples")).toBe(true);
  });

  it("does not render a sibling that was never granted", async () => {
    await renderSidebarAt("/samples/receiving");

    // `samples_list` is not granted for the receptionist.
    expect(hasLink("Samples List")).toBe(false);
  });

  it("keeps the promoted group visible outside its own subtree", async () => {
    // A PROMOTED child (granted, but its parent denied) is always shown.
    //
    // It used to be gated on the current location, which meant the link
    // vanished as soon as the user opened another menu — and the
    // parent's caption is a heading, not a link, so there was no way
    // back. The grant was unreachable.
    await renderSidebarAt("/workflow");

    // The granted child is still there…
    expect(hasLink("Sample Receiving")).toBe(true);
    // …but the sibling that was NEVER granted stays absent. The
    // grouping is not a blanket pass.
    expect(hasLink("Samples List")).toBe(false);
  });

  it("keeps a granted child REACHABLE from an unrelated page", async () => {
    // ── The user's exact complaint ────────────────────────────────────────
    // "if i goes another menu. it hides, which is never retrieve like
    //  sample receiving".
    //
    // The granted sub-item must be reachable from ANYWHERE in the app.
    // Before the fix, the promoted group was gated on the current
    // location, so the moment the user opened any other menu the
    // "Sample Receiving" link VANISHED — and because the parent's
    // caption is not a link either, there was no way back to it. The
    // grant was effectively unreachable.
    await renderSidebarAt("/workflow");

    // The parent is still a heading (it was never granted a page)…
    expect(hasHeading("Samples")).toBe(true);
    // …but the granted child must still be there to click.
    expect(hasLink("Sample Receiving")).toBe(true);
  });

  it("shows a granted child at the top level, not nested under a heading", async () => {
    // The user must be able to OPEN the granted sub-item. Leaving it
    // nested under a non-clickable heading makes it look like part of
    // the (denied) parent's group, which is exactly the "inherited"
    // reading this feature removes.
    await renderSidebarAt("/workflow");

    const child = linkByLabel("Sample Receiving");
    expect(child.getAttribute("href")).toBe("/samples/receiving");
  });

  it("highlights exactly one row when a child shares an href with a denied parent", async () => {
    await renderSidebarAt("/samples/receiving");

    const active = activeLinks();
    expect(active).toHaveLength(1);
    expect(active[0].textContent?.trim()).toBe("Sample Receiving");
  });

  it("does not highlight the heading row", async () => {
    await renderSidebarAt("/samples/receiving");

    const heading = headingByLabel("Samples");
    expect(isActive(heading)).toBe(false);
  });
});

// ── The GRANTED-parent case keeps its location gate ───────────────────────
//
// The fix above is deliberately NARROW: it un-gates a PROMOTED child (one
// whose parent was denied). A child whose parent IS granted still belongs
// to the parent's page, so its sub-menu still only opens inside that
// subtree — otherwise the parent's children would be duplicated on every
// page of the app.

describe("Sidebar — sub-menu of a GRANTED parent stays in its subtree", () => {
  let originalAuth: AuthSession;
  let originalSuperadminAuth: AuthSession;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalSuperadminAuth = container.superadminAuth;
    // The analyst seed grants `samples` AND both of its children.
    (container as { auth: AuthSession }).auth = stubSession(
      userFor("analyst", "U-2"),
    );
    (container as { superadminAuth: AuthSession }).superadminAuth =
      stubSession(null);
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    (container as { superadminAuth: AuthSession }).superadminAuth =
      originalSuperadminAuth;
    cleanup();
    vi.unstubAllEnvs();
  });

  it("shows the sub-menu inside the parent's subtree", async () => {
    await renderSidebarAt("/samples/receiving");

    expect(hasLink("Sample Receiving")).toBe(true);
    expect(hasLink("Samples List")).toBe(true);
  });

  it("hides the sub-menu outside the parent's subtree", async () => {
    await renderSidebarAt("/workflow");

    // The parent is a LINK here (it was granted), and it opens its own
    // page. Its children belong to that page.
    expect(hasLink("Sample Receiving")).toBe(false);
    expect(hasLink("Samples List")).toBe(false);
  });

  it("still offers the granted parent as a link", async () => {
    await renderSidebarAt("/workflow");

    expect(hasLink("Samples")).toBe(true);
    expect(hasHeading("Samples")).toBe(false);
  });
});
