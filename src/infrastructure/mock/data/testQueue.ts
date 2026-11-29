// =========================================================================
// testQueue — flattened queue entity for the approval page
// =========================================================================
// Backend ref: docs/SUPERADMIN_API.md
//   GET /superadmin/tests/queue → Paginated<TestQueueItem>

import type { Test } from "./samples";
import { mockAnalysts } from "./analysts";

export interface TestQueueItem {
  test: Test;
  sample: {
    id: string;
    clientName: string;
    sampleType: string;
    priority: string;
    status: string;
  };
  analyst: {
    id: string;
    name: string;
    email: string;
  } | null;
}

/**
 * Lookup analyst by id. Falls back to a stub if the id isn't in mockAnalysts
 * (some seed data uses analyst names instead of ids — tolerate that).
 */
export function lookupAnalyst(idOrName: string): TestQueueItem["analyst"] {
  const a = mockAnalysts.find(
    (x) => x.id === idOrName || x.name === idOrName || x.nameAr === idOrName,
  );
  if (a) {
    return { id: a.id, name: a.name, email: a.email };
  }
  // Stub for unknown analyst names — keeps the queue rendering useful even
  // for legacy data that uses names like "Tariq masum" instead of "A002".
  return { id: idOrName, name: idOrName, email: `${idOrName.toLowerCase().replace(/\s+/g, ".")}@greenlablims.sa` };
}
