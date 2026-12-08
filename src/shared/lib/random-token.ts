/**
 * Random token generation.
 *
 * Used where a value has to be printable and non-guessable, but does NOT
 * have to be reproducible — e.g. the masked identifier printed on a
 * quotation that is handed to a client.
 *
 * WHY NOT `crypto.subtle`: it is exposed ONLY in a SECURE CONTEXT (HTTPS, or
 * `http://localhost`). The Testing server serves the SPA over plain HTTP
 * (`deploy/nginx/frontend.conf` → `listen 80;`), so there it is ABSENT and
 * calling it throws. `crypto.getRandomValues()` is NOT gated on a secure
 * context, so it is the primitive used here — the same choice, and for the
 * same reason, as `localUid()` in
 * `src/infrastructure/domain-support/quotation-utils.ts`.
 */

/**
 * The alphabet a token is drawn from.
 *
 * ALPHANUMERIC, UPPERCASE, no `0`/`O`/`1`/`I` — those pairs are ambiguous
 * when a token is read off a printed sheet and typed back in. The set is
 * still 32 characters, so each position carries 5 bits of entropy.
 */
const TOKEN_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * A random alphanumeric token of `length` characters.
 *
 * Each character is drawn from `crypto.getRandomValues`, so the token is
 * not guessable from the value it stands in for.
 *
 * The byte is taken modulo the alphabet size. The alphabet is 32
 * characters, so the modulo is exact — there is no bias to correct for.
 *
 * @param length How many characters the token should have.
 */
export function randomToken(length: number): string {
  if (length <= 0) return "";

  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(length));
  let out = "";
  for (const byte of bytes) {
    out += TOKEN_ALPHABET[byte % TOKEN_ALPHABET.length];
  }
  return out;
}
