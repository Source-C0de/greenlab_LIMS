/**
 * Unit tests for `tokenFamilyOf`.
 *
 * The classifier decides WHICH refresher `apiFetch` runs when a request
 * 401s. Picking the wrong one cannot recover the request AND destroys the
 * other session — the tenant refresher returns `null` for a superadmin (no
 * tenant refresh token is stored in a pure superadmin session), the 401
 * stands, and the superadmin adapter's catch clears the superadmin token and
 * publishes `null`. That is the "the session goes out after a few clicks"
 * symptom this classifier exists to prevent.
 *
 * These run in the `node` environment, so `installLocalStorage()` provides
 * the storage the classifier reads.
 */

import { describe, expect, it, beforeEach, afterEach } from "vitest";

import {
  clearSuperadminToken,
  clearToken,
  getSuperadminToken,
  getToken,
  setSuperadminToken,
  setToken,
  tokenFamilyOf,
} from "@/infrastructure/api/auth";
import { installLocalStorage } from "@/infrastructure/api/__tests__/helpers";

beforeEach(() => {
  installLocalStorage();
});

afterEach(() => {
  clearToken();
  clearSuperadminToken();
});

describe("tokenFamilyOf", () => {
  it("classifies the stored superadmin token as the superadmin family", () => {
    setSuperadminToken("superadmin-access-token");
    expect(tokenFamilyOf("superadmin-access-token")).toBe("superadmin");
  });

  it("classifies the stored tenant token as the tenant family", () => {
    setToken("tenant-access-token");
    expect(tokenFamilyOf("tenant-access-token")).toBe("tenant");
  });

  it("falls back to the tenant family for a token it does not store", () => {
    // The `VITE_API_TOKEN` env fallback, or a token the caller passed
    // explicitly that the client never persisted. Every route that uses an
    // env token is a tenant route, so "tenant" is the safe default.
    expect(tokenFamilyOf("some-unknown-token")).toBe("tenant");
  });

  it("falls back to the tenant family for a missing token", () => {
    expect(tokenFamilyOf(null)).toBe("tenant");
    expect(tokenFamilyOf(undefined)).toBe("tenant");
  });

  it("prefers the superadmin slot when both slots hold the same string", () => {
    // The superadmin check runs first. In practice the two families can
    // never carry the same value, but the ordering must be deterministic.
    setToken("same");
    setSuperadminToken("same");
    expect(tokenFamilyOf("same")).toBe("superadmin");
  });

  it("does not confuse the two slots when both are populated", () => {
    setToken("tenant-access-token");
    setSuperadminToken("superadmin-access-token");
    expect(tokenFamilyOf("tenant-access-token")).toBe("tenant");
    expect(tokenFamilyOf("superadmin-access-token")).toBe("superadmin");
  });

  it("reads the live slot values, not a snapshot", () => {
    // A token written AFTER the module was loaded must still classify
    // correctly — the classifier compares against the stored value on every
    // call rather than caching one.
    expect(getSuperadminToken()).toBeNull();
    setSuperadminToken("late-token");
    expect(tokenFamilyOf("late-token")).toBe("superadmin");
  });
});
