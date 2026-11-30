/**
 * Mock `ClientRepository` — the in-memory half of the client contract.
 *
 * The mock adapter is what runs when `VITE_USE_API` is off, which is the
 * DEFAULT. The HTTP adapter and the mock adapter must produce the SAME
 * domain shape for the same draft, or a screen behaves differently depending
 * on the data mode it happens to be in.
 *
 * The rules pinned here are the ones the HTTP adapter's `mapClient` follows:
 *
 *   - a REQUIRED field (`vatNo`, `city`) is `""` when the draft has no value,
 *     never `undefined` — an `undefined` in a required field renders as the
 *     literal string "undefined" in the customer block
 *   - an OPTIONAL field (`building`, `area`, `postalCode`, `country`) stays
 *     ABSENT when the draft has no value
 *   - "Mobile" is the draft's `contactPhone`; there is no separate `mobile`
 *     field on the client
 *
 * The store is module-level and mutable, so each test starts from a known
 * length rather than mutating the shared fixture.
 */

import { describe, expect, it } from "vitest";
import { mockClientRepository } from "@/infrastructure/mock/repositories/clientRepository";
import { mockClients } from "@/infrastructure/mock/data/clients";

const repo = mockClientRepository;

const FULL_CONTACT_BLOCK = {
  name: "Alkhuzama Medical Factory",
  contactEmail: "mulhamasfar@alkuzama.com",
  contactPhone: "+966502765853",
  contactPerson: "Molham Asfar",
  address: "Exit 7, Al Kharj Road, Riyadh 11432",
  vatNo: "300012345600003",
  building: "Exit 7",
  area: "Al Kharj Road",
  city: "Riyadh",
  postalCode: "11432",
  country: "Kingdom of Saudi Arabia",
};

describe("mock create — the contact block", () => {
  it("carries the drafted contact block through", async () => {
    const result = await repo.create(FULL_CONTACT_BLOCK);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const client = result.value;
    expect(client.nameEn).toBe("Alkhuzama Medical Factory");
    expect(client.email).toBe("mulhamasfar@alkuzama.com");
    // "Mobile" is the draft's `contactPhone` — there is no `mobile` field.
    expect(client.phone).toBe("+966502765853");
    expect(client.contactPhone).toBe("+966502765853");
    expect(client.contactPerson).toBe("Molham Asfar");
    expect(client.vatNo).toBe("300012345600003");
    expect(client.building).toBe("Exit 7");
    expect(client.area).toBe("Al Kharj Road");
    expect(client.city).toBe("Riyadh");
    expect(client.postalCode).toBe("11432");
    expect(client.country).toBe("Kingdom of Saudi Arabia");
  });

  it("defaults the required contact-block fields to empty strings", async () => {
    const result = await repo.create({ name: "Bio Compost" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const client = result.value;
    // Required in the domain model — never undefined.
    expect(client.vatNo).toBe("");
    expect(client.city).toBe("");
    expect(client.email).toBe("");
    expect(client.phone).toBe("");
    expect(client.address).toBe("");
  });

  it("leaves the optional contact-block fields absent", async () => {
    const result = await repo.create({ name: "Bio Compost" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const client = result.value;
    expect(client.building).toBeUndefined();
    expect(client.area).toBeUndefined();
    expect(client.postalCode).toBeUndefined();
    expect(client.country).toBeUndefined();
    expect(client.contactPhone).toBeUndefined();
    expect(client.contactPerson).toBeUndefined();
  });

  it("defaults the two columns the backend still does not have", async () => {
    const result = await repo.create({ name: "Bio Compost" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // No Arabic name column, no sector column on the backend.
    expect(result.value.nameAr).toBe("");
    expect(result.value.sector).toBe("Other");
  });
});

describe("mock create — the store", () => {
  it("adds the created client to the list", async () => {
    const before = await repo.list({ limit: 200 });
    expect(before.ok).toBe(true);
    if (!before.ok) return;
    const countBefore = before.value.total;

    const created = await repo.create({ name: "Brand New Co" });
    expect(created.ok).toBe(true);

    const after = await repo.list({ limit: 200 });
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect(after.value.total).toBe(countBefore + 1);
    expect(after.value.items.some((c) => c.nameEn === "Brand New Co")).toBe(true);
  });

  it("does not mutate the shared fixture", async () => {
    const before = mockClients.length;
    await repo.create({ name: "Fixture Probe Co" });
    expect(mockClients.length).toBe(before);
    expect(
      mockClients.some((c) => c.nameEn === "Fixture Probe Co"),
    ).toBe(false);
  });
});
