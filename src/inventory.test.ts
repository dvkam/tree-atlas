import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { beforeAll, afterAll, afterEach, describe, expect, it, vi } from "vitest";
import Supercluster from "supercluster";
import { loadInventory } from "./inventory.ts";
import type { Dataset, Tree } from "./domain.ts";
import { maxMapZoom } from "./index-format.ts";
import type { CompactIndex, IndexDescriptor, InventoryQuery, IndexRow } from "./index-format.ts";

const base = "https://inventory.test/data/";
const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
const tree: Tree = {
  dataset: "vienna",
  sourceId: "one",
  idScope: "release",
  position: [16.4, 48.2],
  tag: "12",
  scientificName: "Acer campestre",
  commonName: "Feldahorn",
  location: "Außerhalb",
  height: { kind: "unknown" },
  crown: { kind: "unknown" },
  circumference: { kind: "unknown" },
  plantingYear: null,
  plantingEstimated: false,
  age: null,
  observedAt: null,
  status: "unknown",
};
const query: InventoryQuery = {
  q: "",
  area: null,
  viewport: [-180, -90, 180, 90],
  zoom: 13,
  offset: 0,
  limit: 30,
};
const index: CompactIndex = {
  version: 2,
  dataset: "vienna",
  release: "r2",
  strings: ["12", "Acer campestre", "Feldahorn", "Außerhalb"],
  rows: [
    ["one", 16.4, 48.2, 0, 1, 2, 3, 0],
    ["two", 16.5, 48.3, -1, 1, 2, 3, 0],
    ["three", 16.6, 48.4, -1, 1, 2, 3, 0],
  ],
};
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

function serve(input: CompactIndex = index) {
  const indexBytes = gzipSync(JSON.stringify(input));
  const trees = input.rows.map((row): Tree => ({
    ...tree,
    sourceId: row[0],
    position: row[1] === null || row[2] === null ? null : [row[1], row[2]],
    tag: row[3] === -1 ? null : "12",
  }));
  const detailBytes = gzipSync(
    JSON.stringify({ version: 1, dataset: "vienna", release: "r2", trees }),
  );
  const descriptor: IndexDescriptor = {
    version: 2,
    dataset: "vienna",
    release: "r2",
    index: {
      file: "releases/r2/index.bin",
      sha256: hash(indexBytes),
      count: input.rows.length,
    },
    details: [{ file: "releases/r2/detail0.bin", sha256: hash(detailBytes), count: trees.length }],
  };
  const text = JSON.stringify(descriptor);
  const dataset: Dataset = {
    id: "vienna",
    city: "Vienna",
    country: "Austria",
    center: [16.4, 48.2],
    bounds: [15, 47, 18, 49],
    release: "r2",
    file: "releases/r2/vienna.json",
    sha256: hash(text),
    count: input.rows.length,
    fetchedAt: "2026-10-26T00:00:00.000Z",
    sourceUrl: "https://example.test",
    licenseUrl: "https://example.test",
    attribution: "Synthetic fixture",
    license: "test",
    coverage: "synthetic",
  };
  let detailRequests = 0;
  server.use(
    http.get(`${base}${dataset.file}`, () => new HttpResponse(text)),
    http.get(`${base}${descriptor.index.file}`, () => new HttpResponse(new Uint8Array(indexBytes))),
    http.get(`${base}${descriptor.details[0]?.file}`, () => {
      detailRequests++;
      return new HttpResponse(new Uint8Array(detailBytes));
    }),
  );
  return { dataset, descriptor, detailRequests: () => detailRequests };
}

