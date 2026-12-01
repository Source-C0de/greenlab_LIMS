/**
 * The signed-in user's signature image.
 *
 * ── Why this lives in its own module ──────────────────────────────────────
 *
 * `api.ts` and `api/auth.ts` already import each other. The cycle is
 * survivable on its own because the cross-imports are only USED at call
 * time, but adding a THIRD module to the path changes the evaluation
 * order — `api/auth.ts` then evaluates `const unwrap = fetchEnvelope`
 * while `fetchEnvelope` is still `undefined`, and every request fails with
 * "unwrap is not a function".
 *
 * So this module imports ONLY from `api.ts` and `response.ts`, and never
 * from `api/auth.ts`. `apiFetch` is called at call time, so it is safe.
 */
import { apiFetch } from "@/infrastructure/api/api";
import {
  unwrapData,
  type SuccessEnvelope,
} from "@/infrastructure/api/response";
import type { ProfileWire } from "@/infrastructure/api/repositories/authUserNormaliser";

/** The maximum accepted signature size, in bytes (2 MB). */
export const MAX_SIGNATURE_BYTES = 2 * 1024 * 1024;

/** The `accept` attribute for the file input. */
export const SIGNATURE_ACCEPT_ATTR = "image/png,image/jpeg,image/webp";

/**
 * PUT /auth/me/signature — upload or REPLACE the caller's signature.
 *
 * The resource is a singleton, so the method is `PUT` and the operation is
 * idempotent: uploading twice replaces.
 *
 * Multipart: the file travels under the `file` field.
 *
 * `apiFetch` deliberately does NOT set a `Content-Type` for a `FormData`
 * body — the browser adds the multipart boundary itself.
 */
export async function uploadMySignature(file: File): Promise<ProfileWire> {
  const form = new FormData();
  form.append("file", file, file.name);
  const env = await apiFetch<SuccessEnvelope<ProfileWire>>(
    "/auth/me/signature",
    { method: "PUT", body: form },
  );
  return unwrapData(env);
}

/** DELETE /auth/me/signature — remove the caller's signature. */
export async function deleteMySignature(): Promise<ProfileWire> {
  const env = await apiFetch<SuccessEnvelope<ProfileWire>>(
    "/auth/me/signature",
    { method: "DELETE" },
  );
  return unwrapData(env);
}

/**
 * GET /auth/me/signature/content — the signature BYTES.
 *
 * The endpoint is Bearer-authenticated, so it cannot be a plain `<img src>`
 * — the browser would not attach the `Authorization` header. The response
 * is a blob, which the caller turns into an object URL.
 *
 * `responseType: "blob"` is required, not decorative: the backend serves the
 * stored MIME type, and the default parsing heuristic would hand back a
 * string for a `text/*` type — `URL.createObjectURL(string)` throws.
 */
export async function downloadMySignature(): Promise<Blob> {
  return apiFetch<Blob>("/auth/me/signature/content", {
    method: "GET",
    responseType: "blob",
  });
}
