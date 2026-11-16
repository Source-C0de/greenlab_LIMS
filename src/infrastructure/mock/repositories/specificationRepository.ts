/**
 * In-memory `SpecificationRepository` adapter.
 *
 * Implements the port declared in `domain/specification/ports.ts` against the
 * `mockSpecifications` store that the specification pages have used since
 * before the ports existed.
 *
 * The store stays where it is (`infrastructure/mock/data/specifications.ts`)
 * and this adapter *wraps* it — the same arrangement the sample and
 * work-order repositories use. The store lives in infrastructure rather than
 * presentation precisely so this adapter is possible: infrastructure may not
 * depend on presentation, and the layering guard refuses the import.
 *
 * THE STORE IS MUTATED IN PLACE. The specification pages historically
 * assigned into `mockSpecifications` directly (`mockSpecifications[idx] =
 * {...}`, `mockSpecifications.unshift(...)`), and the array identity is what
 * the consumers hold. This adapter therefore wraps the array rather than
 * copying it, so mock mode behaves exactly as it did before.
 *
 * The adapter is the mock mode's implementation of the same contract the HTTP
 * adapter implements, so the two stay behaviourally comparable: both honour
 * the same filters and the same pagination.
 */

import type {
  SpecificationQuery,
  SpecificationRepository,
} from "@/domain/specification/ports";
import type {
  CreateSpecificationInput,
  Specification,
  UpdateSpecificationInput,
} from "@/domain/specification/model";
import { Err, Ok, conflict, notFound, validationFailed } from "@/domain/shared/result";
import type { Result } from "@/domain/shared/result";
import { paginate } from "@/domain/shared/pagination";
import type { Page } from "@/domain/shared/pagination";

import { mockSpecifications } from "@/infrastructure/mock/data/specifications";

// ---------------------------------------------------------------------------
// Filtering
// ---------------------------------------------------------------------------

/**
 * Case-insensitive substring match across the fields the specifications
 * list page actually searches. Kept here (not in the page) so the HTTP
 * adapter can reproduce identical semantics against the server's `search`
 * parameter.
 *
 * THE FIELDS MATCH THE BACKEND EXACTLY: `code`, `name` and `product_name`
 * (`service.py::list_specifications` lower-cases and LIKEs those three).
 * `category` is deliberately NOT searched — the backend has no category
 * column, so including it here would make a mock-mode search match rows an
 * API-mode search would not.
 */
function matchesSearch(spec: Specification, needle: string): boolean {
  const hay = [spec.code, spec.name, spec.productName].join(" ").toLowerCase();
  return hay.includes(needle);
}

/**
 * Apply a `SpecificationQuery` to the full store. Exported so a consumer
 * can use the *same* filter predicate for its client-side passes without
 * duplicating the rules.
 */
