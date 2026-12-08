import { FIXED_ROLE_SLUGS } from "@/infrastructure/mock/data/rolePermissions";
import { ROLE_PERMISSIONS_STORAGE_KEY } from "@/shared/lib/menuStorageKeys";
import { createLocalStore, useLocalStore, useStoreApi } from "@/presentation/hooks/useLocalStore";

/**
 * Role → enabled? map. Keys are open-ended strings — the fixed
 * toggleable roles are seeded; custom roles created via `useRoleAdmin`
 * are added on the fly.
 */
type PermissionsMap = Record<string, boolean>;

/**
 * The slugs seeded as enabled.
 *
 * `FIXED_ROLE_SLUGS` — the one list of fixed slugs — so the two cannot
 * drift. The previous hand-copied list omitted `reviewer`, which the
 * Roles admin page had already added as a fixed role.
 */
function buildDefaultMap(): PermissionsMap {
  const map: PermissionsMap = {};
  for (const slug of FIXED_ROLE_SLUGS) map[slug] = true;
  return map;
}

function loadFromStorage(): PermissionsMap {
  if (typeof window === "undefined") return buildDefaultMap();
  try {
    const raw = window.localStorage.getItem(ROLE_PERMISSIONS_STORAGE_KEY);
    if (!raw) return buildDefaultMap();
    const parsed = JSON.parse(raw) as PermissionsMap;
    return { ...buildDefaultMap(), ...parsed };
  } catch {
    return buildDefaultMap();
  }
}

const store = createLocalStore<PermissionsMap>({
  storageKey: ROLE_PERMISSIONS_STORAGE_KEY,
  load: loadFromStorage,
  serialize: (state) => state,
});

export function useRolePermissions() {
  useLocalStore(store);

  return useStoreApi(() => ({
    /** A counter that changes on every write — the invalidation signal. */
    getVersion: (): number => store.getVersion(),

    isEnabled: (role: string): boolean => store.get()[role] !== false,
    toggle: (role: string): void =>
      store.set({ ...store.get(), [role]: !store.get()[role] }),
    setAll: (value: boolean): void => {
      const next: PermissionsMap = {};
      for (const role of Object.keys(store.get())) next[role] = value;
      store.set(next);
    },
    reset: (): void => store.set(buildDefaultMap()),
    isAllEnabled: (): boolean =>
      Object.values(store.get()).every((v) => v !== false),
    isAllDisabled: (): boolean =>
      Object.values(store.get()).every((v) => v === false),

    /** Add a new role to the map (called by `useRoleAdmin.create`). */
    addRole: (role: string, enabled: boolean = true): void =>
      store.set({ ...store.get(), [role]: enabled }),

    /** Remove a role entirely (called by `useRoleAdmin.archive/hardDelete`). */
    removeRole: (role: string): void => {
      const next: PermissionsMap = { ...store.get() };
      delete next[role];
      store.set(next);
    },
  }));
}
