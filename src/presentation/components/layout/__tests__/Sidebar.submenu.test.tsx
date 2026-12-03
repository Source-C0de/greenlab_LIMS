/**
 * @vitest-environment jsdom
 *
 * Regression tests for the SIDEBAR SUB-MENU format and active highlight.
 *
 * ── The bug ───────────────────────────────────────────────────────────────
 *
 * A sub-menu child was rendered from a hand-written JSX template that
 * looked nothing like the main-menu row:
 *
 *   - no icon at all (`NavChild` had no `icon` field)
 *   - `text-xs` instead of the row's own type size
 *   - `px-3 py-2` instead of `px-3 py-2.5`
 *   - `bg-primary/10 text-primary` instead of
 *     `bg-sidebar-active text-sidebar-active-foreground`
 *   - `text-muted-foreground` instead of `text-sidebar-foreground` at rest
 *
 * The active test was `location === child.href` — EXACT only. So on a
 * nested route (`/samples/ABC`) NO child lit up, while the parent (which
 * used a prefix rule) did. The parent and its child also shared an href
 * (`samples` is both `/samples`), so on `/samples` BOTH rows lit up.
 *
 * ── The fix ───────────────────────────────────────────────────────────────
 *
 * One shared `SidebarRow` template for parents and children, so a child is
 * the same kind of thing as a parent: same icon, same type size, same
 * active highlight. Subordination is carried by POSITION (the indent and
 * the vertical guide line), not by a different format.
 *
 * The active highlight is resolved by a single longest-match rule, so
 * exactly one row is ever highlighted.
 *
 * NOTE ON STORAGE: this test never touches `window.localStorage`. The
 * pre-existing DOM-suite failures come from `window.localStorage` being
 * `undefined` under this Node/jsdom combination, so a new DOM test that
 * reads or writes storage would fail for an unrelated reason. The sidebar's
 * identity comes from the session ports, not from storage.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";

import { Sidebar } from "@/presentation/components/layout/Sidebar";
import { AppProvider, useAppContext } from "@/presentation/providers/AppContext";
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

/** A session stub. `null` means "this surface has no session". */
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
 * The laboratory admin.
 *
 * `ADMIN_ENABLED` (`src/infrastructure/mock/data/role-menu-permissions.ts`)
 * grants this role `marketing_reports`, `samples_receiving` and all six
 * `specifications_*` keys — so the sub-menu children are visible.
 */
const TENANT_ADMIN = userFor("admin", "U-1");

// ── Harness ────────────────────────────────────────────────────────────────

/** Drives `AppContext.setLanguage` from inside the provider tree. */
function LanguageDriver({ lang }: { lang: "en" | "ar" }) {
  const { setLanguage } = useAppContext();
  useEffect(() => {
    setLanguage(lang);
  }, [lang, setLanguage]);
  return null;
}

/** Render the sidebar at `path`, optionally in Arabic. */
async function renderSidebarAt(path: string, language: "en" | "ar" = "en") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  // `memoryLocation` sets the location hermetically. (`<Router
  // initialPath=…>` is not a wouter v3 prop — it is silently ignored, and
  // the location stays at jsdom's "/".)
  const loc = memoryLocation({ path });

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AuthProvider>
          <Router hook={loc.hook}>
            <Sidebar isOpen={true} />
            <LanguageDriver lang={language} />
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

/** The class tokens of an element, split on whitespace. */
function tokens(el: Element): string[] {
  return el.className.split(/\s+/).filter(Boolean);
}

/**
 * Is this row in the ACTIVE state?
 *
 * TOKEN-EXACT on purpose: the idle hover class is
 * `hover:bg-sidebar-accent`, whose token is NOT `bg-sidebar-active`.
 * A naive `className.includes("bg-sidebar-active")` would match idle rows
 * too and make every active assertion vacuous.
 */
function isActive(el: Element): boolean {
  return tokens(el).includes("bg-sidebar-active");
}

