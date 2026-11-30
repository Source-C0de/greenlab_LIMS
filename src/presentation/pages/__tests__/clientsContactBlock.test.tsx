/**
 * @vitest-environment jsdom
 *
 * The clients page — the "Add client" dialog and the "Manage client" sheet
 * must show the full client contact block, in both languages.
 *
 * ── What is pinned here ──────────────────────────────────────────────────
 *
 * The user asked for eight fields in the client information block:
 *
 *     Mobile · Building · Address · City · Area · Post code · Country · VAT Ref.
 *
 * Two of them were ALREADY collectable before this change and are pinned so
 * they are not accidentally dropped:
 *
 *   - **Mobile** — the form's "Phone" input, relabelled "Mobile". The
 *     backend stores it in the existing `clients.contact_phone` column.
 *   - **Address** — the form's existing address input.
 *
 * The other six (Building, City, Area, Post code, Country, VAT Ref.) are new
 * inputs in the "Client Information" block.
 *
 * The label wording is pinned verbatim because it is shared with the printed
 * quotation's customer block (`QuotationPreview.tsx`) and the quotation
 * client's picker (`ClientPicker.tsx`) — a client must not see "VAT number"
 * on one screen and "VAT Ref." on another.
 *
 * The submit test is the one that matters most: a label that renders but a
 * value that never reaches the port would give a client a form that LOOKS
 * complete and silently drops everything they typed.
 *
 * These tests never touch `localStorage` — the known jsdom/Node
 * `localStorage` failure is avoided by not going near it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";

import ClientsList from "@/presentation/pages/clients";
import { AppProvider, useAppContext } from "@/presentation/providers/AppContext";
import { container } from "@/infrastructure/di/container";
import { clientsLabels } from "@/shared/i18n/domains/clients/clients.en";
import { clientsLabelsAr } from "@/shared/i18n/domains/clients/clients.ar";
import type { Client } from "@/domain/client/model";
import type { ClientDraft } from "@/domain/client/ports";
import { Ok } from "@/domain/shared/result";

const SAMPLE_CLIENT: Client = {
  id: "C001",
  nameEn: "Al-Marai Company",
  nameAr: "شركة المراعي",
  sector: "Food & Beverage",
  vatNo: "300001234500003",
  email: "lab@almarai.com",
  phone: "+966-11-470-0000",
  contactPhone: "+966 53 502 2301",
  contactPerson: "Eng. Abdullah Al-Otaibi",
  address: "Exit 7, Al Kharj Road, Riyadh 11432",
  city: "Riyadh",
  building: "Exit 7",
  area: "Al Kharj Road",
  postalCode: "11432",
  country: "Kingdom of Saudi Arabia",
};

/** The drafts the stubbed `create` port received, in order. */
let createdDrafts: ClientDraft[] = [];

/** Swap the clients port for one that serves a single fixed row. */
function stubClients() {
  (container as { clients: typeof container.clients }).clients = {
    ...container.clients,
    list: async () =>
      Ok({
        items: [SAMPLE_CLIENT],
        total: 1,
        limit: 200,
        offset: 0,
      }),
    get: async () => Ok(SAMPLE_CLIENT),
    create: async (draft: ClientDraft) => {
      createdDrafts.push(draft);
      return Ok(SAMPLE_CLIENT);
    },
  };
}

function renderPage() {
  return render(
    <AppProvider>
      <ClientsList />
    </AppProvider>,
  );
}

/** Open the "Add client" dialog and return the dialog element. */
async function openAddDialog() {
  const trigger = await screen.findByRole("button", {
    name: clientsLabels.addClient,
  });
  fireEvent.click(trigger);
  return screen.findByRole("dialog");
}

