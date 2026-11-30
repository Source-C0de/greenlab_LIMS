/**
 * HTTP `ClientRepository` adapter.
 *
 * Implements the port declared in `domain/client/ports.ts` against the
 * backend's `/api/v1/clients` surface.
 *
 * WHY THIS ADAPTER RETURNS `Result` WHILE `authSession.ts` THROWS: the port
 * demands `Promise<Result<...>>`, and the domain's `Result` type is the whole
 * point of it — a caller cannot forget to handle the failure branch. A
 * repository's failures are ordinary operational outcomes (not found,
 * conflict, network down) that the caller is expected to render, not to
 * catch.
 *
 * The `ApiError` → `RepositoryError` mapping lives here, in the adapter, so
 * the domain never learns about HTTP status codes.
 *
 * THE MAPPINGS THAT MATTER:
 *   - `id` is the client's UUID. The mock fixture's ids are `"C001"`-style
 *     short codes, so the two adapters do NOT agree on the shape of a client
 *     identifier. Anything that joins a sample to a client by id must work
 *     with whichever adapter the DI container selected.
 *   - the backend has no Arabic name column, so `nameAr` maps to `""`.
 *   - the backend has no sector column, so `sector` maps to `"Other"` — the
 *     same fallback the mock adapter's `toSector()` uses for a value outside
 *     the closed union.
 *
 * THE CONTACT BLOCK IS REAL DATA NOW. The `clients` table grew the six
 * client-information columns (vat_no, building, area, city, postal_code,
 * country), so they map straight across. `vatNo` and `city` are REQUIRED in
 * the domain model, so a NULL becomes `""` rather than `undefined` — a
 * required field that is `undefined` renders as the literal string
 * "undefined" in the customer block. The four optional ones stay
 * `undefined` when absent, matching the existing `contactPhone` /
 * `contactPerson` treatment.
 */

import type { ClientQuery, ClientRepository, ClientDraft, ClientPatch } from "@/domain/client/ports";
import type { Client, ClientSector } from "@/domain/client/model";
import { Err, Ok, notFound, validationFailed } from "@/domain/shared/result";
import type { RepositoryError, Result, ValidationIssue } from "@/domain/shared/result";
import type { Page } from "@/domain/shared/pagination";

import { ApiError } from "@/infrastructure/api/api";
import { extractValidationIssues, getApiErrorCode } from "@/infrastructure/api/response";
import {
  createClient,
  getClient,
  listClients,
  updateClient,
  type ClientWire,
} from "@/infrastructure/api/clients/clientsApi";

// ---------------------------------------------------------------------------
// Error mapping
// ---------------------------------------------------------------------------

/**
 * Map an HTTP failure onto the domain's coarse error vocabulary.
 *
 * The domain has seven codes and the backend has more; the mapping is
 * deliberately lossy because the domain only needs to know whether the
 * caller should retry, ask the user to fix something, or give up.
 */
function toRepositoryError(err: unknown): RepositoryError {
  if (err instanceof ApiError) {
    const code = getApiErrorCode(err);
    switch (err.status) {
      case 404:
        return notFound(err.message);
      case 400:
      case 422:
        return validationFailed(err.message, validationIssues(err));
      case 401:
        return { code: "unauthorized", message: err.message };
      case 403:
        return { code: "forbidden", message: err.message };
      case 409:
        return { code: "conflict", message: err.message };
      default:
        break;
    }
    if (code === "conflict") {
      return { code: "conflict", message: err.message };
    }
    if (err.status >= 500) {
      return { code: "network", message: err.message };
    }
    return { code: "unknown", message: err.message };
  }
  return {
    code: "network",
    message:
      err instanceof Error ? err.message : "Unexpected error talking to the API.",
  };
}

/**
 * Convert FastAPI's validation-issue list into the DOMAIN's issue shape.
 *
 * The API's `ValidationIssue` is `{ loc, msg, type }`; the domain's is
 * `{ field, message }`. The conversion happens here so the domain never
 * learns about HTTP field paths.
 */
function validationIssues(err: ApiError): ValidationIssue[] {
  return extractValidationIssues(err.body).map((issue) => ({
    field: issue.loc?.join(".") ?? "field",
    message: issue.msg ?? "invalid",
  }));
}

// ---------------------------------------------------------------------------
// Wire → domain mapping
// ---------------------------------------------------------------------------

