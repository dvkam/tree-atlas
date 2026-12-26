import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, test } from "vitest";
import { retireInventory } from "./inventory-cache.ts";

test("retiring a client releases its pages and details without evicting observers or other clients", () => {
  const cache = new QueryClient();
  const pinned = ["inventory-detail", "old", "city:one", false];
  const keep = [
    pinned,
    ["quality-v1", "old"],
    ["inventory-detail", "other", "city:two", true],
    ["inventory-query", "new", "city", 0],
  ];
  const discard = [
    ["inventory-query", "old", "city", 0],
    ["inventory-query", "old", "city", 30],
    ["inventory-detail", "old", "city:two", true],
  ];
  for (const key of [...keep, ...discard]) cache.setQueryData(key, 1);
  const observer = new QueryObserver(cache, { queryKey: pinned, enabled: false });
  const unsubscribe = observer.subscribe(() => {});
  try {
    retireInventory(cache, "old");
    for (const key of keep) expect(cache.getQueryData(key)).toBe(1);
    for (const key of discard) expect(cache.getQueryData(key)).toBeUndefined();
  } finally {
    unsubscribe();
    cache.clear();
  }
});
