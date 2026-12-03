import { useEffect, useState } from "react";
import { MENU_REGISTRY, type MenuKey } from "@/infrastructure/mock/data/menuPermissions";
import { MENU_PERMISSIONS_STORAGE_KEY } from "@/shared/lib/menuStorageKeys";

const STORAGE_KEY = MENU_PERMISSIONS_STORAGE_KEY;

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
  if (typeof window === "undefined") return buildDefaultMap();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return buildDefaultMap();
    const parsed = JSON.parse(raw) as Partial<Record<string, boolean>>;
    // `Partial` makes the spread's value type `boolean | undefined`, which
    // is not assignable to `Record<string, boolean>` under
    // `exactOptionalPropertyTypes`-style index-signature rules. The
    // default map already supplies every known key, so a persisted `false`
    // overrides it and a persisted `undefined` is simply not written.
    const merged = buildDefaultMap();
    for (const key of Object.keys(parsed)) {
      const value = parsed[key];
      if (typeof value === "boolean") merged[key] = value;
    }
    return merged;
  } catch {
    return buildDefaultMap();
  }
}

// Module-level singleton — shared across every consumer of useMenuPermissions.
let state: PermissionsMap = loadFromStorage();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function useMenuPermissions() {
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

  const persist = (next: PermissionsMap): void => {
    state = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // localStorage may be unavailable (private mode, quota); keep in-memory state.
    }
    emit();
  };

  return {
    /**
     * Is this key globally enabled (the kill-switch)?
     *
     * The key is a plain `string`, not the `MenuKey` union: the catalogue is
     * SERVER-owned now (ADR 0012), so a key the SPA has no constant for is a
     * legitimate input. An unknown key has no cell in the map, so it is
     * "not disabled" — the kill-switch only ever turns things OFF.
     */
    isEnabled: (key: string): boolean => state[key as MenuKey] !== false,
    toggle: (key: MenuKey): void =>
      persist({ ...state, [key]: !state[key] }),
    setAll: (value: boolean): void => {
      const next = {} as PermissionsMap;
      for (const key of ALL_KEYS) next[key] = value;
      persist(next);
    },
    reset: (): void => persist(buildDefaultMap()),
    isAllEnabled: (): boolean => ALL_KEYS.every((k) => state[k] !== false),
    isAllDisabled: (): boolean => ALL_KEYS.every((k) => state[k] === false),
  };
}