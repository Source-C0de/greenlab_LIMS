/**
 * @vitest-environment jsdom
 *
 * Regression tests for the DIRECTION of the client-request text fields.
 *
 * ── The bug ────────────────────────────────────────────────────────────────
 *
 * `AppProvider` writes the app's direction onto the DOCUMENT ROOT:
 *
 *     useEffect(() => {
 *       const root = document.documentElement;
 *       if (language === "ar") {
 *         root.setAttribute("dir", "rtl");
 *       } else {
 *         root.setAttribute("dir", "ltr");
 *       }
 *     }, [language]);
 *
 * `dir` is an INHERITED HTML attribute, and `direction` is an inherited CSS
 * property. So under `<html dir="rtl">` EVERY `<input>` and `<textarea>` in
 * the app inherits `direction: rtl` — and the shared `Input`/`Textarea`
 * primitives set no `dir` of their own to counteract it.
 *
 * The visible symptom: the user opens the client-request form in ARABIC (so
 * the root is RTL) and types ENGLISH into "Sample name". The caret sits at the
 * right edge and each character is appended to the LEFT, so the text reads
 * backwards — "Chocolate" comes out as "eroqlohC".
 *
 * The fix pins the direction on the FORM to the app language, so the field
 * follows the language of the labels around it.
 *
 * These tests pin that pin. Without them, deleting the `dir` attribute puts
 * the bug straight back.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";

import NewClientRequest from "@/presentation/pages/client-requests/new";
import { AppProvider, useAppContext } from "@/presentation/providers/AppContext";
import { AuthProvider } from "@/presentation/providers/AuthContext";
import { container } from "@/infrastructure/di/container";
import type { AuthSession, Session } from "@/domain/identity/ports";
import type { AuthUser } from "@/domain/identity/model";
import type { Language } from "@/shared/lib/types";

const RECEPTIONIST: AuthUser = {
  id: "U-1",
  username: "csr",
  email: "csr@greenlab.com",
  fullName: "CSR",
  fullNameAr: null,
  role: "receptionist",
  isActive: true,
  clientId: null,
  lastLoginAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function session(): AuthSession {
  const s: Session = {
    user: RECEPTIONIST,
    token: "token",
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  };
  const listeners = new Set<(x: Session | null) => void>();
  return {
    async restore() {
      return s;
    },
    async signIn() {
      return s;
    },
    adoptSession(next) {
      listeners.forEach((fn) => fn(next));
    },
    async signOut() {},
    currentToken() {
      return s.token;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * Flips the app language from inside the SAME provider tree as the page.
 *
 * `AppProvider` owns the language state, so the only way to change it is
 * through the context it publishes. This probe renders a button that calls
 * `setLanguage`, exactly like the Header's toggle does.
 */
function LanguageToggle({ to }: { to: Language }) {
  const { setLanguage } = useAppContext();
  useEffect(() => {
    setLanguage(to);
  }, [setLanguage, to]);
  return null;
}

describe("client-request text fields — the direction follows the app language", () => {
  let originalAuth: AuthSession;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalAuth = container.auth;
    (container as { auth: AuthSession }).auth = session();
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    cleanup();
    vi.unstubAllEnvs();
  });

  function renderPage(language: Language) {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <AppProvider>
          <LanguageToggle to={language} />
          <AuthProvider>
            <Router>
              <NewClientRequest />
            </Router>
          </AuthProvider>
        </AppProvider>
      </QueryClientProvider>,
    );
  }

  it("pins the form to LTR while the app language is English", async () => {
    renderPage("en");

    await waitFor(() => {
      expect(document.documentElement.getAttribute("dir")).toBe("ltr");
    });

    // The form must carry an explicit `dir` so its inputs do not depend on
    // the root. This is the assertion that fails if the pin is removed.
    const form = pinnedForm("ltr");
    expect(form).not.toBeNull();

    // And the text field inside it must be inside that pinned container.
    const input = screen.getByPlaceholderText("e.g. Chocolate");
    expect(form!.contains(input)).toBe(true);
  });

  it("pins the form to RTL when the app language is Arabic", async () => {
    renderPage("ar");

    await waitFor(() => {
      expect(document.documentElement.getAttribute("dir")).toBe("rtl");
    });

    // The root is RTL — so the form MUST override it, otherwise every field
    // inherits RTL and typing English goes backwards.
    const form = pinnedForm("rtl");
    expect(form).not.toBeNull();
  });
});

/**
 * The form's OWN pinned container.
 *
 * Scoped to the body so the root `<html dir="rtl">` — which also carries a
 * `dir` attribute — is never the element that matches.
 */
function pinnedForm(dir: "ltr" | "rtl"): HTMLElement | null {
  return document.body.querySelector<HTMLElement>(`div[dir="${dir}"]`);
}
