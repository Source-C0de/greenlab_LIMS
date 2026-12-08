import { useEffect, useMemo, useState } from "react";

/**
 * A module-level, `localStorage`-backed store with a subscribe API.
 *
 * ── Why this exists ───────────────────────────────────────────────────────
 * The permission layers each own a small key→value map that must survive a
 * reload and be shared by every consumer of that layer. That pattern was
 * written out six times, and each copy carried the same two defects:
 *
 *  - **A wasted render on every mount.** The mount effect re-read storage
 *    and then called `force(n => n + 1)` unconditionally, so every
 *    consumer of every store re-rendered on mount even when nothing had
 *    changed.
 *
 *  - **A fresh API object on every render.** Each hook built its returned
 *    object inline, which defeats any `useMemo`/`memo` downstream of it.
 *
 * This factory fixes both: the mount effect only forces a render when the
 * re-read value actually DIFFERS, and the hook's returned API is memoised
 * so its identity is stable.
 *
 * ── The state is read at import time ─────────────────────────────────────
 * `load()` runs once, when the module is first imported. That is deliberate:
 * the store is read during render (not in an effect), so the first render
 * must already see the persisted value.
 */

/** The shape every consumer of a store sees. */
export interface LocalStore<T> {
  /** The current state. */
  get(): T;
  /** Replace the state and persist it. */
  set(next: T): void;
  /** Re-read from `localStorage` and notify subscribers if it changed. */
  refresh(): void;
  /** Subscribe to changes. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /**
   * The `localStorage` key this store persists under, or `null` when it
   * does not persist. Used to scope the cross-tab `storage` listener.
   */
  readonly storageKey: string | null;
  /**
   * A counter that changes on every write.
   *
   * The store's own API object is identity-stable, so a consumer that
   * memoises on it can NEVER be invalidated by a write — the memo's deps
   * would look unchanged while the data underneath it moved. This counter
   * is the invalidation signal: it is a NUMBER, so it changes identity
   * on every write, and a `useMemo` may safely depend on it.
   */
  getVersion(): number;
}

/**
 * Create a store backed by `localStorage` under `storageKey`.
 *
 * @param storageKey The `localStorage` key. Pass `null` to skip persistence.
 * @param load Reads the persisted value and returns the full state. This is
 *   the ONE authoritative reader: it owns the seed-merge, the
 *   unknown-key-dropping and every other rule, and it is called both at
 *   import time and on every refresh. Nothing else may read the raw
 *   persisted value, or a store would apply its rules on the first read
 *   and skip them on the next.
 * @param serialize Converts the state to a JSON-friendly value.
 */
export function createLocalStore<T>({
  storageKey,
  load,
  serialize,
}: {
  storageKey: string | null;
  load: () => T;
  serialize: (state: T) => unknown;
}): LocalStore<T> {
  const listeners = new Set<() => void>();

  let state: T = load();
  let version = 0;

  /*
    The SERIALISED form of the current state, cached.

    Two things need it: the `localStorage` write in `set`, and the
    change-detection in `refresh`. Caching it means `refresh` — which
    runs on every mount of every consumer — compares two strings it
    already has, instead of re-serialising the whole state twice.
  */
  let serialized = JSON.stringify(serialize(state));

  const emit = () => {
    for (const listener of listeners) listener();
  };

  return {
    get: () => state,

    storageKey,

    getVersion: () => version,

    set: (next: T) => {
      state = next;
      version += 1;
      serialized = JSON.stringify(serialize(next));
      if (storageKey !== null) {
        try {
          window.localStorage.setItem(storageKey, serialized);
        } catch {
          // localStorage may be unavailable (private mode, quota); the
          // in-memory state still holds.
        }
      }
      emit();
    },

    refresh: () => {
      const next = load();
      // Only notify when the value actually changed — the old copies forced
      // a render on every mount whether or not anything had changed.
      //
      // The comparison is on the SERIALISED form, because the in-memory
      // state holds `Set`s, which `JSON.stringify` renders as `{}` — two
      // different matrices would compare EQUAL and the refresh would be
      // silently skipped.
      const nextSerialized = JSON.stringify(serialize(next));
      if (nextSerialized === serialized) {
        return;
      }
      state = next;
      serialized = nextSerialized;
      version += 1;
      emit();
    },

    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * Subscribe a component to a `LocalStore`.
 *
 * The component re-renders when the store changes, and when the browser's
 * `storage` event fires for the store's key (another tab wrote it).
 *
 * @param store The store to subscribe to.
 */
export function useLocalStore<T>(store: LocalStore<T>): void {
  const [, force] = useState(0);

  useEffect(() => {
    /*
      SUBSCRIBE FIRST, THEN REFRESH.

      The order matters: `refresh()` notifies its subscribers, so it must
      run once this component is subscribed — otherwise the notification
      fires with no listener and the component renders the pre-refresh
      value. The old copies sidestepped this by forcing a render
      unconditionally; subscribing first lets the notification do the
      work, so a refresh that changed nothing costs no render at all.
    */
    const unsubscribe = store.subscribe(() => force((n) => n + 1));

    // Re-read storage on mount in case another tab updated it. `refresh`
    // only notifies when the value actually differs.
    store.refresh();

    /*
      Scope the listener to THIS store's key.

      A `storage` event fires for ANY key another tab wrote. Reacting to
      all of them made every store re-parse its JSON on every unrelated
      write anywhere in the app — a cross-tab edit to one matrix made
      six stores do work they did not need.

      `key === null` means the whole store was cleared (`localStorage
      .clear()`), so it applies to every key.
    */
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === store.storageKey) {
        store.refresh();
      }
    };
    window.addEventListener("storage", onStorage);

    return () => {
      unsubscribe();
      window.removeEventListener("storage", onStorage);
    };
  }, [store]);
}

/**
 * Build a store-backed hook's API object ONCE.
 *
 * A hook built on `useLocalStore` returns an object whose methods close over
 * the module-level state. Those closures never need to change, so the API
 * object can be created once per hook rather than on every render — which is
 * what keeps the identity stable for a consumer that memoises on it.
 */
export function useStoreApi<S>(build: () => S): S {
  return useMemo(build, []);
}
