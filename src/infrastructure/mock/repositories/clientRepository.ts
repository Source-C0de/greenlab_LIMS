/**
 * In-memory `ClientRepository` adapter.
 *
 * Implements `domain/client/ports.ts` over the `mockClients` fixture.
 *
 * THE ONE INTERESTING BIT: the seed data and the domain model disagree on a
 * field name. `infrastructure/mock/data/clients.ts` has been an untyped array
 * literal since before the ports existed, and it calls the industry sector
 * `type`. `domain/client/model.ts` calls it `sector`, and types it as a closed
 * `ClientSector` union rather than free text.
 *
 * Renaming the fixture in place would touch every consumer (10 files import
 * `mockClients` for dropdowns and joins), and the default-case problem would
 * remain: `type` is a string, so TypeScript cannot prove any given row's value
 * is a legal `ClientSector`. Mapping here solves both — the fixture stays put,
 * and the cast is confined to one function that is *validated* rather than
 * asserted. If a future fixture row carries a sector outside the union,
 * `toClient` falls back to "Other" instead of poisoning the type.
 *
 * Clients are read-only today (nothing mutates them), so this adapter needs no
 * copy-on-write store the way `sampleRepository.ts` does.
 */

import type {
  ClientRepository,
  ClientQuery,
  ClientDraft,
  ClientPatch,
} from "@/domain/client/ports";
import type { Result } from "@/domain/shared/result";
import { Ok, Err, notFound } from "@/domain/shared/result";
import { paginate } from "@/domain/shared/pagination";
import type { Page } from "@/domain/shared/pagination";
import type { Client, ClientSector } from "@/domain/client/model";

import { mockClients } from "@/infrastructure/mock/data/clients";

const KNOWN_SECTORS: readonly ClientSector[] = [
  "Food & Beverage",
  "Oil & Gas",
  "Cosmetics & Perfume",
  "Drugs",
  "Water Treatment",
  "Other",
];

function toSector(value: string): ClientSector {
  return (KNOWN_SECTORS as readonly string[]).includes(value)
    ? (value as ClientSector)
    : "Other";
}

/**
 * Shape of one row in the untyped `mockClients` fixture. Declared locally
 * rather than exported so the fixture stays free to change shape without
 * ripple — this is the adapter's translation boundary.
 */
interface ClientFixture {
  id: string;
  nameEn: string;
  nameAr: string;
  type: string;
  vatNo: string;
  email: string;
  phone: string;
  contactPhone?: string;
  contactPerson?: string;
  address: string;
  city: string;
  building?: string;
  area?: string;
  postalCode?: string;
  country?: string;
}

function toClient(row: ClientFixture): Client {
  return {
    id: row.id,
    nameEn: row.nameEn,
    nameAr: row.nameAr,
    sector: toSector(row.type),
    vatNo: row.vatNo,
    email: row.email,
    phone: row.phone,
    contactPhone: row.contactPhone,
    contactPerson: row.contactPerson,
    address: row.address,
    city: row.city,
    building: row.building,
    area: row.area,
    postalCode: row.postalCode,
    country: row.country,
  };
}

/** The whole fixture, normalised to the domain model once at module load. */
let store: Client[] = (mockClients as unknown as ClientFixture[]).map(toClient);

/**
 * Free-text search across the fields a client picker would match on: id, both
 * name spellings, VAT number, and city. Both languages are searched because the
 * search box is the same control in EN and AR mode.
 */
function matchesSearch(client: Client, needle: string): boolean {
  const hay = [
    client.id,
    client.nameEn,
    client.nameAr,
    client.vatNo,
    client.city,
    client.sector,
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(needle);
}

function filterClients(
  query: ClientQuery,
  source: readonly Client[] = store,
): Client[] {
  const needle = query.search?.trim().toLowerCase() ?? "";

  return source.filter((c) => {
    if (needle && !matchesSearch(c, needle)) return false;
    if (query.city && c.city !== query.city) return false;
    if (query.sector && c.sector !== query.sector) return false;
    return true;
  });
}

export const mockClientRepository: ClientRepository = {
  async list(query: ClientQuery = {}): Promise<Result<Page<Client>>> {
    return Ok(paginate(filterClients(query), query));
  },

  async get(id: string): Promise<Result<Client>> {
    const client = store.find((c) => c.id === id);
    if (!client) {
      return Err(notFound(`Client ${id} not found`));
    }
    return Ok(client);
  },

  async create(draft: ClientDraft): Promise<Result<Client>> {
    // The fixture is a frozen module-level array; the mock store keeps its own
    // copy so a created client shows up in the list without mutating the
    // shared fixture (which other tests read).
    //
    // The shape matches the HTTP adapter's `mapClient` exactly — the two
    // adapters must not disagree about what a client looks like.
    const created: Client = {
      id: `C${String(store.length + 1).padStart(3, "0")}`,
      nameEn: draft.name,
      nameAr: "",
      sector: "Other",
      vatNo: draft.vatNo ?? "",
      email: draft.contactEmail ?? "",
      phone: draft.contactPhone ?? "",
      ...(draft.contactPhone ? { contactPhone: draft.contactPhone } : {}),
      ...(draft.contactPerson ? { contactPerson: draft.contactPerson } : {}),
      address: draft.address ?? "",
      city: draft.city ?? "",
      ...(draft.building ? { building: draft.building } : {}),
      ...(draft.area ? { area: draft.area } : {}),
      ...(draft.postalCode ? { postalCode: draft.postalCode } : {}),
      ...(draft.country ? { country: draft.country } : {}),
    };
    store = [created, ...store];
    return Ok(created);
  },

  async update(id: string, patch: ClientPatch): Promise<Result<Client>> {
    const index = store.findIndex((c) => c.id === id);
    if (index === -1) {
      return Err(notFound(`Client ${id} not found`));
    }

    const current = store[index];
    // A field the patch does not mention is LEFT ALONE — the same
    // `exclude_unset` semantics the backend's PATCH applies. An explicit
    // `""` clears the value (the backend stores NULL for that); an omitted
    // key changes nothing.
    const updated: Client = {
      ...current,
      ...(patch.name !== undefined ? { nameEn: patch.name } : {}),
      ...(patch.contactEmail !== undefined
        ? { email: patch.contactEmail }
        : {}),
      ...(patch.contactPhone !== undefined
        ? {
            phone: patch.contactPhone,
            ...(patch.contactPhone
              ? { contactPhone: patch.contactPhone }
              : { contactPhone: undefined }),
          }
        : {}),
      ...(patch.contactPerson !== undefined
        ? {
            contactPerson: patch.contactPerson
              ? patch.contactPerson
              : undefined,
          }
        : {}),
      ...(patch.address !== undefined ? { address: patch.address } : {}),
      ...(patch.vatNo !== undefined ? { vatNo: patch.vatNo } : {}),
      ...(patch.city !== undefined ? { city: patch.city } : {}),
      ...(patch.building !== undefined
        ? {
            building: patch.building ? patch.building : undefined,
          }
        : {}),
      ...(patch.area !== undefined
        ? { area: patch.area ? patch.area : undefined }
        : {}),
      ...(patch.postalCode !== undefined
        ? {
            postalCode: patch.postalCode ? patch.postalCode : undefined,
          }
        : {}),
      ...(patch.country !== undefined
        ? { country: patch.country ? patch.country : undefined }
        : {}),
    };

    store = store.map((c, i) => (i === index ? updated : c));
    return Ok(updated);
  },
};