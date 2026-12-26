// Differential test: the static engine (src/inventory.ts, loaded exactly as the browser worker
// loads it) against the HTTP API, on the same published releases.
//
//   node backend/tests/differential/diff.ts --api http://127.0.0.1:8080 porto frankfurt
//
// Options: --data <dir> (default public/data). A city may name a release: porto:<release>.
// Prints one JSON line per mismatch and a summary; exits 1 if anything differs.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { loadInventory } from "../../../src/inventory.ts";
import { inventoryRequestSchema } from "../../../src/inventory-protocol.ts";
import type { InventorySession } from "../../../src/inventory.ts";
import { datasetSchema, manifestSchema, positionSchema, treeSchema } from "../../../src/domain.ts";
import type { Bounds, Dataset } from "../../../src/domain.ts";
import type { InventoryResult, MapItem, Summary } from "../../../src/index-format.ts";
import { z } from "zod";

const { values, positionals } = parseArgs({
  options: { api: { type: "string" }, data: { type: "string", default: "public/data" } },
  allowPositionals: true,
});
if (values.api === undefined || positionals.length === 0) {
  process.stderr.write("usage: diff.ts --api <url> [--data <dir>] city[:release] ...\n");
  process.exit(2);
}
const api = values.api.replace(/\/$/u, "");
const data = path.resolve(values.data);

// The browser engine fetches hash-pinned assets; serve them from disk.
const BASE = "https://differential.test/data/";
const network = globalThis.fetch;
globalThis.fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.startsWith(BASE)) return network(input, init);
  try {
    return new Response(
      await readFile(path.join(data, url.slice(BASE.length).split("?")[0] ?? "")),
    );
  } catch {
    return new Response(null, { status: 404 });
  }
};

