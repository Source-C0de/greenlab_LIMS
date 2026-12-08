import {
  MENU_KEY_LIST,
  isMenuKey,
  type MenuKey,
} from "@/infrastructure/mock/data/menuPermissions";
import {
  SEED_BY_ROLE,
  mockRoleMenuPermissions,
} from "@/infrastructure/mock/data/role-menu-permissions";
import { ROLE_MENU_MATRIX_STORAGE_KEY } from "@/shared/lib/menuStorageKeys";
import { createLocalStore, useLocalStore, useStoreApi } from "@/presentation/hooks/useLocalStore";

/**
 * Storage key version 2.
 *
 * v1 stored whatever the "Assign Menus" modal was rendering at the time —
 * the 10-key admin catalogue (`accounting`, `invoices`, `users`, `roles`,
 * `test_parameters`) — which is NOT the vocabulary the sidebar reads. Those
 * rows are not reinterpretable: `accounting` and `accounting_dashboard` are
 * different menus. So the key is bumped and v1 is left on disk, unread.
 * A fresh v2 starts from the seed.
 */
const STORAGE_KEY = ROLE_MENU_MATRIX_STORAGE_KEY;

/**
 * Map: role → Set of menu keys that role is allowed to see by default.
 *
 * Keys are open-ended strings — admin can create new role slugs at
 * runtime via `useRoleAdmin`. The matrix is keyed by the same slug
 * the user-management flows use.
 */
type MatrixMap = Record<string, Set<MenuKey>>;

/** Build the seed from `mockRoleMenuPermissions` (sparse, enabled cells only). */
function buildDefaultMap(): MatrixMap {
  const map: MatrixMap = {};
  for (const cell of mockRoleMenuPermissions) {
    if (cell.enabled) {
      if (!map[cell.role]) map[cell.role] = new Set<MenuKey>();
      map[cell.role].add(cell.menuKey);
    }
  }
  return map;
}

/** Serialize/deserialize as `Record<role, MenuKey[]>` — JSON-friendly. */
type Serialized = Record<string, MenuKey[]>;

/**
 * Drop any key that is not part of the current registry.
 *
 * Guards against a persisted row written by an older build (or hand-edited
 * in DevTools) carrying keys the sidebar will never ask about.
 */
function keepKnownKeys(keys: string[]): MenuKey[] {
  return keys.filter(isMenuKey);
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
      const known = keepKnownKeys(keys);
      // A row whose keys are all unknown is stale garbage (e.g. a v1-era
      // 10-key admin row). Fall back to the seed rather than blanking the
      // role's sidebar.
      if (known.length === 0 && keys.length > 0) {
        const seed = SEED_BY_ROLE[role];
        if (seed) defaults[role] = new Set(seed);
        continue;
      }
      defaults[role] = new Set(known);
    }
    return defaults;
  } catch {
    return buildDefaultMap();
  }
}

const store = createLocalStore<MatrixMap>({
  storageKey: STORAGE_KEY,
  load: loadFromStorage,
  serialize: (state) => {
    const serializable: Serialized = {};
    for (const role of Object.keys(state)) {
      serializable[role] = Array.from(state[role]);
    }
    return serializable;
  },
});

export function useRoleMenuMatrix() {
  useLocalStore(store);

  return useStoreApi(() => ({
    /** A counter that changes on every write — the invalidation signal. */
    getVersion: (): number => store.getVersion(),

    /**
     * Is this key enabled for this role?
     *
     * The key is a plain `string`, not the `MenuKey` union: the catalogue is
     * SERVER-owned now (ADR 0012), so a key the SPA has no constant for is a
     * legitimate input. An unknown key has no cell in the row, so it is
     * "not enabled" — a role is never granted a menu nobody listed.
     */
    isRoleEnabled: (role: string, key: string): boolean => {
      const row = store.get()[role];
      if (row) return row.has(key as MenuKey);
      const seed = SEED_BY_ROLE[role];
      return seed ? seed.includes(key as MenuKey) : false;
    },

    toggle: (role: string, key: MenuKey): void => {
      const state = store.get();
      const next: MatrixMap = { ...state, [role]: new Set(state[role] ?? []) };
      if (next[role].has(key)) next[role].delete(key);
      else next[role].add(key);
      store.set(next);
    },

    /**
     * Replace a role's menu set wholesale (the PUT is a full replace).
     *
     * The keys are plain `string`s, not the `MenuKey` union: the catalogue
     * is SERVER-owned now (ADR 0012), so a key the SPA has no constant for
     * is a legitimate input.
     */
    setRole: (role: string, keys: string[]): void => {
      store.set({
        ...store.get(),
        [role]: new Set(keys as MenuKey[]),
      });
    },

    resetRole: (role: string): void => {
      const fresh = buildDefaultMap();
      const next: MatrixMap = { ...store.get() };
      if (fresh[role]) {
        next[role] = fresh[role];
      } else {
        delete next[role];
      }
      store.set(next);
    },

    /** Read-only snapshot of one role's enable set (for the matrix UI). */
    getRoleKeys: (role: string): MenuKey[] => {
      const row = store.get()[role];
      if (row) return Array.from(row);
      const seed = SEED_BY_ROLE[role];
      return seed ? [...seed] : [];
    },

    /**
     * How many menus this role sees — without allocating the key array.
     *
     * The Roles table renders one count badge per role, so the allocating
     * `getRoleKeys` meant N array copies per render.
     */
    getRoleKeyCount: (role: string): number => {
      const row = store.get()[role];
      if (row) return row.size;
      return SEED_BY_ROLE[role]?.length ?? 0;
    },
  }));
}
