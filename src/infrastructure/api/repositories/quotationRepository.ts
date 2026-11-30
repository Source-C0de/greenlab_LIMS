/**
 * HTTP `QuotationRepository` adapter.
 *
 * Implements the port declared in `domain/quotation/ports.ts` against the
 * backend's `/api/v1/quotations` surface.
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
 *   - the wire's `code` / `draft_code` become the domain's `id` /
 *     `draftNumber`. The UUID never crosses the wire.
 *   - the `Numeric` columns arrive as STRINGS (`"12.50"`), so they are
 *     parsed here into numbers.
 *   - the wire's snake_case status is the domain's status unchanged — the
 *     domain model already uses the lowercase vocabulary.
 */

import type {
  CreateQuotationInput,
  QuotationQuery,
  QuotationRepository,
} from "@/domain/quotation/ports";
import type {
  Quotation,
  QuotationClientSnapshot,
  QuotationLineItem,
  QuotationStatus,
} from "@/domain/quotation/model";
import { Err, Ok, conflict, notFound, validationFailed } from "@/domain/shared/result";
import type { RepositoryError, Result, ValidationIssue } from "@/domain/shared/result";
import type { Page } from "@/domain/shared/pagination";

import { ApiError } from "@/infrastructure/api/api";
import { extractValidationIssues, getApiErrorCode } from "@/infrastructure/api/response";
import {
  approveQuotation,
  createQuotationDraft,
  deleteQuotation,
  getQuotation,
  issueQuotation,
  listQuotations,
  reissueQuotation,
  rejectQuotation,
  updateQuotation,
  type QuotationClientSnapshotCreateWire,
  type QuotationLineItemCreateWire,
  type QuotationLineItemWire,
  type QuotationWire,
} from "@/infrastructure/api/clients/quotationsApi";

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
        // A duplicate number is the expected conflict here.
        return conflict(err.message);
      default:
        break;
    }
    if (code === "conflict") {
      return conflict(err.message);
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
 * Parse a `Numeric` wire value into a number.
 *
 * The backend sends these as STRINGS (`"12.50"`), because Pydantic renders
 * a `Decimal` inside a model as a string rather than a float. An empty
 * string and a non-numeric value both become 0 rather than `NaN`-poisoning
 * the totals.
 */
function parseNumeric(value: string | null | undefined): number {
  if (value === null || value === undefined || value === "") return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** The backend's `Numeric` columns are strings on the wire. */
function numericToWire(
  value: string | number | null | undefined,
): string | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  return String(value);
}

function mapLineItem(wire: QuotationLineItemWire): QuotationLineItem {
  return {
    id: wire.id,
    source: wire.source,
    specificationId: wire.specification_id,
    name: wire.name,
    ...(wire.spec_code ? { specCode: wire.spec_code } : {}),
    ...(wire.product_name ? { productName: wire.product_name } : {}),
    ...(wire.description ? { description: wire.description } : {}),
    quantity: parseNumeric(wire.quantity),
    unitPrice: parseNumeric(wire.unit_price),
    lineTotal: parseNumeric(wire.line_total),
  };
}

function mapSnapshot(
  wire: QuotationWire["client_snapshot"],
): QuotationClientSnapshot {
  if (!wire) return { nameEn: "" };
  return {
    nameEn: wire.name_en,
    ...(wire.name_ar ? { nameAr: wire.name_ar } : {}),
    ...(wire.vat_no ? { vatNo: wire.vat_no } : {}),
    ...(wire.address ? { address: wire.address } : {}),
    ...(wire.city ? { city: wire.city } : {}),
    ...(wire.mobile ? { mobile: wire.mobile } : {}),
    ...(wire.building ? { building: wire.building } : {}),
    ...(wire.area ? { area: wire.area } : {}),
    ...(wire.postal_code ? { postalCode: wire.postal_code } : {}),
    ...(wire.country ? { country: wire.country } : {}),
    ...(wire.contact_person ? { contactPerson: wire.contact_person } : {}),
    ...(wire.email ? { email: wire.email } : {}),
    ...(wire.phone ? { phone: wire.phone } : {}),
  };
}

function mapQuotation(wire: QuotationWire): Quotation {
  return {
    // The ISSUED number is the domain's `id`; the DRAFT number is the
    // domain's `draftNumber`. Exactly one of the two is set at a time, so
    // `id ?? draftNumber` is always the number the reader should see.
    ...(wire.code ? { id: wire.code } : {}),
    ...(wire.draft_code ? { draftNumber: wire.draft_code } : {}),
    clientId: wire.client_id ?? "",
    clientSnapshot: mapSnapshot(wire.client_snapshot),
    ...(wire.work_order_id ? { workOrderId: wire.work_order_id } : {}),
    lineItems: wire.line_items.map(mapLineItem),
    subtotal: parseNumeric(wire.subtotal),
    discountType: wire.discount_type,
    discountValue: parseNumeric(wire.discount_value),
    discountAmount: parseNumeric(wire.discount_amount),
    vatRate: parseNumeric(wire.vat_rate),
    vatAmount: parseNumeric(wire.vat_amount),
    total: parseNumeric(wire.total),
    ...(wire.subject ? { subject: wire.subject } : {}),
    ...(wire.notes ? { notes: wire.notes } : {}),
    ...(wire.terms ? { terms: wire.terms } : {}),
    ...(wire.payment_terms ? { paymentTerms: wire.payment_terms } : {}),
    ...(wire.client_requirements?.length
      ? { clientRequirements: [...wire.client_requirements] }
      : {}),
    status: wire.status as QuotationStatus,
    issueDate: wire.issue_date ?? "",
    validUntil: wire.valid_until ?? "",
    createdAt: wire.created_at,
    updatedAt: wire.updated_at,
    createdBy: wire.created_by,
    ...(wire.approved_by ? { approvedBy: wire.approved_by } : {}),
    ...(wire.approved_at ? { approvedAt: wire.approved_at } : {}),
    ...(wire.rejected_by ? { rejectedBy: wire.rejected_by } : {}),
    ...(wire.rejected_at ? { rejectedAt: wire.rejected_at } : {}),
    ...(wire.rejection_reason
      ? { rejectionReason: wire.rejection_reason }
      : {}),
    ...(wire.reissued_from ? { reissuedFrom: wire.reissued_from } : {}),
  };
}

// ---------------------------------------------------------------------------
// Domain → wire mapping
// ---------------------------------------------------------------------------

function snapshotToWire(
  snapshot: QuotationClientSnapshot,
): QuotationClientSnapshotCreateWire {
  return {
    name_en: snapshot.nameEn,
    name_ar: snapshot.nameAr ?? null,
    vat_no: snapshot.vatNo ?? null,
    address: snapshot.address ?? null,
    city: snapshot.city ?? null,
    mobile: snapshot.mobile ?? null,
    building: snapshot.building ?? null,
    area: snapshot.area ?? null,
    postal_code: snapshot.postalCode ?? null,
    country: snapshot.country ?? null,
    contact_person: snapshot.contactPerson ?? null,
    email: snapshot.email ?? null,
    phone: snapshot.phone ?? null,
  };
}

function lineItemToWire(
  item: QuotationLineItem,
): QuotationLineItemCreateWire {
  return {
    source: item.source,
    specification_id: item.specificationId,
    name: item.name,
    spec_code: item.specCode ?? null,
    product_name: item.productName ?? null,
    description: item.description ?? null,
    quantity: numericToWire(item.quantity),
    unit_price: numericToWire(item.unitPrice),
    line_total: numericToWire(item.lineTotal),
  };
}

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

export const httpQuotationRepository: QuotationRepository = {
  async list(query: QuotationQuery = {}): Promise<Result<Page<Quotation>>> {
    try {
      const { items, pagination } = await listQuotations({
        ...(query.search ? { search: query.search } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.clientId ? { client_id: query.clientId } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
        ...(query.offset !== undefined ? { offset: query.offset } : {}),
      });
      return Ok({
        items: items.map(mapQuotation),
        total: pagination.total,
        limit: pagination.limit,
        offset: pagination.offset,
      });
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async get(id: string): Promise<Result<Quotation>> {
    try {
      return Ok(mapQuotation(await getQuotation(id)));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async create(
    input: CreateQuotationInput,
  ): Promise<Result<Quotation>> {
    try {
      const wire = await createQuotationDraft({
        client_id: input.clientId ?? null,
        work_order_id: input.workOrderId ?? null,
        subject: input.subject ?? null,
        notes: input.notes ?? null,
        terms: input.terms ?? null,
        payment_terms: input.paymentTerms ?? null,
        client_requirements:
          input.clientRequirements && input.clientRequirements.length
            ? [...input.clientRequirements]
            : null,
        discount_type: input.discountType ?? "percent",
        ...(input.discountValue !== undefined
          ? { discount_value: numericToWire(input.discountValue) }
          : {}),
        ...(input.vatRate !== undefined
          ? { vat_rate: numericToWire(input.vatRate) }
          : {}),
        issue_date: input.issueDate ?? null,
        valid_until: input.validUntil ?? null,
        approved_by: input.approvedBy ?? null,
        ...(input.clientSnapshot
          ? { client_snapshot: snapshotToWire(input.clientSnapshot) }
          : {}),
        line_items: (input.lineItems ?? []).map(lineItemToWire),
      });
      return Ok(mapQuotation(wire));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async update(
    id: string,
    patch: Partial<Quotation>,
  ): Promise<Result<Quotation>> {
    try {
      const wire = await updateQuotation(id, {
        ...(patch.clientId !== undefined
          ? { client_id: patch.clientId || null }
          : {}),
        ...(patch.workOrderId !== undefined
          ? { work_order_id: patch.workOrderId || null }
          : {}),
        ...(patch.subject !== undefined ? { subject: patch.subject || null } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes || null } : {}),
        ...(patch.terms !== undefined ? { terms: patch.terms || null } : {}),
        ...(patch.paymentTerms !== undefined
          ? { payment_terms: patch.paymentTerms || null }
          : {}),
        ...(patch.clientRequirements !== undefined
          ? {
              client_requirements:
                patch.clientRequirements.length === 0
                  ? null
                  : [...patch.clientRequirements],
            }
          : {}),
        ...(patch.discountType !== undefined
          ? { discount_type: patch.discountType }
          : {}),
        ...(patch.discountValue !== undefined
          ? { discount_value: numericToWire(patch.discountValue) }
          : {}),
        ...(patch.vatRate !== undefined
          ? { vat_rate: numericToWire(patch.vatRate) }
          : {}),
        ...(patch.issueDate !== undefined
          ? { issue_date: patch.issueDate || null }
          : {}),
        ...(patch.validUntil !== undefined
          ? { valid_until: patch.validUntil || null }
          : {}),
        ...(patch.approvedBy !== undefined
          ? { approved_by: patch.approvedBy || null }
          : {}),
        ...(patch.clientSnapshot !== undefined
          ? { client_snapshot: snapshotToWire(patch.clientSnapshot) }
          : {}),
        ...(patch.lineItems !== undefined
          ? { line_items: patch.lineItems.map(lineItemToWire) }
          : {}),
      });
      return Ok(mapQuotation(wire));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async issue(id: string): Promise<Result<Quotation>> {
    try {
      return Ok(mapQuotation(await issueQuotation(id)));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async remove(id: string): Promise<Result<void>> {
    try {
      await deleteQuotation(id);
      return Ok(undefined);
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async approve(id: string): Promise<Result<Quotation>> {
    try {
      return Ok(mapQuotation(await approveQuotation(id)));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async reject(id: string, reason: string): Promise<Result<Quotation>> {
    try {
      return Ok(mapQuotation(await rejectQuotation(id, reason)));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async reissue(id: string): Promise<Result<Quotation>> {
    try {
      return Ok(mapQuotation(await reissueQuotation(id)));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },
};
