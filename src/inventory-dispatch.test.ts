import { describe, expect, it } from "vitest";
import { createDispatcher } from "./inventory-dispatch.ts";
import type { InventorySession } from "./inventory.ts";
import type { InventoryQuery, InventoryResult } from "./index-format.ts";
import type { InventoryRequest, InventoryResponse } from "./inventory-protocol.ts";
import type { Dataset, Tree } from "./domain.ts";

const dataset: Dataset = {
  id: "vienna",
  city: "Vienna",
  country: "Austria",
  center: [16.4, 48.2],
  bounds: [15, 47, 18, 49],
  release: "r2",
  file: "releases/r2/vienna.json",
  sha256: "0".repeat(64),
  count: 1,
  fetchedAt: "2026-10-26T00:00:00.000Z",
  sourceUrl: "https://example.test",
  licenseUrl: "https://example.test",
  attribution: "Synthetic fixture",
  license: "test",
  coverage: "synthetic",
};
const query: InventoryQuery = {
  q: "",
  area: null,
  viewport: [16, 48, 17, 49],
  zoom: 12,
  offset: 0,
  limit: 30,
};
const result: InventoryResult = {
  total: 0,
  items: [],
  markers: [],
  mapAggregated: false,
  elapsedMs: 0,
};

function harness() {
  const tasks: (() => void)[] = [];
  const replies: InventoryResponse[] = [];
  const queries: string[] = [];
  let finishSpatial = () => {};
  let finishDetail: (tree: Tree | null) => void = () => {};
  const spatialReady = new Promise<void>((resolve) => {
    finishSpatial = resolve;
  });
  const session: InventorySession = {
    query(input) {
      queries.push(input.q);
      return result;
    },
    suggest: () => [],
    detail: () =>
      new Promise((resolve) => {
        finishDetail = resolve;
      }),
    dispose: () => {},
    spatialReady,
  };
  const dispatcher = createDispatcher(
    () => Promise.resolve(session),
    (response) => replies.push(response),
    (task) => tasks.push(task),
  );
  const send = (request: InventoryRequest) => dispatcher.receive(request);
  const drain = async () => {
    while (tasks.length > 0) {
      tasks.shift()?.();
      await Promise.resolve();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return {
    send,
    drain,
    replies,
    queries,
    finishSpatial,
    finishDetail: (tree: Tree | null) => finishDetail(tree),
    async init() {
      send({ id: 0, kind: "init", base: "https://inventory.test/", dataset: dataset });
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}

describe("worker request queue", () => {
  it("drops a superseded request that was cancelled before it started", async () => {
    const worker = harness();
    await worker.init();
    worker.send({ id: 1, kind: "query", query: { ...query, q: "a" } });
    worker.send({ id: 2, kind: "query", query: { ...query, q: "ab" } });
    worker.send({ id: 3, kind: "query", query: { ...query, q: "abc" } });
    worker.send({ id: 1, kind: "cancel" });
    worker.send({ id: 2, kind: "cancel" });
    await worker.drain();
    expect(worker.queries).toEqual(["abc"]);
    expect(worker.replies.map((reply) => [reply.id, reply.kind])).toEqual([
      [0, "ready"],
      [3, "result"],
    ]);
  });

  it("starts one search per task, so a cancel delivered between them still applies", async () => {
    const late = harness();
    await late.init();
    late.send({ id: 1, kind: "query", query: { ...query, q: "first" } });
    late.send({ id: 2, kind: "query", query: { ...query, q: "stale" } });
    // The first task runs; the cancel message is delivered before the next task.
    const run = late.drain();
    late.send({ id: 2, kind: "cancel" });
    await run;
    expect(late.queries).toEqual(["first"]);
  });

  it("parks area searches until geometry is ready without holding text searches", async () => {
    const worker = harness();
    await worker.init();
    worker.send({ id: 1, kind: "query", query: { ...query, q: "area", area: [16, 48, 17, 49] } });
    worker.send({ id: 2, kind: "query", query: { ...query, q: "text" } });
    worker.send({
      id: 3,
      kind: "query",
      query: { ...query, q: "cancelled area", area: [16, 48, 17, 49] },
    });
    await worker.drain();
    expect(worker.queries).toEqual(["text"]);
    worker.send({ id: 3, kind: "cancel" });
    worker.finishSpatial();
    await worker.drain();
    await worker.drain();
    expect(worker.queries).toEqual(["text", "area"]);
    expect(
      worker.replies.filter((reply) => reply.kind === "result").map((reply) => reply.id),
    ).toEqual([2, 1]);
  });

  it("does not reply to a detail download that was cancelled while in flight", async () => {
    const worker = harness();
    await worker.init();
    worker.send({ id: 1, kind: "detail", sourceId: "one" });
    await worker.drain();
    worker.send({ id: 1, kind: "cancel" });
    worker.finishDetail(null);
    await worker.drain();
    expect(worker.replies.map((reply) => reply.kind)).toEqual(["ready"]);
  });
});