export function filterSpecifications(
  query: SpecificationQuery = {},
): Specification[] {
  const needle = query.search?.trim().toLowerCase();
  return mockSpecifications.filter((spec) => {
    if (query.status && spec.status !== query.status) return false;
    if (needle && !matchesSearch(spec, needle)) return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

export const mockSpecificationRepository: SpecificationRepository = {
  async list(
    query: SpecificationQuery = {},
  ): Promise<Result<Page<Specification>>> {
    const matching = filterSpecifications(query);
    return Ok(paginate(matching, query));
  },

  async get(id: string): Promise<Result<Specification>> {
    const spec = mockSpecifications.find((s) => s.id === id);
    if (!spec) return Err(notFound(`Specification ${id} not found`));
    return Ok(spec);
  },

  async create(
    input: CreateSpecificationInput,
  ): Promise<Result<Specification>> {
    if (!input.code?.trim()) {
      return Err(validationFailed("A specification code is required."));
    }
    if (!input.name?.trim()) {
      return Err(validationFailed("A specification name is required."));
    }
    if (mockSpecifications.some((s) => s.code === input.code)) {
      // The backend answers a duplicate `code` with 409, and the HTTP adapter
      // maps that to the `conflict` code. The mock must report the SAME code
      // for the SAME condition, or the UI's error handling differs between
      // the two modes.
      return Err(conflict(`Specification ${input.code} already exists.`));
    }

    const spec: Specification = {
      // The id IS the code — the same identity rule the HTTP adapter obeys.
      id: input.code,
      code: input.code,
      name: input.name,
      productName: input.productName ?? input.name,
      status: input.status ?? "Draft",
      // The backend has no category column, so it is empty in API mode too.
      category: "",
      issuanceDate: input.issuanceDate,
      parameters: (input.parameters ?? []).map((p) => ({
        parameterId: p.parameterId,
        name: p.name,
        method: p.method ?? "",
        unit: p.unit ?? "",
        ...(p.mu ? { mu: p.mu } : {}),
        ...(p.sopCode ? { sopCode: p.sopCode } : {}),
        ...(p.tests ? { tests: p.tests } : {}),
        ...(p.referenceNo ? { referenceNo: p.referenceNo } : {}),
        ...(p.limitRange ? { limitRange: p.limitRange } : {}),
        min: p.min ?? null,
        max: p.max ?? null,
        target: p.target ?? null,
        limitType: p.limitType ?? "Text",
        mandatory: p.mandatory ?? false,
      })),
      // The count the list page renders — the mock's equivalent of the
      // backend's `parameter_count` aggregate column.
      parameterCount: (input.parameters ?? []).length,
      ...(input.defaultPrice !== undefined && input.defaultPrice !== null
        ? { defaultPrice: input.defaultPrice }
        : {}),
    };

    mockSpecifications.unshift(spec);
    return Ok(spec);
  },

  async update(
    id: string,
    patch: UpdateSpecificationInput,
  ): Promise<Result<Specification>> {
    const index = mockSpecifications.findIndex((s) => s.id === id);
    if (index === -1) return Err(notFound(`Specification ${id} not found`));
    const existing = mockSpecifications[index];

    // The backend's `SpecificationUpdate.name` has `min_length=1`, so an
    // empty name is rejected with a 422. The mock must reject it too, or
    // mock mode would accept an edit the backend refuses.
    if (patch.name !== undefined && !patch.name.trim()) {
      return Err(validationFailed("A specification name is required."));
    }

    // `undefined` values are DROPPED first — `Object.assign` would happily
    // set a field to `undefined`, wiping a value the caller never meant to
    // change. This keeps the mock adapter behaviourally comparable with the
    // HTTP one, which never puts an absent field on the wire.
    const defined = Object.fromEntries(
      Object.entries(patch).filter(([, v]) => v !== undefined),
    );

    mockSpecifications[index] = {
      ...existing,
      ...defined,
      // `code` is the identity and is immutable after create — a patch that
      // tried to change it is ignored, exactly as the backend ignores it.
      code: existing.code,
      id: existing.id,
      // `category` is preserved when the patch omits it: sending an empty
      // string here would silently wipe the record's existing value.
      category: patch.category ?? existing.category,
      ...(patch.parameters !== undefined
        ? {
            parameters: patch.parameters.map((p) => ({
              parameterId: p.parameterId,
              name: p.name,
              method: p.method ?? "",
              unit: p.unit ?? "",
              ...(p.mu ? { mu: p.mu } : {}),
              ...(p.sopCode ? { sopCode: p.sopCode } : {}),
              ...(p.tests ? { tests: p.tests } : {}),
              ...(p.referenceNo ? { referenceNo: p.referenceNo } : {}),
              ...(p.limitRange ? { limitRange: p.limitRange } : {}),
              min: p.min ?? null,
              max: p.max ?? null,
              target: p.target ?? null,
              limitType: p.limitType ?? "Text",
              mandatory: p.mandatory ?? false,
            })),
            // The count follows the parameter set — it must never drift
            // from it, in either mode.
            parameterCount: patch.parameters.length,
          }
        : {}),
    };

    return Ok(mockSpecifications[index]);
  },

  async delete(id: string): Promise<Result<void>> {
    const index = mockSpecifications.findIndex((s) => s.id === id);
    if (index === -1) return Err(notFound(`Specification ${id} not found`));
    mockSpecifications.splice(index, 1);
    return Ok(undefined);
  },
};
