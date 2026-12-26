import type { QueryClient } from "@tanstack/react-query";

// An API client owns its cluster tokens. A later visit gets a fresh identity,
// so even the same release can never reuse the retired client's pages or detail.
export function retireInventory(client: QueryClient, session: string) {
  client.removeQueries({
    predicate: (query) =>
      query.getObserversCount() === 0 &&
      (query.queryKey[0] === "inventory-query" || query.queryKey[0] === "inventory-detail") &&
      query.queryKey[1] === session,
  });
}