type Reply = { status: number; json: Record<string, unknown> | null };
async function post(endpoint: string, body: unknown): Promise<Reply> {
  const response = await network(`${api}${endpoint}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = z.record(z.string(), z.unknown()).parse(JSON.parse(text));
  } catch {
    json = null;
  }
  return { status: response.status, json };
}

// Strict: an extra field in an API summary is a difference too.
const summarySchema = z.strictObject(treeSchema.shape).pick({
  dataset: true,
  sourceId: true,
  position: true,
  tag: true,
  scientificName: true,
  commonName: true,
  location: true,
});
const apiQuerySchema = z.object({
  total: z.number(),
  locatedTotal: z.number(),
  viewportLocatedTotal: z.number(),
  items: z.array(summarySchema),
  markers: z.array(
    z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("tree"), tree: summarySchema }),
      z.object({
        kind: z.literal("cluster"),
        id: z.number(),
        cell: z.string(),
        position: positionSchema,
        count: z.number(),
        zoom: z.number(),
        members: z.boolean(),
      }),
    ]),
  ),
});
const asQuery = (reply: Reply) => apiQuerySchema.parse(reply.json);

const manifest = manifestSchema.parse(
  JSON.parse(await readFile(path.join(data, "manifest.json"), "utf8")),
);
async function datasetFor(spec: string): Promise<Dataset> {
  const [id, release] = spec.split(":");
  const active = manifest.datasets.find((d) => d.id === id);
  if (release === undefined || release === active?.release) {
    if (active === undefined) throw new Error(`Unknown dataset ${spec}`);
    return active;
  }
  return datasetSchema.parse(
    JSON.parse(await readFile(path.join(data, "releases", release, "dataset.json"), "utf8")),
  );
}

const WORLD: Bounds = [-180, -90, 180, 90];
const PAGE = 30;
let compared = 0;
let mismatches = 0;
function mismatch(detail: Record<string, unknown>): void {
  mismatches++;
  process.stdout.write(`${JSON.stringify(detail)}\n`);
}
const ids = (items: Summary[]) => items.map((item) => item.sourceId);
const markerSum = (markers: MapItem[]) =>
  markers.reduce((sum, m) => sum + (m.kind === "cluster" ? m.count : 1), 0);

function staticQuery(session: InventorySession, query: Parameters<InventorySession["query"]>[0]) {
  try {
    return session.query(query);
  } catch (error) {
    return { error: String(error) };
  }
}

async function compareQuery(
  spec: string,
  dataset: Dataset,
  session: InventorySession,
  q: string,
  area: Bounds | null,
): Promise<void> {
  const base = { q, area, viewport: WORLD, zoom: 0, offset: 0, limit: PAGE };
  const local = staticQuery(session, base);
  const remote = await post("/api/v1/query", {
    dataset: dataset.id,
    release: dataset.release,
    ...base,
  });
  compared++;
  if ("error" in local || remote.status !== 200) {
    // An input both engines refuse (the static engine throws, the API answers 400) agrees.
    if (!("error" in local && remote.status === 400))
      mismatch({
        spec,
        kind: "status",
        q,
        area,
        static: "error" in local ? local.error : "ok",
        api: remote.status,
      });
    return;
  }
  const answer = asQuery(remote);
  if (local.total !== answer.total) {
    mismatch({ spec, kind: "total", q, area, static: local.total, api: answer.total });
    return;
  }
  // First, middle and last page: order and every field of every summary.
  const offsets = new Set([
    0,
    Math.floor(local.total / 2 / PAGE) * PAGE,
    Math.max(0, Math.floor((local.total - 1) / PAGE) * PAGE),
  ]);
  for (const offset of offsets) {
    const page: InventoryResult = offset === 0 ? local : session.query({ ...base, offset });
    const other =
      offset === 0
        ? answer
        : asQuery(
            await post("/api/v1/query", {
              dataset: dataset.id,
              release: dataset.release,
              ...base,
              offset,
            }),
          );
    compared++;
    if (!isDeepStrictEqual(ids(page.items), ids(other.items)))
      mismatch({
        spec,
        kind: "order",
        q,
        area,
        offset,
        static: ids(page.items).slice(0, 5),
        api: ids(other.items).slice(0, 5),
      });
    else if (!isDeepStrictEqual(page.items, other.items)) {
      const k = page.items.findIndex((item, i) => !isDeepStrictEqual(item, other.items[i]));
      mismatch({
        spec,
        kind: "summary",
        q,
        area,
        offset,
        static: page.items[k],
        api: other.items[k],
      });
    }
  }
  // At world view both engines account for every located match exactly once.
  compared++;
  if (
    markerSum(local.markers) !== markerSum(answer.markers) ||
    markerSum(answer.markers) !== answer.locatedTotal
  )
    mismatch({
      spec,
      kind: "marker-sum",
      q,
      area,
      static: markerSum(local.markers),
      api: markerSum(answer.markers),
      locatedTotal: answer.locatedTotal,
    });
}

/** Viewport marker invariants of the API's grid clustering (its own semantics). */
async function compareMarkers(spec: string, dataset: Dataset, q: string): Promise<void> {
  const [cx, cy] = dataset.center;
  const views: { zoom: number; viewport: Bounds }[] = [];
  for (const zoom of [0, 8, 11, 13, 15, 17, 19]) {
    const dx = (360 / (256 * 2 ** zoom)) * 640;
    const dy = dx * 0.62;
    views.push({
      zoom,
      viewport: [
        Math.max(-180, cx - dx),
        Math.max(-90, cy - dy),
        Math.min(180, cx + dx),
        Math.min(90, cy + dy),
      ],
    });
  }
  views.push({ zoom: 12, viewport: dataset.bounds });
  const [w, s] = dataset.bounds;
  views.push({ zoom: 12, viewport: [w - 1, s - 1, w - 0.5, s - 0.5] });
  for (const { zoom, viewport } of views) {
    const body = {
      dataset: dataset.id,
      release: dataset.release,
      q,
      area: null,
      viewport,
      zoom,
      offset: 0,
      limit: PAGE,
    };
    const reply = asQuery(await post("/api/v1/query", body));
    const truth = asQuery(await post("/api/v1/query", { ...body, area: viewport }));
    compared++;
    const sum = markerSum(reply.markers);
    const outside = reply.markers.filter((m) => {
      const position = m.kind === "cluster" ? m.position : m.tree.position;
      if (position === null) return true;
      const [lon, lat] = position;
      return lon < viewport[0] || lon > viewport[2] || lat < viewport[1] || lat > viewport[3];
    }).length;
    if (
      reply.markers.length > 1000 ||
      sum !== truth.total ||
      sum !== reply.viewportLocatedTotal ||
      outside > 0
    )
      mismatch({
        spec,
        kind: "markers",
        q,
        zoom,
        viewport,
        markers: reply.markers.length,
        sum,
        inArea: truth.total,
        viewportLocatedTotal: reply.viewportLocatedTotal,
        outside,
      });
    const largest = reply.markers
      .flatMap((m) => (m.kind === "cluster" ? [m] : []))
      .sort((a, b) => b.count - a.count)[0];
    if (largest?.cell !== undefined) {
      const members = await post("/api/v1/cluster-members", { ...body, cell: largest.cell });
      compared++;
      if (members.json?.["total"] !== largest.count)
        mismatch({
          spec,
          kind: "cluster-members",
          q,
          zoom,
          cell: largest.cell,
          count: largest.count,
          api: members.json?.["total"],
        });
    }
  }
}

for (const spec of positionals) {
  const started = performance.now();
  const dataset = await datasetFor(spec);
  const session = await loadInventory(BASE, dataset);
  if (session.spatialReady) await session.spatialReady;
  const all = session.query({ q: "", area: null, viewport: WORLD, zoom: 0, offset: 0, limit: 100 });
  const first = all.items[0];
  const last = session.query({
    q: "",
    area: null,
    viewport: WORLD,
    zoom: 0,
    offset: dataset.count - 1,
    limit: 1,
  }).items[0];
  const tag = all.items.find((item) => item.tag !== null)?.tag;
  const genus = all.items
    .find((item) => item.scientificName !== null)
    ?.scientificName?.split(" ")[0];
  const [w, s, e, n] = dataset.bounds;
  const areas: (Bounds | null)[] = [
    null,
    dataset.bounds,
    [w + (e - w) * 0.25, s + (n - s) * 0.25, w + (e - w) * 0.75, s + (n - s) * 0.75],
    [0, 0, 1, 1],
  ];
  if (first?.position) {
    const [lon, lat] = first.position;
    // Inclusive edges: a box whose south-west corner is exactly a record.
    areas.push([lon, lat, lon + 1e-9, lat + 1e-9]);
  }
  const terms = [
    "",
    "tilia",
    "acer",
    "quercus",
    "platanus",
    "TILIA",
    "Platanus × hispanica",
    "platanus × hispanica",
    "platanus x hispanica",
    "strasse",
    "Æ",
    "ħ",
    "\u2019",
    "torreya",
    "zq",
    "a",
    "e",
    "1",
    "ti",
    "12",
    "İ",
    "ı",
    "i̇",
    "é",
    "ü",
    "ß",
    "straße",
    "STRASSE",
    "ø",
    "ł",
    "Zürich",
    "×",
    "�",
    "\uD800",
    "%",
    "_",
    "\\",
    "a%",
    "_a",
    "%%%",
    ".*",
    "[a-z]",
    "'",
    '"',
    "o'",
    "\u0000",
    "x".repeat(170),
    "x".repeat(501),
    "   ",
    " tilia ",
    " acer ",
    "ΟΔΟΣ",
    "Σ",
    "ﬁ",
    "Ⅸ",
    ...(genus === undefined ? [] : [genus, genus.toUpperCase()]),
    ...(first === undefined
      ? []
      : [first.sourceId, first.sourceId.slice(0, Math.max(1, first.sourceId.length - 2))]),
    ...(tag === undefined || tag === null ? [] : [tag]),
    ...(dataset.id === "rotterdam" ? ["Ã", "sch�n"] : []),
  ];
  for (const q of terms) {
    for (const area of areas) await compareQuery(spec, dataset, session, q, area);
    // A map that shows no part of the world: same results, no markers in either engine.
    const hidden = { q, area: null, viewport: null, zoom: 3, offset: 0, limit: PAGE };
    const localHidden = staticQuery(session, hidden);
    const remoteHidden = await post("/api/v1/query", {
      dataset: dataset.id,
      release: dataset.release,
      ...hidden,
    });
    compared++;
    if ("error" in localHidden) {
      if (remoteHidden.status !== 400)
        mismatch({
          spec,
          kind: "hidden-status",
          q,
          static: localHidden.error,
          api: remoteHidden.status,
        });
    } else {
      const answer = asQuery(remoteHidden);
      if (
        localHidden.total !== answer.total ||
        !isDeepStrictEqual(localHidden.items, answer.items) ||
        localHidden.markers.length !== 0 ||
        answer.markers.length !== 0
      )
        mismatch({
          spec,
          kind: "hidden-viewport",
          q,
          static: localHidden.total,
          api: answer.total,
          markers: answer.markers.length,
        });
    }
    // The worker validates suggest requests with the protocol schema before calling suggest().
    let local: ReturnType<InventorySession["suggest"]> | { error: string };
    try {
      inventoryRequestSchema.parse({ id: 0, kind: "suggest", text: q });
      local = session.suggest(q);
    } catch (error) {
      local = { error: String(error) };
    }
    const remote = await post("/api/v1/suggest", {
      dataset: dataset.id,
      release: dataset.release,
      q,
    });
    compared++;
    const agree = Array.isArray(local)
      ? isDeepStrictEqual(local, remote.json?.["values"])
      : remote.status === 400;
    if (!agree)
      mismatch({
        spec,
        kind: "suggest",
        q,
        static: local,
        api: remote.json?.["values"] ?? remote.status,
      });
  }
  for (const q of ["ab", "ac", "er", "an", "str", "weg", "rue", "via", "ul", "pl", "la", "oak"]) {
    const remote = await post("/api/v1/suggest", {
      dataset: dataset.id,
      release: dataset.release,
      q,
    });
    compared++;
    if (!isDeepStrictEqual(session.suggest(q), remote.json?.["values"]))
      mismatch({
        spec,
        kind: "suggest",
        q,
        static: session.suggest(q),
        api: remote.json?.["values"],
      });
  }
  for (const q of ["", "acer", "ti"]) await compareMarkers(spec, dataset, q);

  // Details: first and last (located), an unlocated record when the release has one, unknown IDs,
  // and an ID that exists in another city.
  const detailIds = new Set([
    "does-not-exist-123",
    "0",
    ...(dataset.id === "porto" ? ["10012"] : []),
  ]);
  if (first !== undefined) detailIds.add(first.sourceId);
  if (last !== undefined) detailIds.add(last.sourceId);
  if (dataset.locatedCount !== undefined && dataset.locatedCount < dataset.count) {
    for (let offset = 0; offset < dataset.count; offset += 100) {
      const page = session.query({
        q: "",
        area: null,
        viewport: WORLD,
        zoom: 0,
        offset,
        limit: 100,
      });
      const unlocated = page.items.find((item) => item.position === null);
      if (unlocated !== undefined) {
        detailIds.add(unlocated.sourceId);
        break;
      }
    }
  }
  const otherCity = manifest.datasets.find((d) => d.id !== dataset.id);
  if (otherCity !== undefined) {
    const otherSession = await loadInventory(BASE, otherCity);
    const foreign = otherSession.query({
      q: "",
      area: null,
      viewport: WORLD,
      zoom: 0,
      offset: 0,
      limit: 1,
    }).items[0];
    if (foreign !== undefined) detailIds.add(foreign.sourceId);
    otherSession.dispose();
  }
  for (const id of detailIds) {
    const local = await session.detail(id);
    const remote = await post("/api/v1/detail", {
      dataset: dataset.id,
      release: dataset.release,
      sourceId: id,
    });
    compared++;
    if (!isDeepStrictEqual(local, remote.json?.["tree"] ?? null))
      mismatch({
        spec,
        kind: "detail",
        id,
        static: local,
        api: remote.json?.["tree"] ?? remote.status,
      });
  }
  session.dispose();
  process.stderr.write(`[${spec}] ${((performance.now() - started) / 1000).toFixed(1)} s\n`);
}
process.stdout.write(
  `${JSON.stringify({ summary: true, releases: positionals.length, compared, mismatches })}\n`,
);
process.exit(mismatches === 0 ? 0 : 1);
