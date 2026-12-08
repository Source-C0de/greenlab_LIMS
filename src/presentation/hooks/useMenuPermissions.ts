import { MENU_REGISTRY, type MenuKey } from "@/infrastructure/mock/data/menuPermissions";
import { MENU_PERMISSIONS_STORAGE_KEY } from "@/shared/lib/menuStorageKeys";
import { createLocalStore, useLocalStore, useStoreApi } from "@/presentation/hooks/useLocalStore";

/**
 * The kill-switch map: menu key → enabled?
 *
 * The key is a plain `string`, not the `MenuKey` union: the catalogue is
 * SERVER-owned now (ADR 0012), so a key the SPA has no constant for is a
 * legitimate input.
 */
type PermissionsMap = Record<string, boolean>;

const ALL_KEYS = Object.keys(MENU_REGISTRY) as MenuKey[];

function buildDefaultMap(): PermissionsMap {
  const map = {} as PermissionsMap;
  for (const key of ALL_KEYS) {
    map[key] = true;
  }
  return map;
}

function loadFromStorage(): PermissionsMap {
  const defaults = buildDefaultMap();
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem(MENU_PERMISSIONS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Record<string, boolean>>;
    // `Partial` makes the spread's value type `boolean | undefined`, which
    // is not assignable to `Record<string, boolean>` under
    // `exactOptionalPropertyTypes`-style index-signature rules. The
    // default map already supplies every known key, so a persisted `false`
    // overrides it and a persisted `undefined` is simply not written.
    for (const key of Object.keys(parsed)) {
      const value = parsed[key];
      if (typeof value === "boolean") defaults[key] = value;
    }
    return defaults;
  } catch {
    return defaults;
  }
}

const store = createLocalStore<PermissionsMap>({
  storageKey: MENU_PERMISSIONS_STORAGE_KEY,
  load: loadFromStorage,
  serialize: (state) => state,
});

export function useMenuPermissions() {
  useLocalStore(store);

  return useStoreApi(() => ({
    /** A counter that changes on every write — the invalidation signal. */
    getVersion: (): number => store.getVersion(),

    /**
     * Is this key globally enabled (the kill-switch)?
     *
     * The key is a plain `string`, not the `MenuKey` union: the catalogue
     * is SERVER-owned now (ADR 0012), so a key the SPA has no constant for
     * is a legitimate input. An unknown key has no cell in the map, so it
     * is "not disabled" — the kill-switch only ever turns things OFF.
     */
    isEnabled: (key: string): boolean => store.get()[key as MenuKey] !== false,
    toggle: (key: MenuKey): void =>
      store.set({ ...store.get(), [key]: !store.get()[key] }),
    setAll: (value: boolean): void => {
      const next = {} as PermissionsMap;
      for (const key of ALL_KEYS) next[key] = value;
      store.set(next);
    },
    reset: (): void => store.set(buildDefaultMap()),
    isAllEnabled: (): boolean => ALL_KEYS.every((k) => store.get()[k] !== false),
    isAllDisabled: (): boolean => ALL_KEYS.every((k) => store.get()[k] === false),
  }));
}
