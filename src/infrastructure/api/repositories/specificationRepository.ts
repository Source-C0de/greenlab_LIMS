/**
 * HTTP `SpecificationRepository` adapter.
 *
 * Implements the port declared in `domain/specification/ports.ts` against the
 * backend's `/api/v1/specifications` surface.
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
 *   - `id` carries the CODE, so it maps straight through. The UUID never
 *     crosses the wire.
 *   - `status` is lowercase on the wire (`"draft"`) and title-cased in the
 *     domain (`"Draft"`). Same for `limit_type`.
 *   - the `Numeric` columns arrive as STRINGS (`"12.50"`), so they are
 *     parsed here into `number | null`.
 *   - the backend has no `category` column, so it maps to `""`.
 */

import type {
  SpecificationQuery,
  SpecificationRepository,
} from "@/domain/specification/ports";
import type {
  CreateSpecificationInput,
  SpecParameter,
  SpecParameterInput,
  SpecParameterLimitType,
  Specification,
  SpecificationStatus,
  UpdateSpecificationInput,
} from "@/domain/specification/model";
import { Err, Ok, conflict, notFound, validationFailed } from "@/domain/shared/result";
import type { RepositoryError, Result, ValidationIssue } from "@/domain/shared/result";
import type { Page } from "@/domain/shared/pagination";

import { ApiError } from "@/infrastructure/api/api";
import { extractValidationIssues, getApiErrorCode } from "@/infrastructure/api/response";
import {
  createSpecification,
  deleteSpecification,
  getSpecification,
  listSpecifications,
  updateSpecification,
  type SpecificationDetailWire,
  type SpecificationParameterCreateWire,
  type SpecificationParameterWire,
  type SpecificationWire,
} from "@/infrastructure/api/clients/specificationsApi";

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
        // A duplicate `code` is the expected conflict here.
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

/** `"draft"` → `"Draft"`. */
const STATUS_MAP: Record<SpecificationWire["status"], SpecificationStatus> = {
  draft: "Draft",
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
};

/** `"max_only"` → `"Max Only"`, and so on. */
const LIMIT_TYPE_MAP: Record<
  SpecificationParameterWire["limit_type"],
  SpecParameterLimitType
> = {
  range: "Range",
  max_only: "Max Only",
  min_only: "Min Only",
  exact_value: "Exact Value",
  pass_fail: "Pass / Fail",
  text: "Text",
  not_detected: "Not Detected",
};

/**
 * Parse a `Numeric` wire value into a number.
 *
 * The backend sends these as STRINGS (`"12.50"`), because Pydantic renders
 * a `Decimal` inside a model as a string rather than a float. An empty
 * string and a non-numeric value both become `null` rather than `NaN`.
 */
