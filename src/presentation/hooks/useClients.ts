import { useCallback, useEffect, useState } from "react";
import { container } from "@/infrastructure/di/container";
import type { ClientDraft, ClientPatch } from "@/domain/client/ports";
import type { Client } from "@/domain/client/model";
import type { Result } from "@/domain/shared/result";

/**
 * Load the customer directory through the port.
 *
 * ONE hook for every page that needs the client list, so the pages do not
 * each re-implement the "call the repository, ignore the failure, render an
 * empty list" pattern. In API mode this reads the real `clients` table (the
 * seeded customer master); in mock mode it reads the fixture.
 *
 * A failure leaves the list empty rather than throwing — a page that offers
 * a manual-entry option must still render when the directory is unavailable.
 */
export function useClients(limit = 200): {
  clients: readonly Client[];
  isLoading: boolean;
  refresh: () => void;
  createClient: (draft: ClientDraft) => Promise<Result<Client>>;
  updateClient: (id: string, patch: ClientPatch) => Promise<Result<Client>>;
} {
  const [clients, setClients] = useState<readonly Client[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    void (async () => {
      const result = await container.clients.list({ limit });
      if (cancelled) return;
      if (result.ok) setClients(result.value.items);
      setIsLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [limit, reloadToken]);

  const refresh = useCallback(() => {
    setReloadToken((token) => token + 1);
  }, []);

  const createClient = useCallback(async (draft: ClientDraft) => {
    const result = await container.clients.create(draft);
    if (result.ok) refresh();
    return result;
  }, [refresh]);

  const updateClient = useCallback(
    async (id: string, patch: ClientPatch) => {
      const result = await container.clients.update(id, patch);
      if (result.ok) refresh();
      return result;
    },
    [refresh],
  );

  return { clients, isLoading, refresh, createClient, updateClient };
}
