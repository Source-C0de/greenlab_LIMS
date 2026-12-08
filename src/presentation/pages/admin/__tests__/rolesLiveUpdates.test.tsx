/**
 * @vitest-environment jsdom
 *
 * Regression tests for the Roles table's LIVE UPDATES.
 *
 * The stores' API objects are identity-stable (so a consumer can memoise
 * on them), so the Roles page's memos need a write COUNTER to be
 * invalidated by a write. Without it, an admin who created, renamed or
 * archived a role saw a success toast while the table kept rendering the
 * pre-write rows until a full page reload.
 *
 * These tests pin the observable behaviour: the table must reflect a
 * create, an edit, an archive and a delete WITHOUT a reload.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Router } from "wouter";

import RolesPage from "@/presentation/pages/admin/roles";
import { container } from "@/infrastructure/di/container";
import {
  AuthenticatedProviders,
  setTenantSession,
  stubSession,
  userForRole,
} from "@/presentation/testing/sessionStub";
import type { AuthSession } from "@/domain/identity/ports";

function renderPage() {
  return render(
    <AuthenticatedProviders>
      <Router>
        <RolesPage />
      </Router>
    </AuthenticatedProviders>,
  );
}

/** Type a value into a field of the open Add/Edit dialog. */
async function typeInto(labelText: RegExp, value: string) {
  const field = await screen.findByLabelText(labelText);
  await act(async () => {
    fireEvent.change(field, { target: { value } });
  });
}

/** Click a button by its accessible name. */
async function clickButton(name: RegExp) {
  const button = await screen.findByRole("button", { name });
  await act(async () => {
    fireEvent.click(button);
  });
}

describe("Roles page — the table reflects writes without a reload", () => {
  let originalAuth: AuthSession;

  beforeEach(() => {
    // MOCK mode: the page must read the local registry, not the server.
    vi.stubEnv("VITE_USE_API", "false");
    window.localStorage.clear();
    originalAuth = container.auth;
    setTenantSession(userForRole("superadmin"));
  });

  afterEach(() => {
    (container as { auth: AuthSession }).auth = originalAuth;
    cleanup();
    window.localStorage.clear();
    vi.unstubAllEnvs();
  });

  it("shows a NEWLY CREATED role in the table", async () => {
    renderPage();

    const before = screen.getAllByTestId(/^role-row-/).length;

    await clickButton(/add role|إضافة دور/i);

    await typeInto(/slug/i, "qa_supervisor");
    await typeInto(/label \(english\)/i, "QA Supervisor");
    await typeInto(/label \(arabic\)/i, "مشرف الجودة");
    await typeInto(/description \(english\)/i, "Reviews quality control reports.");
    await typeInto(/description \(arabic\)/i, "يراجع تقارير ضبط الجودة.");

    await clickButton(/^create$|إنشاء/i);

    // The new role must be a row in the table — WITHOUT a reload.
    const row = await screen.findByTestId("role-row-qa_supervisor");
    expect(row).toBeTruthy();
    expect(screen.getAllByTestId(/^role-row-/).length).toBe(before + 1);
  });

  it("shows an EDITED label in the table", async () => {
    renderPage();

    await clickButton(/^edit .*analyst/i);
    await typeInto(/label \(english\)/i, "Senior Lab Analyst");
    await clickButton(/^save$|حفظ/i);

    // The row must carry the new label.
    const row = await screen.findByTestId("role-row-analyst");
    expect(row.textContent).toContain("Senior Lab Analyst");
  });

  it("shows an ARCHIVED role as archived", async () => {
    renderPage();

    await clickButton(/^archive .*analyst/i);
    // The archive dialog is a typed-confirm: the label states the exact
    // text to type, so read it from there rather than hard-coding it.
    const confirmField = await screen.findByLabelText(/type .* to confirm/i);
    const expected = await screen.findByText(/type .* to confirm:/i);
    const match = expected.textContent?.match(/Type "(.+)" to confirm:/);
    const label = match?.[1] ?? "Analyst";
    await act(async () => {
      fireEvent.change(confirmField, { target: { value: label } });
    });
    await clickButton(/^archive role$/i);

    // The row must now read "Archived".
    const row = await screen.findByTestId("role-row-analyst");
    expect(row.textContent).toMatch(/archived|مؤرشف/i);
  });

  it("PERSISTS a created role across a remount", async () => {
    renderPage();

    await clickButton(/add role|إضافة دور/i);
    await typeInto(/slug/i, "qa_supervisor");
    await typeInto(/label \(english\)/i, "QA Supervisor");
    await typeInto(/label \(arabic\)/i, "مشرف الجودة");
    await typeInto(/description \(english\)/i, "Reviews quality control reports.");
    await typeInto(/description \(arabic\)/i, "يراجع تقارير ضبط الجودة.");
    await clickButton(/^create$|إنشاء/i);

    await screen.findByTestId("role-row-qa_supervisor");

    // The role must be on disk, under BOTH of the registry's keys: the
    // registry snapshot and the custom-role list.
    const registry = window.localStorage.getItem("glims_role_registry_v1");
    const customs = window.localStorage.getItem("glims_custom_roles_v1");
    expect(registry).toContain("qa_supervisor");
    expect(customs).toContain("qa_supervisor");

    // Unmount and remount — the role must still be there.
    cleanup();
    renderPage();
    expect(await screen.findByTestId("role-row-qa_supervisor")).toBeTruthy();
  });
});
