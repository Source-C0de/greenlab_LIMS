/**
 * HTTP `SampleReceivingRepository` adapter.
 *
 * Implements the port declared in `domain/sample/ports.ts` against the
 * backend's `/api/v1/samples` surface.
 *
 * WHY A SEPARATE ADAPTER: the lab workflow's `SampleRepository` needs
 * `tests[]`, `assignedAnalyst` and a `update()` that writes the test list
 * back — none of which the backend's `samples` table carries. The receiving
 * desk only needs the reception fields, so it gets its own narrow port and
 * its own adapter over the same table.
 *
 * THE MAPPINGS THAT MATTER:
 *   - the wire's `code` (`FD-2026-0001`) becomes the domain's `id`. The
 *     number IS the identity the receptionist sees.
 *   - the dates are real dates (`YYYY-MM-DD`) or absent. The form uses
 *     `<input type="date">`, so there is no free-text "NA" left to map —
 *     but legacy rows may still carry the literal "NA", so the READ path
 *     still normalises it to "" (see `dateToDomain`).
 *   - `clientName` is NOT resolved here — the adapter has no clients
 *     dependency, and the page already has the client list loaded.
 *
 * ## THE FREE-TEXT SEARCH IS NOT SUPPORTED
 *
 * `GET /samples` has no `q` / `search` parameter — the backend filters by
 * `client_id`, `status`, `sample_type_id` and the date range, and nothing
 * else. So `query.search` is deliberately NOT forwarded here: the mock
 * adapter honours it, this one cannot, and forwarding an unknown parameter
 * would be rejected by FastAPI.
 *
 * A page that needs a text filter must narrow the rows it already holds.
 * (The reception desk's search box is the trap: it passes `search` to the
 * mock adapter, so the box looks live in API mode and silently matches
 * everything. Do not "fix" that by adding a parameter the backend rejects.)
 */

import type {
  ReceivingSample,
  SampleReceivingQuery,
  SampleReceivingRepository,
} from "@/domain/sample/ports";
import type { SamplePriority } from "@/domain/sample/model";
import { Err, Ok, notFound, validationFailed } from "@/domain/shared/result";
import type { RepositoryError, Result, ValidationIssue } from "@/domain/shared/result";
import type { Page } from "@/domain/shared/pagination";

import { ApiError } from "@/infrastructure/api/api";
import { extractValidationIssues, getApiErrorCode } from "@/infrastructure/api/response";
import {
  createSample,
  getSample,
  listSamples,
  updateSample,
  type SampleWire,
} from "@/infrastructure/api/clients/samplesApi";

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
export function toRepositoryError(err: unknown): RepositoryError {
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

/** The literal "NA" legacy rows may still carry. */
const NA_DATE = "NA";

/**
 * A wire date → the domain's date string.
 *
 * The literal "NA" is normalised to "" so a legacy row does not render "NA"
 * in a `<input type="date">` — the browser would reject it and blank the
 * field. The form now sends real dates, so this only matters on the read
 * path for rows written before the change.
 */
function dateToDomain(value: string | null): string {
  if (!value) return "";
  return value === NA_DATE ? "" : value;
}

/** The domain's date string → the wire's date (or null when absent). */
function dateToWire(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed === NA_DATE) return null;
  return trimmed;
}

function mapSample(wire: SampleWire): ReceivingSample {
  return {
    // The organised number IS the id the receptionist sees.
    id: wire.code,
    clientId: wire.client_id,
    clientName: "",
    sampleTypeId: wire.sample_type_id,
    sampleTypeName: wire.sample_type_name ?? "",
    referenceNo: wire.reference_no ?? "",
    productName: wire.product_name ?? "",
    productQty: wire.product_qty ?? "",
    storageCondition: wire.storage_condition ?? "",
    batchNo: wire.batch_no ?? "",
    mfgDate: dateToDomain(wire.mfg_date),
    expiryDate: dateToDomain(wire.expiry_date),
    priority: (wire.priority ?? "Normal") as SamplePriority,
    description: wire.description ?? "",
    receivedDate: wire.received_at,
    status: wire.status,
  };
}

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

export const httpSampleReceivingRepository: SampleReceivingRepository = {
  async list(
    query: SampleReceivingQuery = {},
  ): Promise<Result<Page<ReceivingSample>>> {
    try {
      const { items, pagination } = await listSamples({
        ...(query.clientId ? { client_id: query.clientId } : {}),
        ...(query.status ? { status: query.status as never } : {}),
        ...(query.sampleTypeId ? { sample_type_id: query.sampleTypeId } : {}),
        ...(query.fromDate ? { date_from: query.fromDate } : {}),
        ...(query.toDate ? { date_to: query.toDate } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
        ...(query.offset !== undefined ? { offset: query.offset } : {}),
      });
      return Ok({
        items: items.map(mapSample),
        total: pagination.total,
        limit: pagination.limit,
        offset: pagination.offset,
      });
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async get(id: string): Promise<Result<ReceivingSample>> {
    try {
      return Ok(mapSample(await getSample(id)));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async create(
    input: Omit<ReceivingSample, "id" | "status" | "receivedDate">,
  ): Promise<Result<{ id: string }>> {
    try {
      const wire = await createSample({
        sample_type_id: input.sampleTypeId,
        client_id: input.clientId,
        reference_no: input.referenceNo,
        product_name: input.productName,
        product_qty: input.productQty,
        storage_condition: input.storageCondition,
        batch_no: input.batchNo,
        mfg_date: dateToWire(input.mfgDate),
        expiry_date: dateToWire(input.expiryDate),
        priority: input.priority,
        description: input.description ?? "",
      });
      return Ok({ id: wire.code });
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async update(
    id: string,
    patch: Partial<ReceivingSample>,
  ): Promise<Result<ReceivingSample>> {
    try {
      const wire = await updateSample(id, {
        ...(patch.sampleTypeId !== undefined
          ? { sample_type_id: patch.sampleTypeId }
          : {}),
        ...(patch.referenceNo !== undefined
          ? { reference_no: patch.referenceNo }
          : {}),
        ...(patch.productName !== undefined
          ? { product_name: patch.productName }
          : {}),
        ...(patch.productQty !== undefined
          ? { product_qty: patch.productQty }
          : {}),
        ...(patch.storageCondition !== undefined
          ? { storage_condition: patch.storageCondition }
          : {}),
        ...(patch.batchNo !== undefined ? { batch_no: patch.batchNo } : {}),
        ...(patch.mfgDate !== undefined
          ? { mfg_date: dateToWire(patch.mfgDate) }
          : {}),
        ...(patch.expiryDate !== undefined
          ? { expiry_date: dateToWire(patch.expiryDate) }
          : {}),
        ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
        ...(patch.description !== undefined
          ? { description: patch.description }
          : {}),
      });
      return Ok(mapSample(wire));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },
};