describe("full inventory published catalogue", () => {
  it("searches the full index outside the previous pilot window and fetches detail only on demand", async () => {
    const fixture = serve();
    const catalogue = await loadInventory(base, fixture.dataset);
    expect(catalogue.query({ ...query, q: "außerhalb" }).total).toBe(3);
    expect(catalogue.query({ ...query, q: "three" }).items.map((item) => item.sourceId)).toEqual([
      "three",
    ]);
    expect(fixture.detailRequests()).toBe(0);
    expect((await catalogue.detail("three"))?.position).toEqual([16.6, 48.4]);
    expect((await catalogue.detail("one"))?.tag).toBe("12");
    expect(fixture.detailRequests()).toBe(1);
    catalogue.dispose();
  });

  it("folds the index and the query with the same locale-independent normaliser", async () => {
    const fixture = serve();
    const catalogue = await loadInventory(base, fixture.dataset);
    for (const text of ["ausserhalb", "AUSSERHALB", "Außerhalb", "auẞerhalb", "  außerhalb "])
      expect(catalogue.query({ ...query, q: text }).total).toBe(3);
    catalogue.dispose();
  });

  it("searches substrings of decimal IDs without discarding zeros or rounding long IDs", async () => {
    const ids = ["0", "0001", "001", "1", "100", "900719925474099312345"];
    const rows = ids.map((id): IndexRow => [id, 16.4, 48.2, -1, 1, 2, 3, 0]);
    const fixture = serve({ ...index, rows });
    const catalogue = await loadInventory(base, fixture.dataset);
    const search = (q: string) =>
      catalogue.query({ ...query, q }).items.map((item) => item.sourceId);
    expect(search(" ００１ ")).toEqual(["0001", "001"]);
    expect(search("1")).toEqual(ids.slice(1));
    expect(search("099312")).toEqual(["900719925474099312345"]);
    expect(search("Acer")).toEqual(ids);
    for (const id of ids) expect((await catalogue.detail(id))?.sourceId).toBe(id);
    expect(await catalogue.detail("00001")).toBeNull();
    expect(await catalogue.detail("900719925474099312344")).toBeNull();
    catalogue.dispose();
  });

  it("preserves publisher order and raw identity even when IDs normalize to the same spelling", async () => {
    const unusual = ["Å-42", "__proto__", "A\u030A-42", "constructor", "🌳", "000", "ß\u0000ß"];
    for (const ids of [unusual, unusual.toSorted()]) {
      const rows = ids.map((id): IndexRow => [id, 16.4, 48.2, -1, 1, 2, 3, 0]);
      const fixture = serve({ ...index, rows });
      const catalogue = await loadInventory(base, fixture.dataset);
      const search = (q: string) =>
        catalogue.query({ ...query, q }).items.map((item) => item.sourceId);
      expect(search("")).toEqual(ids);
      expect(search("a-42")).toEqual(ids.filter((id) => id.endsWith("-42")));
      expect(search("ss\u0000ss")).toEqual(["ß\u0000ß"]);
      for (const id of ids) expect((await catalogue.detail(id))?.sourceId).toBe(id);
      expect(await catalogue.detail("a-42")).toBeNull();
      catalogue.dispose();
    }
  });

  it("matches exact area membership, including boundary points, without limiting the search to a result page", async () => {
    const fixture = serve();
    const catalogue = await loadInventory(base, fixture.dataset);
    const result = catalogue.query({
      ...query,
      area: [16.5, 48.3, 16.6, 48.4],
      limit: 1,
      offset: 1,
    });
    expect(result.total).toBe(2);
    expect(result.items.map((item) => item.sourceId)).toEqual(["three"]);
    expect(catalogue.query({ ...query, q: "ACER" }).total).toBe(3);
    expect(catalogue.suggest("außer")).toEqual([{ text: "Außerhalb", field: "location" }]);
    expect(catalogue.query({ ...query, q: "unknown species" }).total).toBe(0);
    catalogue.dispose();
    expect(() => catalogue.query(query)).toThrow("aborted");
  });

  it("keeps every matching record in dense clusters and paginated results", async () => {
    const rows: IndexRow[] = Array.from({ length: 2500 }, (_, i) => [
      String(i),
      16 + (i % 50) * 0.02,
      48 + Math.floor(i / 50) * 0.02,
      -1,
      1,
      2,
      3,
      0,
    ]);
    const fixture = serve({ ...index, rows });
    const catalogue = await loadInventory(base, fixture.dataset);
    const result = catalogue.query({ ...query, zoom: 20, offset: 2400, limit: 100 });
    expect(result.total).toBe(2500);
    expect(result.items).toHaveLength(100);
    expect(result.markers.length).toBeLessThanOrEqual(1000);
    expect(result.mapAggregated).toBe(true);
    expect(
      result.markers.reduce(
        (sum, marker) => sum + (marker.kind === "cluster" ? marker.count : 1),
        0,
      ),
    ).toBe(2500);
    // Filtering changes cluster membership; camera-only queries cannot reuse a stale filter.
    expect(catalogue.query({ ...query, q: "2499" }).total).toBe(1);
    expect(catalogue.query(query).total).toBe(2500);
    catalogue.dispose();
  });

  it("reuses recent filters and their clusters when a visitor returns to a previous search", async () => {
    const load = vi.spyOn(Supercluster.prototype, "load");
    try {
      const fixture = serve();
      const catalogue = await loadInventory(base, fixture.dataset);
      const builds = () => load.mock.calls.length;
      catalogue.query(query);
      catalogue.query({ ...query, q: "three" });
      catalogue.query({ ...query, zoom: 3, offset: 1 });
      expect(builds()).toBe(2);
      catalogue.query({ ...query, q: "one" });
      catalogue.query({ ...query, q: "two" });
      expect(builds()).toBe(4);
      // Three filters are kept. "" was used again after "three", so "three" was evicted.
      expect(catalogue.query(query).total).toBe(3);
      expect(builds()).toBe(4);
      expect(catalogue.query({ ...query, q: "three" }).total).toBe(1);
      expect(builds()).toBe(5);
      expect(catalogue.query({ ...query, q: "two" }).total).toBe(1);
      expect(builds()).toBe(5);
      catalogue.dispose();
    } finally {
      load.mockRestore();
    }
  });

  it("lists every coincident tree of a group that no map zoom separates, page by page", async () => {
    const rows: IndexRow[] = Array.from({ length: 1500 }, (_, i) => [
      String(i),
      16.4,
      48.2,
      -1,
      1,
      2,
      3,
      0,
    ]);
    const fixture = serve({ ...index, rows });
    const catalogue = await loadInventory(base, fixture.dataset);
    const result = catalogue.query({ ...query, zoom: 22 });
    expect(result.markers).toHaveLength(1);
    expect(result.markers[0]).toMatchObject({
      kind: "cluster",
      count: 1500,
      zoom: maxMapZoom,
      members: true,
    });
    expect(result.mapAggregated).toBe(true);
    expect(result.total).toBe(1500);
    const marker = result.markers[0];
    if (marker?.kind !== "cluster") throw new Error("Expected a group");
    const listed: string[] = [];
    for (let offset = 0; offset < 1500; offset += 100) {
      const page = catalogue.query({
        ...query,
        zoom: 22,
        group: { id: marker.id, part: null },
        offset,
        limit: 100,
      });
      expect(page.total).toBe(1500);
      listed.push(...page.items.map((item) => item.sourceId));
    }
    expect(listed).toEqual(rows.map((row) => row[0]));
    catalogue.dispose();
  });

  it("lists only the group's members, not neighbours in the same viewport or other matches", async () => {
    const rows: IndexRow[] = [
      ["a1", 16.4, 48.2, -1, 1, 2, 3, 0],
      ["a2", 16.4, 48.2, -1, 1, 2, 3, 0],
      ["a3", 16.4, 48.2, 0, 1, 2, 3, 0],
      ["neighbour-east", 16.401, 48.2, -1, 1, 2, 3, 0],
      ["neighbour-north", 16.4, 48.2008, 0, 1, 2, 3, 0],
      ["b1", 16.402, 48.2005, 0, 1, 2, 3, 0],
      ["b2", 16.402, 48.2005, 0, 1, 2, 3, 0],
    ];
    const fixture = serve({ ...index, rows });
    const catalogue = await loadInventory(base, fixture.dataset);
    const viewport: [number, number, number, number] = [16.398, 48.199, 16.404, 48.202];
    const view = catalogue.query({ ...query, viewport, zoom: maxMapZoom });
    const groups = view.markers.filter((item) => item.kind === "cluster");
    expect(groups.map((item) => item.members)).toEqual([true, true]);
    expect(view.markers.filter((item) => item.kind === "tree")).toHaveLength(2);
    const membersOf = (text: string, id: number) =>
      catalogue
        .query({ ...query, q: text, viewport, zoom: maxMapZoom, group: { id, part: null } })
        .items.map((item) => item.sourceId);
    const lists = groups.map((item) => (item.kind === "cluster" ? membersOf("", item.id) : []));
    expect(lists.toSorted((a, b) => (a[0] ?? "").localeCompare(b[0] ?? ""))).toEqual([
      ["a1", "a2", "a3"],
      ["b1", "b2"],
    ]);
    // A text filter changes membership: the tagged trees form their own groups.
    const tagged = catalogue.query({ ...query, q: "12", viewport, zoom: maxMapZoom });
    expect(tagged.total).toBe(4);
    const taggedGroup = tagged.markers.find((item) => item.kind === "cluster");
    if (taggedGroup?.kind !== "cluster") throw new Error("Expected a tagged group");
    expect(membersOf("12", taggedGroup.id)).toEqual(["b1", "b2"]);
    expect(() => catalogue.query({ ...query, group: { id: 987654, part: null } })).toThrow(
      "no longer available",
    );
    catalogue.dispose();
  });

  it("shows records that do not overlap at the closest zoom as dots and groups only the rest", async () => {
    const rows: IndexRow[] = [
      ["s1", 16.00014, 48.2, -1, 1, 2, 3, 0],
      ["c1", 16, 48.2, -1, 1, 2, 3, 0],
      ["c2", 16, 48.2, -1, 1, 2, 3, 0],
      ["s2", 15.99986, 48.2, -1, 1, 2, 3, 0],
    ];
    const fixture = serve({ ...index, rows });
    const catalogue = await loadInventory(base, fixture.dataset);
    const viewport: [number, number, number, number] = [15.999, 48.199, 16.001, 48.201];
    const view = catalogue.query({ ...query, viewport, zoom: maxMapZoom });
    expect(
      view.markers
        .filter((item) => item.kind === "tree")
        .map((item) => item.tree.sourceId)
        .toSorted(),
    ).toEqual(["s1", "s2"]);
    const groups = view.markers.filter((item) => item.kind === "cluster");
    expect(groups).toHaveLength(1);
    const group = groups[0];
    if (group?.kind !== "cluster") throw new Error("Expected one group");
    expect(group).toMatchObject({ count: 2, members: true, part: 1 });
    const listed = catalogue.query({
      ...query,
      viewport,
      zoom: maxMapZoom,
      group: { id: group.id, part: group.part ?? null },
    });
    expect(listed.items.map((item) => item.sourceId)).toEqual(["c1", "c2"]);
    // One zoom level out the four records are one badge that zooming separates.
    const outer = catalogue.query({ ...query, viewport, zoom: maxMapZoom - 1 });
    const whole = outer.markers[0];
    if (whole?.kind !== "cluster") throw new Error("Expected one badge");
    expect(whole).toMatchObject({ count: 4, members: false, part: null, zoom: maxMapZoom });
    expect(
      catalogue
        .query({ ...query, group: { id: whole.id, part: null } })
        .items.map((item) => item.sourceId),
    ).toEqual(["s1", "c1", "c2", "s2"]);
    catalogue.dispose();
  });

  it("zooms into a badge whose records separate at the closest zoom, keeping every record", async () => {
    // About 55 px apart at zoom 19: inside the 70 px cluster radius, beyond the 44 px badge width.
    const rows: IndexRow[] = [
      ["west", 16, 48.2, -1, 1, 2, 3, 0],
      ["east", 16.000147, 48.2, -1, 1, 2, 3, 0],
    ];
    const fixture = serve({ ...index, rows });
    const catalogue = await loadInventory(base, fixture.dataset);
    const viewport: [number, number, number, number] = [15.999, 48.199, 16.001, 48.201];
    const outer = catalogue.query({ ...query, viewport, zoom: maxMapZoom - 1 });
    expect(outer.markers).toHaveLength(1);
    expect(outer.markers[0]).toMatchObject({
      kind: "cluster",
      count: 2,
      members: false,
      zoom: maxMapZoom,
    });
    const closest = catalogue.query({ ...query, viewport, zoom: maxMapZoom });
    expect(
      closest.markers
        .map((item) => (item.kind === "tree" ? item.tree.sourceId : "group"))
        .toSorted(),
    ).toEqual(["east", "west"]);
    for (const result of [outer, closest])
      expect(
        result.markers.reduce((sum, item) => sum + (item.kind === "cluster" ? item.count : 1), 0),
      ).toBe(2);
    catalogue.dispose();
  });

  it("returns no markers but the complete list when the view shows no part of the world", async () => {
    const fixture = serve();
    const catalogue = await loadInventory(base, fixture.dataset);
    const result = catalogue.query({ ...query, viewport: null });
    expect(result.markers).toEqual([]);
    expect(result.total).toBe(3);
    catalogue.dispose();
  });

  it("rejects an unavailable or corrupted compressed index instead of reporting zero trees", async () => {
    const fixture = serve();
    server.use(
      http.get(
        `${base}${fixture.descriptor.index.file}`,
        () => new HttpResponse(null, { status: 503 }),
      ),
    );
    await expect(loadInventory(base, fixture.dataset)).rejects.toThrow("503");
    server.use(
      http.get(`${base}${fixture.descriptor.index.file}`, () => new HttpResponse("corrupted")),
    );
    await expect(loadInventory(base, fixture.dataset)).rejects.toThrow("integrity");
  });

  it("rejects dictionary and identity corruption even if the compressed asset hash is valid", async () => {
    const missing = serve({ ...index, rows: [["one", 16.4, 48.2, 99, 1, 2, 3, 0]] });
    await expect(loadInventory(base, missing.dataset)).rejects.toThrow("dictionary");
    const duplicates = serve({
      ...index,
      rows: [
        ["one", 16.4, 48.2, -1, 1, 2, 3, 0],
        ["one", 16.5, 48.3, -1, 1, 2, 3, 0],
      ],
    });
    await expect(loadInventory(base, duplicates.dataset)).rejects.toThrow("duplicate");
  });

  it("rejects nonadjacent duplicate IDs in an unsorted index", async () => {
    const rows = ["z", "__proto__", "a", "__proto__"].map((id): IndexRow => [
      id,
      null,
      null,
      -1,
      1,
      2,
      3,
      0,
    ]);
    const fixture = serve({ ...index, rows });
    await expect(loadInventory(base, fixture.dataset)).rejects.toThrow("duplicate");
  });

  it("rejects out-of-range JSON references before narrowing them to signed columns", async () => {
    // Wrapping 2^32 to zero would silently refer to a real dictionary value or shard.
    for (const field of [3, 4, 5, 6, 7] as const) {
      const row: IndexRow = ["one", 16.4, 48.2, 0, 1, 2, 3, 0];
      row[field] = 2 ** 32;
      const fixture = serve({ ...index, rows: [row] });
      await expect(loadInventory(base, fixture.dataset)).rejects.toThrow("storage range");
    }
  });

  it("checks located counts, catalogue bounds, shard references and per-shard totals", async () => {
    const fixture = serve();
    await expect(loadInventory(base, { ...fixture.dataset, locatedCount: 2 })).rejects.toThrow(
      "catalogue",
    );
    await expect(
      loadInventory(base, { ...fixture.dataset, bounds: [15, 47, 16.5, 49] }),
    ).rejects.toThrow("bounds");
    const detail = fixture.descriptor.details[0];
    if (!detail) throw new Error("Missing test shard.");
    const descriptor = JSON.stringify({
      ...fixture.descriptor,
      details: [
        { ...detail, count: 2 },
        { ...detail, file: "releases/r2/detail1.bin", count: 1 },
      ],
    });
    server.use(http.get(`${base}${fixture.dataset.file}`, () => new HttpResponse(descriptor)));
    await expect(
      loadInventory(base, { ...fixture.dataset, sha256: hash(descriptor) }),
    ).rejects.toThrow("shard counts");
    const wrongShard = serve({ ...index, rows: [["one", 16.4, 48.2, 0, 1, 2, 3, 1]] });
    await expect(loadInventory(base, wrongShard.dataset)).rejects.toThrow("index record");
  });

  it("checks detail shard integrity independently and keeps search available after a detail failure", async () => {
    const fixture = serve();
    const catalogue = await loadInventory(base, fixture.dataset);
    server.use(
      http.get(
        `${base}${fixture.descriptor.details[0]?.file}`,
        () => new HttpResponse("wrong shard"),
      ),
    );
    await expect(catalogue.detail("one")).rejects.toThrow("integrity");
    expect(catalogue.query(query).total).toBe(3);
    expect(await catalogue.detail("missing")).toBeNull();
    catalogue.dispose();
  });

  it("continues to open archived v1 arrays through the same interface", async () => {
    const fixture = serve();
    const payload = JSON.stringify({ version: 1, dataset: "vienna", release: "r2", trees: [tree] });
    server.use(http.get(`${base}${fixture.dataset.file}`, () => new HttpResponse(payload)));
    const catalogue = await loadInventory(base, {
      ...fixture.dataset,
      count: 1,
      sha256: hash(payload),
    });
    expect(catalogue.query(query).items.map((item) => item.sourceId)).toEqual(["one"]);
    expect(await catalogue.detail("one")).toEqual(tree);
    catalogue.dispose();
  });
});
