/**
 * `localUid()` — the id factory for locally-created rows.
 *
 * ── Why this file exists ───────────────────────────────────────────────────
 *
 * `crypto.randomUUID()` is exposed ONLY in a SECURE CONTEXT (HTTPS, or
 * `http://localhost`). The Testing server serves the SPA over plain HTTP
 * (`deploy/nginx/frontend.conf` → `listen 80;`), so there `crypto.randomUUID`
 * is ABSENT and calling it threw
 *
 *     TypeError: crypto.randomUUID is not a function
 *
 * which broke the click handler for BOTH "select a test from the list" and
 * "add a custom line" in the Quotation wizard. It never reproduced on a
 * developer's machine because `localhost` IS a secure context.
 *
 * These tests pin the three configurations the app can run in, and — more
 * importantly — that `localUid()` NEVER throws.
 */

import { describe, it, expect, vi, afterEach } from "vitest";

import { localUid } from "@/infrastructure/domain-support/quotation-utils";

/** RFC 4122 v4 shape: 8-4-4-4-12 hex, version nibble `4`, variant `10xx`. */
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A `crypto` stand-in WITHOUT `randomUUID` — the HTTP-server case. */
function cryptoWithoutRandomUUID(): Crypto {
  return {
    getRandomValues: <T extends ArrayBufferView>(array: T): T => {
      const bytes = new Uint8Array(
        array.buffer,
        array.byteOffset,
        array.byteLength,
      );
      // Must actually vary per call, or every generated id is identical.
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
      return array;
    },
  } as unknown as Crypto;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("localUid", () => {
  it("uses crypto.randomUUID when it is available", () => {
    const randomUUID = vi.fn(() => "11111111-2222-4333-8444-555555555555");
    vi.stubGlobal("crypto", { randomUUID } as unknown as Crypto);

    expect(localUid()).toBe("11111111-2222-4333-8444-555555555555");
    expect(randomUUID).toHaveBeenCalledTimes(1);
  });

  it("falls back to getRandomValues when randomUUID is absent", () => {
    // The Testing server's case: plain HTTP, so no `randomUUID`.
    vi.stubGlobal("crypto", cryptoWithoutRandomUUID());

    const id = localUid();

    expect(id).toMatch(UUID_V4);
    // The version nibble and variant bits must be the v4 ones — this is what
    // makes the fallback a real v4 UUID rather than random bytes.
    expect(id[14]).toBe("4");
    expect("89ab").toContain(id[19]);
  });

  it("never throws when randomUUID is absent", () => {
    // This previously threw a TypeError that broke the click handler for the
    // whole Quotation wizard.
    vi.stubGlobal("crypto", cryptoWithoutRandomUUID());
    expect(() => localUid()).not.toThrow();
  });

  it("produces distinct ids across calls", () => {
    vi.stubGlobal("crypto", cryptoWithoutRandomUUID());

    const ids = new Set(Array.from({ length: 500 }, () => localUid()));

    expect(ids.size).toBe(500);
  });
});
