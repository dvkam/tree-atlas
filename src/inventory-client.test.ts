import { afterEach, describe, expect, it, vi } from "vitest";
import type { Dataset } from "./domain.ts";
import type { InventoryQuery } from "./index-format.ts";

type Message = { id: number; kind: string };
class FakeWorker extends EventTarget {
  static last: FakeWorker | null = null;
  sent: Message[] = [];
  terminated = false;
  constructor() {
    super();
    FakeWorker.last = this;
  }
  postMessage(message: Message) {
    this.sent.push(message);
    if (message.kind === "init")
      queueMicrotask(() => this.respond({ id: message.id, kind: "ready" }));
  }
  respond(data: unknown) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
  terminate() {
    this.terminated = true;
  }
}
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
const result = { total: 1, items: [], markers: [], mapAggregated: false, elapsedMs: 1 };

async function open(mode?: string) {
  vi.stubEnv("VITE_INVENTORY_API", mode);
  vi.resetModules();
  vi.stubGlobal("Worker", FakeWorker);
  const { createInventorySession } = await import("./inventory-client.ts");
  const client = await createInventorySession("https://inventory.test/", dataset);
  const worker = FakeWorker.last;
  if (worker === null) throw new Error("No worker");
  return { client, worker };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("inventory client", () => {
  it("keeps static sessions free of service requests unless explicitly enabled", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal("fetch", fetch);
    for (const mode of [undefined, "0", "true"]) {
      const { client } = await open(mode);
      expect(client).not.toHaveProperty("subscribeFallback");
      client.dispose();
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("uses a pinned static worker when the opt-in service lacks an archived release", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetch);
    const { client, worker } = await open("1");
    expect(fetch.mock.calls.map(([url]) => (url instanceof URL ? url.href : null))).toContain(
      "https://inventory.test/api/v1/datasets/vienna/r2",
    );
    expect(worker.sent[0]).toMatchObject({ kind: "init", dataset });
    const switched = vi.fn<() => void>();
    client.subscribeFallback?.(switched);
    expect(switched).toHaveBeenCalledTimes(1);
    client.dispose();
  });

  it("withdraws an aborted request from the worker and ignores its late reply", async () => {
    const { client, worker } = await open();
    const controller = new AbortController();
    const pending = client.query(query, controller.signal);
    const sent = worker.sent.at(-1);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(worker.sent.at(-1)).toEqual({ id: sent?.id, kind: "cancel" });
    worker.respond({ id: sent?.id, kind: "result", result });
    const next = client.query(query);
    worker.respond({ id: worker.sent.at(-1)?.id, kind: "result", result });
    await expect(next).resolves.toEqual(result);
    expect(worker.terminated).toBe(false);
  });

  it("does not send a request whose signal is already aborted", async () => {
    const { client, worker } = await open();
    const count = worker.sent.length;
    await expect(client.suggest("ac", AbortSignal.abort())).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(worker.sent).toHaveLength(count);
  });

  it("rejects pending requests and stops the worker on an invalid response", async () => {
    const { client, worker } = await open();
    const pending = client.detail("one");
    worker.respond({ id: worker.sent.at(-1)?.id, kind: "record", tree: { invalid: true } });
    await expect(pending).rejects.toThrow("Invalid inventory worker response.");
    expect(worker.terminated).toBe(true);
  });
});
