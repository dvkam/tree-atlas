import type { Dataset, Tree } from "./domain.ts";
import type { InventoryQuery, InventoryResult } from "./index-format.ts";
import type { Suggestion } from "./suggest.ts";
import type { SearchProfile } from "./search-profile.ts";
import { inventoryResponseSchema } from "./inventory-protocol.ts";
import type { InventoryRequest, InventoryResponse } from "./inventory-protocol.ts";

declare global {
  interface ImportMetaEnv {
    readonly VITE_INVENTORY_API?: string;
    readonly VITE_COMPACT_GEOMETRY?: string;
  }
}

export interface InventoryClient {
  query(query: InventoryQuery, signal?: AbortSignal): Promise<InventoryResult>;
  suggest(text: string, signal?: AbortSignal): Promise<Suggestion[]>;
  detail(sourceId: string, signal?: AbortSignal): Promise<Tree | null>;
  /** What text search can match in this release; null when the worker did not say. */
  readonly profile?: SearchProfile | null;
  /** Fires once on a switch to local search, also for a late subscriber. */
  subscribeFallback?(listener: () => void): () => void;
  dispose(): void;
  subscribeSpatial(listener: (error: string | null) => void): () => void;
}

// The Pages build excludes the service adapter.
export const createInventorySession =
  import.meta.env.VITE_INVENTORY_API === "1"
    ? async (base: string, dataset: Dataset, signal?: AbortSignal): Promise<InventoryClient> => {
        signal?.throwIfAborted();
        try {
          const { openApiInventory } = await import("./inventory-api.ts");
          return await openApiInventory(
            base,
            dataset,
            (lifetime) => createWorkerSession(base, dataset, lifetime),
            signal,
            "reuse",
          );
        } catch {
          // This also covers a missing client chunk or an archived release absent from the API.
          signal?.throwIfAborted();
          const worker = await createWorkerSession(base, dataset, signal);
          return {
            ...worker,
            subscribeFallback(listener) {
              listener();
              return () => {};
            },
          };
        }
      }
    : createWorkerSession;

/** Each active city owns one worker; disposing it releases the index and cancels pending requests. */
async function createWorkerSession(
  base: string,
  dataset: Dataset,
  signal?: AbortSignal,
): Promise<InventoryClient> {
  signal?.throwIfAborted();
  const worker = new Worker(new URL("./inventory.worker.ts", import.meta.url), { type: "module" });
  const pending = new Map<
    number,
    { resolve: (response: InventoryResponse) => void; reject: (reason: Error) => void }
  >();
  let nextId = 0;
  let disposed = false;
  const spatialListeners = new Set<(error: string | null) => void>();
  let spatialStatus: { error: string | null } | undefined;
  function dispose(reason: Error = new DOMException("Inventory session disposed", "AbortError")) {
    if (disposed) return;
    disposed = true;
    worker.terminate();
    signal?.removeEventListener("abort", abort);
    for (const waiter of pending.values()) waiter.reject(reason);
    pending.clear();
    spatialListeners.clear();
  }
  const abort = () => dispose();
  signal?.addEventListener("abort", abort, { once: true });
  worker.addEventListener("error", () =>
    dispose(new Error("Inventory worker failed. Reload this city to try again.")),
  );
  worker.addEventListener("messageerror", () =>
    dispose(new Error("Inventory worker response could not be read.")),
  );
  worker.addEventListener("message", (event: MessageEvent<unknown>) => {
    const parsed = inventoryResponseSchema.safeParse(event.data);
    if (!parsed.success) {
      dispose(new Error("Invalid inventory worker response."));
      return;
    }
    const response = parsed.data;
    if (response.kind === "spatial") {
      spatialStatus = { error: response.error };
      for (const listener of spatialListeners) listener(response.error);
      return;
    }
    const waiter = pending.get(response.id);
    if (!waiter) return;
    pending.delete(response.id);
    if (response.kind === "error") waiter.reject(new Error(response.message));
    else waiter.resolve(response);
  });
  /** An aborted request is withdrawn from the worker queue if it has not started yet. */
  function call(request: InventoryRequest, cancel?: AbortSignal): Promise<InventoryResponse> {
    if (disposed)
      return Promise.reject(new DOMException("Inventory session disposed", "AbortError"));
    if (cancel?.aborted === true)
      return Promise.reject(new DOMException("Inventory request cancelled", "AbortError"));
    return new Promise((resolve, reject) => {
      const withdraw = () => {
        if (!pending.delete(request.id)) return;
        reject(new DOMException("Inventory request cancelled", "AbortError"));
        if (!disposed) worker.postMessage({ id: request.id, kind: "cancel" });
      };
      pending.set(request.id, {
        resolve: (response) => {
          cancel?.removeEventListener("abort", withdraw);
          resolve(response);
        },
        reject: (reason) => {
          cancel?.removeEventListener("abort", withdraw);
          reject(reason);
        },
      });
      cancel?.addEventListener("abort", withdraw, { once: true });
      try {
        worker.postMessage(request);
      } catch (error) {
        pending.delete(request.id);
        cancel?.removeEventListener("abort", withdraw);
        reject(error);
      }
    });
  }
  try {
    const ready = await call({ id: nextId++, kind: "init", base, dataset });
    if (ready.kind !== "ready") throw new Error("Inventory worker did not initialize.");
    return {
      profile: ready.profile ?? null,
      subscribeSpatial(listener) {
        spatialListeners.add(listener);
        if (spatialStatus !== undefined) listener(spatialStatus.error);
        return () => {
          spatialListeners.delete(listener);
        };
      },
      async query(query, cancel) {
        const response = await call({ id: nextId++, kind: "query", query }, cancel);
        if (response.kind !== "result") throw new Error("Unexpected inventory result.");
        return response.result;
      },
      async suggest(text, cancel) {
        const response = await call({ id: nextId++, kind: "suggest", text }, cancel);
        if (response.kind !== "suggestions") throw new Error("Unexpected suggestions result.");
        return response.values;
      },
      async detail(sourceId, cancel) {
        const response = await call({ id: nextId++, kind: "detail", sourceId }, cancel);
        if (response.kind !== "record") throw new Error("Unexpected detail result.");
        return response.tree;
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
