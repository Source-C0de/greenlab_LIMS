/**
 * `describeRepositoryError` — the bilingual message for a repository failure.
 *
 * The repositories return a `Result`, not a thrown `ApiError`, so the
 * `ApiError` is gone by the time the UI sees a failure — only the domain's
 * coarse `{ code, message }` pair survives. `describeApiError` works on the
 * `ApiError` and therefore cannot be used on that path, which is what this
 * helper exists to cover.
 */

import { describe, expect, it } from "vitest";
import { describeRepositoryError } from "@/infrastructure/api/errors";
import type { RepositoryError } from "@/domain/shared/result";

function err(
  code: RepositoryError["code"],
  message: string,
): RepositoryError {
  return { code, message };
}

describe("describeRepositoryError", () => {
  it("keeps the BACKEND's own message in English", () => {
    // The server's message is the most specific thing it said — e.g. which
    // record was missing. Losing it would leave the operator with nothing
    // actionable.
    const out = describeRepositoryError(
      err("not_found", "Work order WO-1 not found"),
      "en",
    );
    expect(out).toContain("Work order WO-1 not found");
  });

  it("gives an Arabic lead-in while keeping the server's exact words", () => {
    const out = describeRepositoryError(
      err("forbidden", "Only lab managers may approve a request."),
      "ar",
    );
    // The Arabic category comes first...
    expect(out).toContain("ليس لديك إذن");
    // ...and the server's specific message is still there, not translated
    // away.
    expect(out).toContain("Only lab managers may approve a request.");
  });

  it("maps every repository code to a bilingual message", () => {
    const codes: RepositoryError["code"][] = [
      "not_found",
      "validation_failed",
      "conflict",
      "unauthorized",
      "forbidden",
      "network",
      "unknown",
    ];
    for (const code of codes) {
      const en = describeRepositoryError(err(code, "Server said so."), "en");
      const ar = describeRepositoryError(err(code, "Server said so."), "ar");
      expect(en.length).toBeGreaterThan(0);
      expect(ar.length).toBeGreaterThan(0);
      // The two languages must actually differ — a copy-pasted English
      // string in the Arabic table is exactly the bug this guards against.
      expect(en).not.toBe(ar);
    }
  });

  it("falls back to the category when the server sent no message", () => {
    const en = describeRepositoryError(err("network", ""), "en");
    const ar = describeRepositoryError(err("network", ""), "ar");
    expect(en.length).toBeGreaterThan(0);
    expect(ar.length).toBeGreaterThan(0);
    expect(en).not.toBe(ar);
  });
});
