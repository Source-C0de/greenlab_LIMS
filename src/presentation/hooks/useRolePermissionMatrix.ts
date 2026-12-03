import { useEffect, useState } from "react";
import {
  DEFAULT_ROLE_PERMISSIONS,
  DEFAULT_CUSTOM_ROLE_PERMISSIONS,
} from "@/infrastructure/mock/data/rolePermissionCatalogue";
import { ROLE_PERMISSION_MATRIX_STORAGE_KEY } from "@/shared/lib/menuStorageKeys";

/**
 * The MOCK-MODE role × permission matrix.
 *
 * ── Why this exists ───────────────────────────────────────────────────────
 * The SPA is mock-first. The "Assign Permissions" modal on the Roles admin
 * page must work with no server, so this store holds the role → permission
 * assignments locally.
 *
 * It is the capability counterpart of `useRoleMenuMatrix` and follows the
 * SAME contract, deliberately:
 *
 *   - A role with NO persisted row falls back to its SEED set (the
 *     canonical defaults). That is what makes a role created at runtime
 *     usable before an admin has opened the modal for it.
 *   - A role with a persisted but EMPTY row is honoured as-is. That is the
 *     "this role holds nothing" case, and it must stay empty rather than
 *     silently reverting to the seed.
 *
 * The same "zero rows ⇒ unconfigured ⇒ canonical defaults" rule the server
 * uses (ADR 0009 §4 for menus, ADR 0011 for permissions).
 *
 * ── What this is NOT ───────────────────────────────────────────────────────
 * This is the MOCK-MODE store. In API mode the server owns the matrix
 * (`GET /admin/roles/{role}/permissions`) and this store is not consulted
 * for a resolved answer — it is only a fallback, exactly like the three
 * menu stores.
 */

const STORAGE_KEY = ROLE_PERMISSION_MATRIX_STORAGE_KEY;

/**
 * Map: role → Set of permission keys that role holds.
 *
 * Keys are open-ended strings — an admin can create new role slugs at
 * runtime, and the permission catalogue is server-owned, so a key the SPA
 * has no constant for is legitimate.
 */
type MatrixMap = Record<string, Set<string>>;

/** Serialize/deserialize as `Record<role, string[]>` — JSON-friendly. */
type Serialized = Record<string, string[]>;

function buildDefaultMap(): MatrixMap {
  const map: MatrixMap = {};
  for (const [role, keys] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
    map[role] = new Set(keys);
  }
  return map;
}

function loadFromStorage(): MatrixMap {
  if (typeof window === "undefined") return buildDefaultMap();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const defaults = buildDefaultMap();
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Serialized;
    // Merge: persisted edits win for any role present in storage.
    // Custom roles (not in the seed) are preserved as-is.
    for (const role of Object.keys(parsed)) {
      const keys = parsed[role];
      if (!Array.isArray(keys)) continue;
      defaults[role] = new Set(keys);
    }
    return defaults;
  } catch {
    return buildDefaultMap();
  }
}

// Module-level singleton — shared across every consumer.
let state: MatrixMap = loadFromStorage();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function useRolePermissionMatrix() {
  const [, force] = useState(0);

  useEffect(() => {
    // Re-read storage on mount in case another tab updated it.
    state = loadFromStorage();
    force((n) => n + 1);

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        state = loadFromStorage();
        emit();
      }
    };
    window.addEventListener("storage", onStorage);

    const cb = () => force((n) => n + 1);
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const persist = (next: MatrixMap): void => {
    state = next;
    try {
      const serializable: Serialized = {};
      for (const role of Object.keys(state)) {
        serializable[role] = Array.from(state[role]);
      }
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
    } catch {
      // localStorage may be unavailable (private mode, quota); keep in-memory state.
    }
    emit();
  };

  return {
    /**
     * The permission keys a role holds.
     *
     * A role with no persisted row falls back to its seed set, so a
     * newly-created custom role is usable before the admin has opened
     * "Assign Permissions" for it. A role with a persisted but EMPTY row
     * is honoured as-is.
     */
    getRolePermissions: (role: string): string[] => {
      const row = state[role];
      if (row) return Array.from(row);
      const seed = DEFAULT_ROLE_PERMISSIONS[role] ?? DEFAULT_CUSTOM_ROLE_PERMISSIONS;
      return [...seed];
    },

    /** Does this role hold this permission key? */
    has: (role: string, permissionKey: string): boolean =>
      state[role]
        ? state[role].has(permissionKey)
        : (
            DEFAULT_ROLE_PERMISSIONS[role] ?? DEFAULT_CUSTOM_ROLE_PERMISSIONS
          ).includes(permissionKey),

    /** Replace a role's permission set wholesale (the PUT is a full replace). */
    setRole: (role: string, keys: string[]): void => {
      const next: MatrixMap = { ...state, [role]: new Set(keys) };
      persist(next);
    },

    /** Reset one role back to its canonical defaults. */
    resetRole: (role: string): void => {
      const fresh = buildDefaultMap();
      const next: MatrixMap = { ...state };
      if (fresh[role]) {
        next[role] = fresh[role];
      } else {
        next[role] = new Set(DEFAULT_CUSTOM_ROLE_PERMISSIONS);
      }
      persist(next);
    },
  };
}