/** Every nav link that carries the active highlight. */
function activeLinks(): HTMLAnchorElement[] {
  return Array.from(
    document.querySelectorAll<HTMLAnchorElement>("aside nav a"),
  ).filter(isActive);
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("Sidebar — sub-menu format and active highlight", () => {
  let originalAuth: AuthSession;
  let originalSuperadminAuth: AuthSession;

  beforeEach(() => {
    // Force MOCK mode so the menu-matrix query does not reach for a backend.
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    originalSuperadminAuth = container.superadminAuth;
    (container as { auth: AuthSession }).auth = stubSession(TENANT_ADMIN);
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

  it("gives a child row an ICON, like the parent row", async () => {
    await renderSidebarAt("/samples");

    const child = linkByLabel("Samples List");
    const parent = linkByLabel("Samples");

    expect(child.querySelector("svg")).not.toBeNull();
    expect(parent.querySelector("svg")).not.toBeNull();
  });

  it("gives a child row the SAME type size as the parent row", async () => {
    await renderSidebarAt("/samples");

    const childTokens = tokens(linkByLabel("Samples List"));
    const parentTokens = tokens(linkByLabel("Samples"));

    expect(childTokens).toContain("text-[15px]");
    expect(childTokens).not.toContain("text-xs");
    expect(parentTokens).toContain("text-[15px]");
  });

  it("uses the same ACTIVE palette on the child as on the parent", async () => {
    await renderSidebarAt("/samples/receiving");

    const childTokens = tokens(linkByLabel("Sample Receiving"));
    const parentTokens = tokens(linkByLabel("Samples"));

    // The child owns the highlight here (longest match), so it must carry
    // the SAME palette the parent row uses.
    expect(childTokens).toContain("bg-sidebar-active");
    expect(childTokens).toContain("text-sidebar-active-foreground");

    // The OLD sub-menu palette must be gone.
    expect(childTokens).not.toContain("bg-primary/10");
    expect(childTokens).not.toContain("text-muted-foreground");

    // The parent is NOT highlighted (the child owns the route) — but when
    // the parent IS the owner it uses the very same tokens.
    expect(parentTokens).not.toContain("bg-sidebar-active");
  });

  it("uses the same ACTIVE palette on the parent row", async () => {
    await renderSidebarAt("/dashboard");

    const dashboardTokens = tokens(linkByLabel("Dashboard"));
    expect(dashboardTokens).toContain("bg-sidebar-active");
    expect(dashboardTokens).toContain("text-sidebar-active-foreground");
  });

  it("highlights the child on a NESTED route", async () => {
    // `/samples/ABC` is the sample-detail route. The "Samples List" child
    // has href `/samples`, so the prefix rule must light it up.
    await renderSidebarAt("/samples/ABC");

    expect(isActive(linkByLabel("Samples List"))).toBe(true);
    expect(activeLinks()).toHaveLength(1);
  });

  it("highlights the child on a NESTED route under Specifications", async () => {
    // The nested child under test is the Test Parameter Catalogue
    // (`/specifications/test-parameters`).
    //
    // The label is the CATALOGUE's, not the old hardcoded nav's. ADR 0012
    // moved the catalogue to the backend, and the backend's authoring
    // source names this entry "Test Parameter Catalogue" — the SPA renders
    // whatever the catalogue says, in both modes.
    await renderSidebarAt("/specifications/test-parameters");

    expect(isActive(linkByLabel("Test Parameter Catalogue"))).toBe(true);
    expect(activeLinks()).toHaveLength(1);
  });

  it("highlights EXACTLY ONE of the parent/child when they share an href", async () => {
    // The `samples` parent and the `samples` child BOTH have href
    // `/samples`. Today BOTH light up. The child wins: it names the page
    // you are on; the parent is only a category label.
    await renderSidebarAt("/samples");

    expect(isActive(linkByLabel("Samples List"))).toBe(true);
    expect(isActive(linkByLabel("Samples"))).toBe(false);
    expect(activeLinks()).toHaveLength(1);
  });

  it("resolves the same-href collision for Specifications too", async () => {
    await renderSidebarAt("/specifications");

    expect(isActive(linkByLabel("Specification List"))).toBe(true);
    expect(isActive(linkByLabel("Specifications"))).toBe(false);
    expect(activeLinks()).toHaveLength(1);
  });

  it("picks the MOST SPECIFIC child when several match", async () => {
    // `/samples/receiving` is covered by the parent `/samples`, the child
    // `/samples`, AND the child `/samples/receiving`. The longest href wins.
    await renderSidebarAt("/samples/receiving");

    expect(isActive(linkByLabel("Sample Receiving"))).toBe(true);
    expect(isActive(linkByLabel("Samples List"))).toBe(false);
    expect(isActive(linkByLabel("Samples"))).toBe(false);
    expect(activeLinks()).toHaveLength(1);
  });

  it("still lights the PARENT when no child owns the route", async () => {
    // `/dashboard` is the parent; its only child is `/dashboard/marketing`.
    await renderSidebarAt("/dashboard");

    expect(isActive(linkByLabel("Dashboard"))).toBe(true);
    expect(activeLinks()).toHaveLength(1);
  });

  it("hands the highlight to the child on the child's own route", async () => {
    await renderSidebarAt("/dashboard/marketing");

    expect(isActive(linkByLabel("Marketing Reports"))).toBe(true);
    expect(isActive(linkByLabel("Dashboard"))).toBe(false);
    expect(activeLinks()).toHaveLength(1);
  });

  it("mirrors the row classes in RTL", async () => {
    await renderSidebarAt("/samples", "ar");

    const child = linkByLabel("قائمة العينات"); // "Samples List" (AR)
    expect(child).toBeTruthy();

    // The icon-to-label gap is a LOGICAL margin on the icon's END side —
    // no `mr-3` / `ml-3` ternary, so it mirrors for free.
    const icon = child.querySelector("svg");
    const iconTokens = (icon?.getAttribute("class") ?? "").split(/\s+/);
    expect(iconTokens).toContain("me-3");
    expect(iconTokens).not.toContain("mr-3");
    expect(iconTokens).not.toContain("ml-3");

    // The sub-menu container indents from the START edge and hangs its
    // guide line off the START edge — logical, so no `rtl:` variant.
    const container = child.closest("div.ms-8");
    expect(container).toBeTruthy();
    const containerTokens = (container?.className ?? "").split(/\s+/);
    expect(containerTokens).toContain("border-s");
    expect(containerTokens).not.toContain("border-l");
    expect(containerTokens.some((t) => t.startsWith("rtl:"))).toBe(false);
  });

  it("keeps the sub-menu hidden when the parent is out of range", async () => {
    // The visibility gate is UNCHANGED. The sub-menu only appears when we
    // are inside the parent's subtree.
    await renderSidebarAt("/workflow");

    expect(() => linkByLabel("Samples List")).toThrow();
    expect(() => linkByLabel("Specification List")).toThrow();
  });
});