/**
 * The closed `ClientSector` union, and the fallback for a value outside it.
 *
 * The backend has no sector column at all, so every client maps to
 * `"Other"` — but the fallback is declared here (rather than hard-coded at
 * the call site) so that when the column lands, the mapping has one place to
 * change.
 */
const KNOWN_SECTORS: readonly ClientSector[] = [
  "Food & Beverage",
  "Oil & Gas",
  "Cosmetics & Perfume",
  "Drugs",
  "Water Treatment",
  "Other",
];

function toSector(value: string | null | undefined): ClientSector {
  if (!value) return "Other";
  return (KNOWN_SECTORS as readonly string[]).includes(value)
    ? (value as ClientSector)
    : "Other";
}

function mapClient(wire: ClientWire): Client {
  return {
    // The wire `id` is the client's UUID.
    id: wire.id,
    nameEn: wire.name,
    // The backend has no Arabic name column.
    nameAr: "",
    // The backend has no sector column.
    sector: toSector(undefined),
    // Required in the domain model, so a NULL becomes "" — never undefined.
    vatNo: wire.vat_no ?? "",
    email: wire.contact_email ?? "",
    phone: wire.contact_phone ?? "",
    ...(wire.contact_phone ? { contactPhone: wire.contact_phone } : {}),
    ...(wire.contact_person ? { contactPerson: wire.contact_person } : {}),
    address: wire.address ?? "",
    // Required in the domain model, so a NULL becomes "" — never undefined.
    city: wire.city ?? "",
    ...(wire.building ? { building: wire.building } : {}),
    ...(wire.area ? { area: wire.area } : {}),
    ...(wire.postal_code ? { postalCode: wire.postal_code } : {}),
    ...(wire.country ? { country: wire.country } : {}),
  };
}

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

export const httpClientRepository: ClientRepository = {
  async list(query: ClientQuery = {}): Promise<Result<Page<Client>>> {
    try {
      const { items, pagination } = await listClients({
        ...(query.search ? { search: query.search } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
        ...(query.offset !== undefined ? { offset: query.offset } : {}),
      });
      return Ok({
        items: items.map(mapClient),
        total: pagination.total,
        limit: pagination.limit,
        offset: pagination.offset,
      });
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async get(id: string): Promise<Result<Client>> {
    try {
      return Ok(mapClient(await getClient(id)));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async create(draft: ClientDraft): Promise<Result<Client>> {
    try {
      const wire = await createClient({
        name: draft.name,
        ...(draft.contactEmail ? { contact_email: draft.contactEmail } : {}),
        ...(draft.contactPhone ? { contact_phone: draft.contactPhone } : {}),
        ...(draft.contactPerson ? { contact_person: draft.contactPerson } : {}),
        ...(draft.address ? { address: draft.address } : {}),
        ...(draft.code ? { code: draft.code } : {}),
        ...(draft.vatNo ? { vat_no: draft.vatNo } : {}),
        ...(draft.building ? { building: draft.building } : {}),
        ...(draft.area ? { area: draft.area } : {}),
        ...(draft.city ? { city: draft.city } : {}),
        ...(draft.postalCode ? { postal_code: draft.postalCode } : {}),
        ...(draft.country ? { country: draft.country } : {}),
      });
      return Ok(mapClient(wire));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async update(id: string, patch: ClientPatch): Promise<Result<Client>> {
    try {
      const wire = await updateClient(id, {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.contactEmail !== undefined
          ? { contact_email: patch.contactEmail }
          : {}),
        ...(patch.contactPhone !== undefined
          ? { contact_phone: patch.contactPhone }
          : {}),
        ...(patch.contactPerson !== undefined
          ? { contact_person: patch.contactPerson }
          : {}),
        ...(patch.address !== undefined ? { address: patch.address } : {}),
        ...(patch.code !== undefined ? { code: patch.code } : {}),
        ...(patch.vatNo !== undefined ? { vat_no: patch.vatNo } : {}),
        ...(patch.building !== undefined ? { building: patch.building } : {}),
        ...(patch.area !== undefined ? { area: patch.area } : {}),
        ...(patch.city !== undefined ? { city: patch.city } : {}),
        ...(patch.postalCode !== undefined
          ? { postal_code: patch.postalCode }
          : {}),
        ...(patch.country !== undefined ? { country: patch.country } : {}),
      });
      return Ok(mapClient(wire));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },
};