function parseNumeric(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** The backend's `Numeric` columns are strings on the wire. */
function numericToWire(
  value: string | number | null | undefined,
): string | null {
  if (value === null || value === undefined || value === "") return null;
  return String(value);
}

function mapParameter(wire: SpecificationParameterWire): SpecParameter {
  return {
    parameterId: wire.parameter_code,
    name: wire.name,
    method: wire.method ?? "",
    unit: wire.unit ?? "",
    ...(wire.mu ? { mu: wire.mu } : {}),
    ...(wire.sop_code ? { sopCode: wire.sop_code } : {}),
    ...(wire.tests ? { tests: wire.tests } : {}),
    ...(wire.reference_no ? { referenceNo: wire.reference_no } : {}),
    ...(wire.limit_range ? { limitRange: wire.limit_range } : {}),
    min: parseNumeric(wire.min_value),
    max: parseNumeric(wire.max_value),
    target: parseNumeric(wire.target),
    limitType: LIMIT_TYPE_MAP[wire.limit_type] ?? "Text",
    mandatory: wire.mandatory,
  };
}

function mapSpecification(wire: SpecificationWire): Specification {
  return {
    // The wire `id` IS the code — it maps straight through.
    id: wire.id,
    code: wire.code,
    name: wire.name,
    productName: wire.product_name,
    status: STATUS_MAP[wire.status] ?? "Draft",
    // The backend has no category column.
    category: "",
    issuanceDate: wire.issuance_date,
    // The LIST route returns headers only — the count is what it carries.
    parameters: [],
    parameterCount: wire.parameter_count ?? 0,
    ...(wire.created_at ? { createdAt: wire.created_at } : {}),
    // The backend has no tests child table — this is a phantom field.
    tests: undefined,
    ...(wire.default_price !== null
      ? { defaultPrice: parseNumeric(wire.default_price) ?? undefined }
      : {}),
  };
}

function mapDetail(wire: SpecificationDetailWire): Specification {
  const parameters = wire.parameters.map(mapParameter);
  return {
    ...mapSpecification(wire),
    parameters,
    // The DETAIL route carries the full parameter set, so the count is the
    // set's own length — it must agree with the header route's count.
    parameterCount: parameters.length,
  };
}

// ---------------------------------------------------------------------------
// Domain → wire mapping
// ---------------------------------------------------------------------------

const LIMIT_TYPE_TO_WIRE: Record<
  SpecParameterLimitType,
  SpecificationParameterWire["limit_type"]
> = {
  Range: "range",
  "Max Only": "max_only",
  "Min Only": "min_only",
  "Exact Value": "exact_value",
  "Pass / Fail": "pass_fail",
  Text: "text",
  "Not Detected": "not_detected",
};

const STATUS_TO_WIRE: Record<
  SpecificationStatus,
  SpecificationWire["status"]
> = {
  Draft: "draft",
  Pending: "pending",
  Approved: "approved",
  Rejected: "rejected",
};

function parameterInputToWire(
  param: SpecParameterInput,
): SpecificationParameterCreateWire {
  return {
    parameter_code: param.parameterId,
    name: param.name,
    method: param.method ?? null,
    unit: param.unit ?? null,
    mu: param.mu ?? null,
    sop_code: param.sopCode ?? null,
    tests: param.tests ?? null,
    reference_no: param.referenceNo ?? null,
    limit_range: param.limitRange ?? null,
    min_value: numericToWire(param.min),
    max_value: numericToWire(param.max),
    target: numericToWire(param.target),
    limit_type: LIMIT_TYPE_TO_WIRE[param.limitType ?? "Text"],
    mandatory: param.mandatory ?? false,
  };
}

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

export const httpSpecificationRepository: SpecificationRepository = {
  async list(query: SpecificationQuery = {}): Promise<Result<Page<Specification>>> {
    try {
      const { items, pagination } = await listSpecifications({
        ...(query.search ? { search: query.search } : {}),
        ...(query.status ? { status: STATUS_TO_WIRE[query.status] } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
        ...(query.offset !== undefined ? { offset: query.offset } : {}),
      });
      return Ok({
        items: items.map(mapSpecification),
        total: pagination.total,
        limit: pagination.limit,
        offset: pagination.offset,
      });
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async get(id: string): Promise<Result<Specification>> {
    try {
      return Ok(mapDetail(await getSpecification(id)));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async create(
    input: CreateSpecificationInput,
  ): Promise<Result<Specification>> {
    try {
      const wire = await createSpecification({
        code: input.code,
        name: input.name,
        // `product_name` falls back to the NAME, matching the mock adapter.
        // The samples page auto-loads a specification by matching
        // `productName` against the chosen sample type, so an empty string
        // here would make a record created without an explicit product name
        // behave differently in API mode than in mock mode.
        product_name: input.productName ?? input.name,
        status: STATUS_TO_WIRE[input.status ?? "Draft"],
        issuance_date: input.issuanceDate,
        default_price: numericToWire(input.defaultPrice),
        parameters: (input.parameters ?? []).map(parameterInputToWire),
      });
      return Ok(mapDetail(wire));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async update(
    id: string,
    patch: UpdateSpecificationInput,
  ): Promise<Result<Specification>> {
    try {
      const wire = await updateSpecification(id, {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.productName !== undefined
          ? { product_name: patch.productName }
          : {}),
        ...(patch.status !== undefined
          ? { status: STATUS_TO_WIRE[patch.status] }
          : {}),
        ...(patch.issuanceDate !== undefined
          ? { issuance_date: patch.issuanceDate }
          : {}),
        ...(patch.defaultPrice !== undefined
          ? { default_price: numericToWire(patch.defaultPrice) }
          : {}),
        ...(patch.parameters !== undefined
          ? { parameters: patch.parameters.map(parameterInputToWire) }
          : {}),
      });
      return Ok(mapDetail(wire));
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },

  async delete(id: string): Promise<Result<void>> {
    try {
      await deleteSpecification(id);
      return Ok(undefined);
    } catch (err) {
      return Err(toRepositoryError(err));
    }
  },
};
