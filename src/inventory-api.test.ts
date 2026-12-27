import { afterEach, describe, expect, it, vi } from "vitest";
import type { Dataset, Tree } from "./domain.ts";
import type { InventoryQuery, InventoryResult, MapGroup } from "./index-format.ts";
import { openApiInventory } from "./inventory-api.ts";
import type { InventoryClient } from "./inventory-client.ts";
import { z } from "./validation.ts";

const base = "https://atlas.test/nested/data/";
const dataset: Dataset = {
  id: "porto",
  city: "Porto",
  country: "Portugal",
  center: [-8.6, 41.15],
  bounds: [-9, 41, -8, 42],
  release: "porto-fixed",
  file: "releases/porto-fixed/porto.json",
  sha256: "a".repeat(64),
  count: 2,
  locatedCount: 2,
  fetchedAt: "2026-10-26T00:00:00.000Z",
  sourceUrl: "https://example.test/",
  licenseUrl: "https://example.test/",
  attribution: "Synthetic fixture",
  license: "test",
  coverage: "synthetic",
};
const pin = { dataset: dataset.id, release: dataset.release };
const profile = {
  species: { records: 2, example: "Acer campestre" },
  tag: { records: 0, example: null },
  location: { records: 0, example: null },
};
const sidecar = { release: dataset.release, sha256: dataset.sha256, profile };
const query: InventoryQuery = {
  q: "",
  area: null,
  viewport: dataset.bounds,
  zoom: 13,
  offset: 0,
  limit: 1,
};
const item = {
  dataset: dataset.id,
  sourceId: "0",
  position: dataset.center,
  scientificName: "Acer campestre",
  tag: null,
  location: null,
  commonName: null,
};
const tree: Tree = {
  ...item,
  idScope: "stable",
  crown: { kind: "unknown" },
  height: { kind: "unknown" },
  circumference: { kind: "unknown" },
  age: null,
  status: "existing",
  plantingYear: null,
  plantingEstimated: false,
  observedAt: null,
};
const cluster = {
  kind: "cluster",
  id: 0,
  cell: "0:0",
  position: dataset.center,
  count: 2,
  zoom: 14,
  members: true,
};
const page = { total: 2, items: [item], elapsedMs: 1 };
const answer = {
  ...pin,
  ...page,
  locatedTotal: 2,
  viewportLocatedTotal: 2,
  markers: [cluster],
  mapAggregated: true,
  spatialReady: true,
};
function groupFrom(result: InventoryResult): MapGroup {
  const marker = result.markers[0];
  if (marker?.kind !== "cluster" || !marker.members) throw new Error("Missing test cluster");
  return { id: marker.id, part: marker.part ?? null };
}