describe("clients page — the add-client dialog", () => {
  let originalClients: typeof container.clients;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalClients = container.clients;
    createdDrafts = [];
    stubClients();
  });

  afterEach(() => {
    (container as { clients: typeof container.clients }).clients = originalClients;
    cleanup();
    vi.unstubAllEnvs();
  });

  it("shows all eight contact-block labels in English", async () => {
    renderPage();
    const dialog = await openAddDialog();

    for (const label of [
      clientsLabels.mobile,
      clientsLabels.building,
      clientsLabels.address,
      clientsLabels.city,
      clientsLabels.area,
      clientsLabels.postalCode,
      clientsLabels.country,
      clientsLabels.vatNo,
    ]) {
      expect(dialog.textContent).toContain(label);
    }
  });

  it("shows the client-information block heading", async () => {
    renderPage();
    const dialog = await openAddDialog();
    expect(dialog.textContent).toContain(clientsLabels.contactBlockHeading);
  });

  it("labels the mobile input as Mobile, not Phone", async () => {
    renderPage();
    const dialog = await openAddDialog();

    // The backend stores the mobile number in `contact_phone`; the form's
    // label must say so.
    expect(dialog.textContent).toContain(clientsLabels.mobile);
    // The old "Phone" label must be gone — the field IS the mobile number.
    expect(dialog.textContent).not.toContain("Phone");
  });

  it("collects the six new contact-block inputs", async () => {
    renderPage();
    const dialog = await openAddDialog();

    // Each of the six new fields has an input the form can read.
    for (const id of [
      "vatNo",
      "building",
      "city",
      "area",
      "postalCode",
      "country",
    ]) {
      const input = dialog.querySelector(`#${id}`);
      expect(input, `missing input #${id}`).toBeTruthy();
    }
  });

  it("submits the contact block to the port", async () => {
    renderPage();
    const dialog = await openAddDialog();

    const set = (id: string, value: string) => {
      const input = dialog.querySelector(`#${id}`);
      if (!input) throw new Error(`missing input #${id}`);
      fireEvent.change(input, { target: { value } });
    };

    // The five REQUIRED fields — the form refuses to submit without them.
    set("name", "Alkhuzama Medical Factory");
    set("contactPerson", "Molham Asfar");
    set("email", "mulhamasfar@alkuzama.com");
    set("phone", "+966502765853");
    set("address", "Exit 7, Al Kharj Road, Riyadh 11432");

    // The six contact-block fields.
    set("vatNo", "300012345600003");
    set("building", "Exit 7");
    set("city", "Riyadh");
    set("area", "Al Kharj Road");
    set("postalCode", "11432");
    set("country", "Kingdom of Saudi Arabia");

    fireEvent.click(
      screen.getByRole("button", { name: clientsLabels.createClient }),
    );

    await waitFor(() => {
      expect(createdDrafts).toHaveLength(1);
    });

    const draft = createdDrafts[0];
    expect(draft.vatNo).toBe("300012345600003");
    expect(draft.building).toBe("Exit 7");
    expect(draft.city).toBe("Riyadh");
    expect(draft.area).toBe("Al Kharj Road");
    expect(draft.postalCode).toBe("11432");
    expect(draft.country).toBe("Kingdom of Saudi Arabia");
    // "Mobile" rides on `contactPhone` — there is no `mobile` field.
    expect(draft.contactPhone).toBe("+966502765853");
  });

  it("omits the contact-block fields the user left blank", async () => {
    renderPage();
    const dialog = await openAddDialog();

    const set = (id: string, value: string) => {
      const input = dialog.querySelector(`#${id}`);
      if (!input) throw new Error(`missing input #${id}`);
      fireEvent.change(input, { target: { value } });
    };

    set("name", "Bio Compost");
    set("contactPerson", "Molham Asfar");
    set("email", "mulhamasfar@alkuzama.com");
    set("phone", "+966502765853");
    set("address", "Riyadh, KSA");

    fireEvent.click(
      screen.getByRole("button", { name: clientsLabels.createClient }),
    );

    await waitFor(() => {
      expect(createdDrafts).toHaveLength(1);
    });

    // Blanks are omitted so the backend stores NULL rather than "".
    const draft = createdDrafts[0];
    expect(draft.vatNo).toBeUndefined();
    expect(draft.building).toBeUndefined();
    expect(draft.city).toBeUndefined();
    expect(draft.area).toBeUndefined();
    expect(draft.postalCode).toBeUndefined();
    expect(draft.country).toBeUndefined();
  });
});

describe("clients page — the manage-client sheet", () => {
  let originalClients: typeof container.clients;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalClients = container.clients;
    createdDrafts = [];
    stubClients();
  });

  afterEach(() => {
    (container as { clients: typeof container.clients }).clients = originalClients;
    cleanup();
    vi.unstubAllEnvs();
  });

  it("shows the contact block values in the sheet", async () => {
    renderPage();

    const manage = await screen.findByRole("button", {
      name: clientsLabels.manage,
    });
    fireEvent.click(manage);

    const vat = await screen.findByText("300001234500003");
    const sheet = vat.closest("div[class*='space-y']") ?? vat.parentElement;
    const text = sheet?.textContent ?? "";

    expect(text).toContain("300001234500003"); // VAT Ref.
    expect(text).toContain("Exit 7"); // Building
    expect(text).toContain("Riyadh"); // City
    expect(text).toContain("Al Kharj Road"); // Area
    expect(text).toContain("11432"); // Post code
    expect(text).toContain("Kingdom of Saudi Arabia"); // Country
  });

  it("labels the mobile row as Mobile", async () => {
    renderPage();

    const manage = await screen.findByRole("button", {
      name: clientsLabels.manage,
    });
    fireEvent.click(manage);

    await waitFor(() => {
      expect(screen.getAllByText(clientsLabels.mobile).length).toBeGreaterThan(0);
    });
  });
});

describe("clients page — the Arabic labels", () => {
  let originalClients: typeof container.clients;

  beforeEach(() => {
    vi.stubEnv("VITE_USE_API", "false");
    originalClients = container.clients;
    createdDrafts = [];
    stubClients();
  });

  afterEach(() => {
    (container as { clients: typeof container.clients }).clients = originalClients;
    cleanup();
    vi.unstubAllEnvs();
  });

  it("shows all eight contact-block labels in Arabic", async () => {
    render(
      <AppProvider>
        <ArabicClientsList />
      </AppProvider>,
    );

    const trigger = await screen.findByRole("button", {
      name: clientsLabelsAr.addClient,
    });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog");

    for (const label of [
      clientsLabelsAr.mobile,
      clientsLabelsAr.building,
      clientsLabelsAr.address,
      clientsLabelsAr.city,
      clientsLabelsAr.area,
      clientsLabelsAr.postalCode,
      clientsLabelsAr.country,
      clientsLabelsAr.vatNo,
    ]) {
      expect(dialog.textContent).toContain(label);
    }
  });
});

/**
 * A wrapper that flips the app language to Arabic before rendering the
 * page. `AppProvider` owns the language state, so the switch has to happen
 * from inside the tree.
 */
function ArabicClientsList() {
  const { language, setLanguage } = useAppContext();
  useEffect(() => {
    if (language !== "ar") setLanguage("ar");
  }, [language, setLanguage]);
  return <ClientsList />;
}
