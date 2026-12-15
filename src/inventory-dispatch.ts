import type { InventorySession } from "./inventory.ts";
import type { InventoryRequest, InventoryResponse } from "./inventory-protocol.ts";

type Work = Exclude<InventoryRequest, { kind: "init" } | { kind: "cancel" }>;
export type Dispatcher = { receive(request: InventoryRequest): void; pending(): number };

/**
 * Searches are synchronous and can take seconds on large inventories, so requests are queued
 * and started one at a time. `schedule` must let already-delivered messages run first
 * (a macrotask in the worker), so a cancel that arrives during one search removes later
 * superseded requests before they start. Detail downloads and area queries that wait for
 * geometry do not hold the queue.
 */
export function createDispatcher(
  open: (request: Extract<InventoryRequest, { kind: "init" }>) => Promise<InventorySession>,
  reply: (response: InventoryResponse) => void,
  schedule: (task: () => void) => void = (task) => setTimeout(task, 0),
): Dispatcher {
  let session: InventorySession | null = null;
  let initializing = false;
  let spatial = false;
  const queue: Work[] = [];
  /** Requests that left the queue but have not replied: detail downloads and parked queries. */
  const waiting = new Set<number>();
  const cancelled = new Set<number>();
  let scheduled = false;

  function failure(id: number, error: unknown): InventoryResponse {
    return {
      id,
      kind: "error",
      message: error instanceof Error ? error.message : "Inventory request failed.",
    };
  }
  function fail(id: number, error: unknown) {
    reply(failure(id, error));
  }
  function next() {
    if (scheduled || queue.length === 0) return;
    scheduled = true;
    schedule(() => {
      scheduled = false;
      const request = queue.shift();
      if (request !== undefined) run(request);
      next();
    });
  }
  function settle(id: number, response: () => InventoryResponse) {
    waiting.delete(id);
    if (!cancelled.delete(id)) reply(response());
  }
  function run(request: Work) {
    if (cancelled.delete(request.id)) return;
    try {
      if (session === null) throw new Error("Inventory session is not ready.");
      const active = session;
      switch (request.kind) {
        case "query":
          if (request.query.area !== null && !spatial) {
            // Wait outside the queue; text queries continue meanwhile.
            waiting.add(request.id);
            void Promise.resolve(active.spatialReady).then(
              () => {
                waiting.delete(request.id);
                queue.push(request);
                next();
              },
              (error: unknown) => settle(request.id, () => failure(request.id, error)),
            );
            return;
          }
          reply({ id: request.id, kind: "result", result: active.query(request.query) });
          return;
        case "suggest":
          reply({ id: request.id, kind: "suggestions", values: active.suggest(request.text) });
          return;
        case "detail":
          waiting.add(request.id);
          void active.detail(request.sourceId).then(
            (tree) => settle(request.id, () => ({ id: request.id, kind: "record", tree })),
            (error: unknown) => settle(request.id, () => failure(request.id, error)),
          );
          return;
      }
    } catch (error) {
      fail(request.id, error);
    }
  }
  async function init(request: Extract<InventoryRequest, { kind: "init" }>) {
    try {
      if (initializing || session !== null)
        throw new Error("Inventory session already initialized.");
      initializing = true;
      session = await open(request);
      reply(
        session.profile === undefined
          ? { id: request.id, kind: "ready" }
          : { id: request.id, kind: "ready", profile: session.profile },
      );
      if (session.spatialReady === undefined) spatial = true;
      void Promise.resolve(session.spatialReady).then(
        () => {
          spatial = true;
          reply({ id: 0, kind: "spatial", error: null });
        },
        (error: unknown) =>
          reply({
            id: 0,
            kind: "spatial",
            error: error instanceof Error ? error.message : "Exact map search could not load.",
          }),
      );
      next();
    } catch (error) {
      initializing = false;
      fail(request.id, error);
    }
  }
  return {
    receive(request) {
      if (request.kind === "init") {
        void init(request);
        return;
      }
      if (request.kind === "cancel") {
        const queued = queue.findIndex((item) => item.id === request.id);
        if (queued >= 0) queue.splice(queued, 1);
        else if (waiting.has(request.id)) cancelled.add(request.id);
        return;
      }
      queue.push(request);
      if (session !== null) next();
    },
    pending: () => queue.length,
  };
}