type Request = { path: string; body: Record<string, unknown>; signal: AbortSignal };
function serve(
  answerFor: (request: Request) => Response | Promise<Response>,
  overrides?: {
    descriptor?: Response;
    sidecar?: Response;
  },
) {
  const calls: Request[] = [];
  vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
    if (url.origin !== "https://atlas.test" || init.mode !== "same-origin" || !init.signal)
      throw new Error("Unexpected origin or missing cancellation");
    if (url.pathname === "/api/v1/datasets/porto/porto-fixed")
      return overrides?.descriptor ?? Response.json(dataset);
    if (url.pathname === "/nested/data/profiles-v1/porto-fixed.json")
      return overrides?.sidecar ?? Response.json(sidecar);
    if (init.method !== "POST" || typeof init.body !== "string")
      throw new Error("Expected JSON POST");
    const body = z.record(z.string(), z.unknown()).parse(JSON.parse(init.body));
    const request = { path: url.pathname, signal: init.signal, body };
    calls.push(request);
    return answerFor(request);
  });
  return calls;
}
function makeWorker() {
  const client = {
    query: vi.fn<InventoryClient["query"]>(async () => ({
      ...page,
      markers: [],
      mapAggregated: false,
    })),
    detail: vi.fn<InventoryClient["detail"]>(async () => null),
    suggest: vi.fn<InventoryClient["suggest"]>(async () => []),
    dispose: vi.fn<InventoryClient["dispose"]>(),
    subscribeSpatial: (listener) => {
      listener(null);
      return () => {};
    },
  } satisfies InventoryClient;
  return Object.assign(
    vi.fn<(signal: AbortSignal) => Promise<InventoryClient>>(async () => client),
    { client },
  );
}
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("opt-in inventory client", () => {
  it("pins metadata, profile, suggestions and opaque record IDs to the selected release", async () => {
    const suggestions = [{ text: "Acer campestre", field: "species" }];
    const calls = serve(({ path, body }) =>
      path.endsWith("suggest")
        ? Response.json({ values: suggestions })
        : Response.json({ tree: body["sourceId"] === "0" ? tree : null }),
    );
    const worker = makeWorker();
    const client = await openApiInventory(base, dataset, worker);
    const ready = vi.fn<(error: string | null) => void>();
    client.subscribeSpatial(ready);
    expect(ready).toHaveBeenCalledWith(null);
    expect(client.profile).toEqual(profile);
    await expect(client.suggest("Acer")).resolves.toEqual(suggestions);
    await expect(client.detail("0")).resolves.toEqual(tree);
    await expect(client.detail("a/0?")).resolves.toBeNull();
    expect(calls.map(({ path, body }) => [path, body])).toEqual([
      ["/api/v1/suggest", { ...pin, q: "Acer" }],
      ["/api/v1/detail", { ...pin, sourceId: "0" }],
      ["/api/v1/detail", { ...pin, sourceId: "a/0?" }],
    ]);
    expect(worker).not.toHaveBeenCalled();
    client.dispose();
  });

  it("uses the service defaults for an unfiltered first page without a viewport", async () => {
    const calls = serve(() =>
      Response.json({
        ...answer,
        viewportLocatedTotal: 0,
        mapAggregated: false,
        markers: [],
        items: [item, { ...item, sourceId: "1" }],
      }),
    );
    const worker = makeWorker();
    const client = await openApiInventory(base, dataset, worker);
    await client.query({ ...query, limit: 30, viewport: null });
    expect(calls[0]?.body).toEqual({ ...pin, zoom: 13 });
    expect(worker).not.toHaveBeenCalled();
    client.dispose();
  });

  it("omits a paging flag that costs more than an empty marker array", async () => {
    const calls = serve(({ body }) =>
      Response.json({
        ...answer,
        viewportLocatedTotal: 0,
        mapAggregated: false,
        markers: [],
        items: [{ ...item, sourceId: String(z.number().parse(body["offset"] ?? 0)) }],
      }),
    );
    const worker = makeWorker();
    const client = await openApiInventory(base, dataset, worker);
    const empty = { ...query, viewport: [1, 2, 3, 4] as [number, number, number, number] };
    await client.query(empty);
    const nextPage = await client.query({ ...empty, offset: 1 });
    expect(nextPage.items[0]?.sourceId).toBe("1");
    expect(nextPage.markers).toEqual([]);
    expect(calls[1]?.body["includeMarkers"]).toBeUndefined();
    expect(worker).not.toHaveBeenCalled();
    client.dispose();
  });

  it("keeps the previous markers only for an exact release, filter and camera match", async () => {
    const calls = serve(({ body }) =>
      Response.json({
        ...answer,
        ...(body["viewport"] == null
          ? { viewportLocatedTotal: 0, mapAggregated: false, markers: [] }
          : {}),
        ...(body["includeMarkers"] === false
          ? { markers: undefined, items: [{ ...item, sourceId: "1" }] }
          : {}),
      }),
    );
    const worker = makeWorker();
    const client = await openApiInventory(base, dataset, worker);
    const first = await client.query(query);
    const second = await client.query({ ...query, offset: 1 });
    expect(second.markers).toBe(first.markers);
    expect(second.items[0]?.sourceId).toBe("1");
    const search = { ...query, q: "Acer" };
    await client.query(search);
    await client.query({ ...search, area: dataset.bounds });
    await client.query({ ...search, area: dataset.bounds, zoom: 19 });
    const outside = await client.query({
      ...search,
      area: dataset.bounds,
      zoom: 19,
      viewport: null,
    });
    expect(outside.markers).toEqual([]);
    expect(outside.total).toBe(2);
    expect(calls.map(({ body }) => body["includeMarkers"] ?? true)).toEqual([
      true,
      false,
      true,
      true,
      true,
      true,
    ]);
    expect(calls[0]?.body).toEqual({ ...pin, viewport: query.viewport, zoom: 13, limit: 1 });
    expect(calls[1]?.body).toEqual({
      ...pin,
      viewport: query.viewport,
      zoom: 13,
      limit: 1,
      offset: 1,
      includeMarkers: false,
    });
    expect(worker).not.toHaveBeenCalled();
    client.dispose();
  });

  it("pages the original cell after zoom or pan, even when the new grid reuses ID zero", async () => {
    const calls = serve(({ path, body }) => {
      if (path.endsWith("cluster-members"))
        return Response.json({
          ...page,
          items: [{ ...item, sourceId: String(z.number().parse(body["offset"] ?? 0)) }],
        });
      return Response.json({
        ...answer,
        markers: [{ ...cluster, cell: body["zoom"] === 19 ? "1:2" : "0:0" }],
      });
    });
    const worker = makeWorker();
    const client = await openApiInventory(base, dataset, worker);
    const group = groupFrom(await client.query(query));
    expect(group.id).toBe(0);
    const zoomed: InventoryQuery = {
      ...query,
      viewport: [-8.7, 41.1, -8.5, 41.3],
      zoom: 19,
      group,
    };
    const first = await client.query(zoomed);
    const other = groupFrom(first);
    expect(other.id).toBe(group.id);
    expect(other.part).not.toBe(group.part);
    const second = await client.query({ ...zoomed, offset: 1 });
    expect(second.items[0]?.sourceId).toBe("1");
    await client.query({ ...zoomed, group: other });
    const { group: _active, ...current } = zoomed;
    expect(
      calls.filter(({ path }) => path.endsWith("cluster-members")).map(({ body }) => body),
    ).toEqual([
      { ...pin, ...query, cell: "0:0" },
      { ...pin, ...query, cell: "0:0", offset: 1 },
      { ...pin, ...current, cell: "1:2" },
    ]);
    expect(calls.filter(({ path }) => path.endsWith("query"))).toHaveLength(2);
    await expect(client.query({ ...zoomed, q: "changed" })).rejects.toThrow("no longer available");
    await expect(client.query({ ...zoomed, group: { id: 0, part: null } })).rejects.toThrow(
      "no longer available",
    );
    expect(worker).not.toHaveBeenCalled();
    client.dispose();
  });

  it("reuses just verified release metadata for a minute, with fresh requests on retry and expiry", async () => {
    const source = { ...dataset };
    const worker = makeWorker();
    const reopen = () => openApiInventory(base, source, worker, undefined, "reuse");
    const now = vi.spyOn(performance, "now").mockReturnValue(100);
    try {
      serve(() => Response.json(answer));
      const first = await reopen();
      first.dispose();
      const miss = () =>
        serve(() => Response.json(answer), {
          descriptor: Response.json({ ...dataset, count: dataset.count + 1 }),
        });
      miss();
      const second = await reopen();
      expect(second).not.toBe(first);
      expect(second.profile).toEqual(profile);
      second.dispose();
      await expect(openApiInventory(base, source, worker)).rejects.toThrow("published release");
      miss();
      await expect(
        openApiInventory(base, { ...source }, worker, undefined, "reuse"),
      ).rejects.toThrow("published release");
      miss();
      now.mockReturnValue(60100);
      await expect(reopen()).rejects.toThrow("published release");
      serve(() => Response.json(answer));
      (await reopen()).dispose();
      source.count++;
      await expect(reopen()).rejects.toThrow("published release");
    } finally {
      now.mockRestore();
    }
  });

  it("invalidates metadata on service fallback and honours already aborted return visits", async () => {
    const source = { ...dataset };
    const worker = makeWorker();
    const reopen = (signal?: AbortSignal) =>
      openApiInventory(base, source, worker, signal, "reuse");
    serve(() => new Response(null, { status: 503 }));
    const first = await reopen();
    await expect(reopen(AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    await first.suggest("Acer");
    first.dispose();
    serve(() => Response.json(answer), {
      descriptor: Response.json({ ...dataset, count: dataset.count + 1 }),
    });
    await expect(reopen()).rejects.toThrow("published release");
  });

  it("rejects a stale descriptor or profile before enabling the service", async () => {
    for (const options of [
      { descriptor: Response.json({ ...dataset, release: "porto-other" }) },
      { descriptor: Response.json({ ...dataset, sha256: "0".repeat(64) }) },
      { sidecar: Response.json({ ...sidecar, release: "porto-other" }) },
      { sidecar: Response.json({ ...sidecar, sha256: "0".repeat(64) }) },
    ]) {
      serve(() => Response.json(answer), options);
      await expect(openApiInventory(base, dataset, makeWorker())).rejects.toThrow(
        "published release",
      );
    }
  });

  it("falls back once on a bad page, invalid counts, wrong identity, or an offline service", async () => {
    for (const response of [
      () => Response.json({ ...answer, release: "other" }),
      () => Response.json({ ...answer, dataset: "vienna" }),
      () => Response.json({ ...answer, items: [{ ...item, dataset: "vienna" }] }),
      () => Response.json({ ...answer, viewportLocatedTotal: 1 }),
      () => Response.json({ ...answer, markers: undefined }),
      () => new Response(null, { status: 503 }),
      () => Response.error(),
    ]) {
      const calls = serve(response);
      const worker = makeWorker();
      const client = await openApiInventory(base, dataset, worker);
      const switched = vi.fn<() => void>();
      const ready = vi.fn<(error: string | null) => void>();
      client.subscribeFallback?.(switched);
      client.subscribeSpatial(ready);
      await expect(client.query(query)).resolves.toMatchObject({ markers: [] });
      await client.detail("1");
      expect(calls).toHaveLength(1);
      expect(worker).toHaveBeenCalledTimes(1);
      expect(switched).toHaveBeenCalledTimes(1);
      expect(ready).toHaveBeenCalledTimes(2);
      const late = vi.fn<() => void>();
      client.subscribeFallback?.(late);
      expect(late).toHaveBeenCalledTimes(1);
      client.dispose();
    }
  });

  it("can retry a failed worker startup without returning to a failing service", async () => {
    const calls = serve(() => new Response(null, { status: 503 }));
    const worker = makeWorker();
    worker.mockRejectedValueOnce(new Error("Static data unavailable"));
    const client = await openApiInventory(base, dataset, worker);
    const switched = vi.fn<() => void>();
    client.subscribeFallback?.(switched);
    await expect(client.query(query)).rejects.toThrow("Static data unavailable");
    await expect(client.query(query)).resolves.toMatchObject({ markers: [] });
    expect(worker).toHaveBeenCalledTimes(2);
    expect(switched).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(1);
    client.dispose();
  });

  it("never passes a service group to the worker after a failed member request", async () => {
    serve(({ path }) =>
      path.endsWith("query") ? Response.json(answer) : new Response(null, { status: 504 }),
    );
    const worker = makeWorker();
    const client = await openApiInventory(base, dataset, worker);
    const group = groupFrom(await client.query(query));
    await expect(client.query({ ...query, group })).rejects.toThrow("no longer available");
    await expect(client.query({ ...query, group })).rejects.toThrow("no longer available");
    const local = worker.client;
    expect(local.query).not.toHaveBeenCalled();
    await client.query({ ...query, group: { id: 0, part: 0 } });
    expect(local.query).toHaveBeenCalledTimes(1);
    client.dispose();
  });

  it("does not deliver an unrelated record or malformed suggestions", async () => {
    for (const load of [
      (client: InventoryClient) => client.detail("another"),
      (client: InventoryClient) => client.suggest("Acer"),
    ]) {
      serve(() => Response.json({ tree, values: [{ text: "wrong", field: "other" }] }));
      const worker = makeWorker();
      const client = await openApiInventory(base, dataset, worker);
      expect(await load(client)).not.toEqual(tree);
      expect(worker).toHaveBeenCalledTimes(1);
      client.dispose();
    }
  });

  it("starts just one fallback worker and cancels individual requests during its startup", async () => {
    serve(() => new Response(null, { status: 503 }));
    const opening = Promise.withResolvers<InventoryClient>();
    const started = Promise.withResolvers<void>();
    const worker = vi.fn<(signal: AbortSignal) => Promise<InventoryClient>>(() => opening.promise);
    const client = await openApiInventory(base, dataset, worker);
    client.subscribeFallback?.(() => started.resolve());
    const abort = new AbortController();
    const search = client.query(query, abort.signal);
    await started.promise;
    const detail = client.detail("1");
    abort.abort();
    await expect(search).rejects.toMatchObject({ name: "AbortError" });
    opening.resolve(makeWorker().client);
    await expect(detail).resolves.toBeNull();
    expect(worker).toHaveBeenCalledTimes(1);
    client.dispose();
    expect(worker.mock.calls[0]?.[0].aborted).toBe(true);
  });

  it("cancels superseded queries without activating fallback or caching a late response", async () => {
    const pending = Promise.withResolvers<Response>();
    const calls = serve(async () => (await pending.promise).clone());
    const worker = makeWorker();
    const client = await openApiInventory(base, dataset, worker);
    const abort = new AbortController();
    const request = client.query(query, abort.signal);
    abort.abort();
    pending.resolve(Response.json(answer));
    await expect(request).rejects.toMatchObject({ name: "AbortError" });
    expect(calls[0]?.signal.aborted).toBe(true);
    await client.query(query);
    expect(calls[1]?.body["includeMarkers"]).toBeUndefined();
    client.dispose();
    await expect(client.suggest("abc")).rejects.toMatchObject({ name: "AbortError" });
    expect(worker).not.toHaveBeenCalled();
  });
});
