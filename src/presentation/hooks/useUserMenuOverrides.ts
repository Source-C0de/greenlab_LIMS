import { type MenuKey } from "@/infrastructure/mock/data/menuPermissions";
import {
  mockUserMenuOverrides,
  type OverrideEffect,
} from "@/infrastructure/mock/data/user-menu-overrides";
import { USER_MENU_OVERRIDES_STORAGE_KEY } from "@/shared/lib/menuStorageKeys";
import { createLocalStore, useLocalStore, useStoreApi } from "@/presentation/hooks/useLocalStore";

/** Per-user override map. Absent keys = inherit from role default. */
type OverridesMap = Record<string, Partial<Record<MenuKey, OverrideEffect>>>;

type Serialized = Record<string, Record<string, OverrideEffect>>;

/** Build the seed from `mockUserMenuOverrides`. */
function buildDefaultMap(): OverridesMap {
  const map: OverridesMap = {};
  for (const row of mockUserMenuOverrides) {
    if (!map[row.userId]) map[row.userId] = {};
    map[row.userId][row.menuKey] = row.effect;
  }
  return map;
}

function loadFromStorage(): OverridesMap {
  if (typeof window === "undefined") return buildDefaultMap();
  try {
    const raw = window.localStorage.getItem(USER_MENU_OVERRIDES_STORAGE_KEY);
    if (!raw) return buildDefaultMap();
    return JSON.parse(raw) as OverridesMap;
  } catch {
    return buildDefaultMap();
  }
}

const store = createLocalStore<OverridesMap>({
  storageKey: USER_MENU_OVERRIDES_STORAGE_KEY,
  load: loadFromStorage,
  serialize: (state) => state,
});

export function useUserMenuOverrides() {
  useLocalStore(store);

  return useStoreApi(() => ({
    /** A counter that changes on every write — the invalidation signal. */
    getVersion: (): number => store.getVersion(),

    /**
     * Returns `"grant" | "deny"` for an explicit override, or `null` to inherit.
     *
     * The key is a plain `string`, not the `MenuKey` union: the catalogue is
     * SERVER-owned now (ADR 0012), so a key the SPA has no constant for is
     * a legitimate input. An unknown key has no override, so it inherits.
     */
    getOverride: (userId: string, key: string): OverrideEffect | null => {
      return store.get()[userId]?.[key as MenuKey] ?? null;
    },

    /**
     * Set an explicit override (`"grant" | "deny"`) or clear it back to
     * the role default by passing `null`.
     */
    setOverride: (
      userId: string,
      key: MenuKey,
      effect: OverrideEffect | null,
    ): void => {
      const state = store.get();
      const next: OverridesMap = { ...state, [userId]: { ...(state[userId] ?? {}) } };
      if (effect === null) {
        delete next[userId][key];
        if (Object.keys(next[userId]).length === 0) delete next[userId];
      } else {
        next[userId][key] = effect;
      }
      store.set(next);
    },

    /** Reset every override for one user back to the role default. */
    clearForUser: (userId: string): void => {
      const next: OverridesMap = { ...store.get() };
      delete next[userId];
      store.set(next);
    },
  }));
}
