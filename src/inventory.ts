import { decodeIndexColumns, decodeTextColumns } from "./index-codec.ts";
import { readVerifiedAsset } from "./verified-asset.ts";
import Supercluster from "supercluster";
import type { PointFeature } from "supercluster";
import { contains, releaseSchema } from "./domain.ts";
import type { Bounds, Dataset, Tree } from "./domain.ts";
import { normalizeText } from "./normalize-text.ts";
import { rankSuggestions, suggestionStats } from "./suggest.ts";
import { searchProfile } from "./search-profile.ts";
import type { SearchProfile } from "./search-profile.ts";
import { splitOverlapping } from "./map-groups.ts";
import type { LocatedRow } from "./map-groups.ts";
import type { Suggestion } from "./suggest.ts";
import { compactIndexSchema, indexDescriptorSchema, maxMapZoom } from "./index-format.ts";
import { inventoryQuerySchema } from "./inventory-protocol.ts";
import type {
  CompactIndex,
  IndexDescriptor,
  IndexRow,
  InventoryQuery,
  InventoryResult,
  MapItem,
  Summary,
} from "./index-format.ts";

export interface InventorySession {
  query(query: InventoryQuery): InventoryResult;
  suggest(text: string): Suggestion[];
  /** What text search can match in this release, with examples present in it. */
  profile?: SearchProfile;
  detail(sourceId: string): Promise<Tree | null>;
  dispose(): void;
  spatialReady?: Promise<void>;
  hasGeometry?: () => boolean;
}

async function verifiedJson(
  base: string,
  file: string,
  expectedHash: string,
  compressed: boolean,
  signal: AbortSignal,
): Promise<unknown> {
  const bytes = await readVerifiedAsset(new URL(file, base), expectedHash, signal);
  const text = compressed
    ? await new Response(
        new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
      ).text()
    : new TextDecoder().decode(bytes);
  signal.throwIfAborted();
  return JSON.parse(text);
}

function dictionary(index: CompactIndex, value: number): string | null {
  if (value === -1) return null;
  const text = index.strings[value];
  if (text === undefined) throw new Error("Invalid inventory dictionary reference.");
  return text;
}
function summary(index: CompactIndex, row: IndexRow): Summary {
  return {
    dataset: index.dataset,
    sourceId: row[0],
    position: row[1] === null || row[2] === null ? null : [row[1], row[2]],
    tag: dictionary(index, row[3]),
    scientificName: dictionary(index, row[4]),
    commonName: dictionary(index, row[5]),
    location: dictionary(index, row[6]),
  };
}
function validateIndex(
  index: CompactIndex,
  descriptor: IndexDescriptor,
  dataset: Dataset,
): Map<string, IndexRow> {
  if (
    index.dataset !== dataset.id ||
    index.release !== dataset.release ||
    index.rows.length !== dataset.count ||
    descriptor.index.count !== dataset.count ||
    (dataset.locatedCount !== undefined &&
      index.rows.filter((row) => row[1] !== null).length !== dataset.locatedCount) ||
    descriptor.details.reduce((sum, asset) => sum + asset.count, 0) !== dataset.count
  )
    throw new Error("Index does not match the catalogue.");
  const rows = new Map<string, IndexRow>();
  const counts = descriptor.details.map(() => 0);
  for (const row of index.rows) {
    if (
      rows.has(row[0]) ||
      (row[1] !== null && row[2] !== null && !contains(dataset.bounds, [row[1], row[2]])) ||
      descriptor.details[row[7]] === undefined
    )
      throw new Error("Invalid or duplicate inventory index record.");
    for (const reference of [row[3], row[4], row[5], row[6]]) dictionary(index, reference);
    counts[row[7]] = (counts[row[7]] ?? 0) + 1;
    rows.set(row[0], row);
  }
  if (descriptor.details.some((asset, i) => asset.count !== counts[i]))
    throw new Error("Detail shard counts do not match the index.");
  const files = [
    descriptor.index.file,
    ...(descriptor.geometry === undefined ? [] : [descriptor.geometry.file]),
    ...descriptor.details.map((asset) => asset.file),
  ];
  if (new Set(files).size !== files.length) throw new Error("Duplicate inventory asset path.");
  return rows;
}

function compactLegacy(trees: Tree[], dataset: Dataset): CompactIndex {
  const strings: string[] = [];
  const lookup = new Map<string, number>();
  function intern(value: string | null): number {
    if (value === null) return -1;
    const existing = lookup.get(value);
    if (existing !== undefined) return existing;
    const id = strings.length;
    strings.push(value);
    lookup.set(value, id);
    return id;
  }
  return {
    version: 2,
    dataset: dataset.id,
    release: dataset.release,
    strings,
    rows: trees.map((tree) => [
      tree.sourceId,
      tree.position?.[0] ?? null,
      tree.position?.[1] ?? null,
      intern(tree.tag),
      intern(tree.scientificName),
      intern(tree.commonName),
      intern(tree.location),
      0,
    ]),
  };
}

type PointProperties = { row: number };
type ClusterProperties = Record<string, never>;
type Filtered = {
  rows: Uint32Array;
  clusters: Supercluster<PointProperties, ClusterProperties>;
  points: number;
};
/**
 * 70 px on screen (radius 70 of a 256-unit tile): 44 px badges rarely touch (measured over
 * Vienna and Berlin, zoom 11-19). Clusters stop at the closest map zoom; one that is still
 * grouped there lists its records instead of zooming.
 */
export const clusterOptions = { maxZoom: maxMapZoom, radius: 70, extent: 256 } as const;
/** Recent filters and their cluster indexes. Returning to a previous search reuses them. */
export const filterCacheEntries = 3;
/** Bounds retained cluster points; the newest filter is always kept, whatever its size. */
export const filterCachePoints = 1_400_000;

type Engine = InventorySession & { invalidateSpatial(): void; profile: SearchProfile };
function engine(
  index: CompactIndex,
  readDetail: (sourceId: string) => Promise<Tree | null>,
  controller: AbortController,
  detach: () => void,
): Engine {
  const normalized = index.strings.map(normalizeText);
  const ids = index.rows.map((row) => normalizeText(row[0]));
  const stats = suggestionStats(normalized, index.rows);
  const profile = searchProfile(index.strings, index.rows, stats);
  const cache = new Map<string, Filtered>();
  function open() {
    controller.signal.throwIfAborted();
  }
  function filter(term: string, area: Bounds | null): Filtered {
    const key = JSON.stringify([term, area]);
    const cached = cache.get(key);
    if (cached !== undefined) {
      cache.delete(key);
      cache.set(key, cached);
      return cached;
    }
    // Test each dictionary string once, then each record by reference.
    const textMatch = new Uint8Array(index.strings.length);
    if (term !== "")
      for (let i = 0; i < normalized.length; i++)
        if (normalized[i]?.includes(term) === true) textMatch[i] = 1;
    const matches = (reference: number) => reference >= 0 && textMatch[reference] === 1;
    const selected: number[] = [];
    for (let i = 0; i < index.rows.length; i++) {
      const row = index.rows[i];
      if (!row) continue;
      if (
        area !== null &&
        (row[1] === null || row[2] === null || !contains(area, [row[1], row[2]]))
      )
        continue;
      if (
        term !== "" &&
        !matches(row[4]) &&
        !matches(row[5]) &&
        !matches(row[6]) &&
        !matches(row[3]) &&
        ids[i]?.includes(term) !== true
      )
        continue;
      selected.push(i);
    }
    const rows = Uint32Array.from(selected);
    const points: PointFeature<PointProperties>[] = [];
    for (const i of rows) {
      const row = index.rows[i];
      if (row && row[1] !== null && row[2] !== null)
        points.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: [row[1], row[2]] },
          properties: { row: i },
        });
    }
    const clusters = new Supercluster<PointProperties, ClusterProperties>(clusterOptions);
    clusters.load(points);
    const entry = { rows, clusters, points: points.length };
    cache.set(key, entry);
    let retained = 0;
    for (const item of cache.values()) retained += item.points;
    for (const [oldest, item] of cache) {
      if (cache.size <= 1 || (cache.size <= filterCacheEntries && retained <= filterCachePoints))
        break;
      cache.delete(oldest);
      retained -= item.points;
    }
    return entry;
  }
  return {
    query(input) {
      open();
      const started = performance.now();
      const query = inventoryQuerySchema.parse(input);
      const { rows: matches, clusters } = filter(normalizeText(query.q), query.area);
      const leaves = (id: number): LocatedRow[] =>
        clusters.getLeaves(id, Infinity).map((leaf) => ({
          row: leaf.properties.row,
          lon: leaf.geometry.coordinates[0] ?? 0,
          lat: leaf.geometry.coordinates[1] ?? 0,
        }));
      let filtered = matches;
      const group = query.group;
      if (group != null) {
        let rows: number[] | undefined;
        try {
          const members = leaves(group.id);
          rows =
            group.part === null
              ? members.map((member) => member.row)
              : splitOverlapping(members).find((part) => part.rows[0] === group.part)?.rows;
        } catch {
          rows = undefined;
        }
        if (rows === undefined)
          throw new Error("This map group is no longer available. Show all results to continue.");
        filtered = Uint32Array.from(rows).sort();
      }
      let zoom = Math.min(maxMapZoom, Math.floor(query.zoom));
      const visible = (level: number) =>
        query.viewport === null ? [] : clusters.getClusters(query.viewport, level);
      let features = visible(zoom);
      while (features.length > 1000 && zoom > 0) {
        zoom--;
        features = visible(zoom);
      }
      // The bounded world has <1000 radius-70 clusters at zoom zero. Fail explicitly if that invariant changes.
      if (features.length > 1000)
        throw new Error("Map density exceeds the display budget. Narrow the search area.");
      let mapAggregated = zoom < Math.min(maxMapZoom, Math.floor(query.zoom));
      let budget = 1000 - features.length;
      const markers: MapItem[] = [];
      const tree = (i: number): MapItem => {
        const row = index.rows[i];
        if (!row) throw new Error("Invalid cluster record.");
        return { kind: "tree", tree: summary(index, row) };
      };
      for (const feature of features) {
        if (!("cluster" in feature.properties)) {
          markers.push(tree(feature.properties.row));
          continue;
        }
        const [lon, lat] = feature.geometry.coordinates;
        if (lon === undefined || lat === undefined) throw new Error("Invalid cluster position.");
        const id = feature.properties.cluster_id;
        const expansion = clusters.getClusterExpansionZoom(id);
        // Supercluster keeps these records together at every map zoom; the closest-zoom partition
        // (one badge width) decides whether they still render apart there.
        const unseparated = expansion > maxMapZoom;
        const parts = unseparated ? splitOverlapping(leaves(id)) : [];
        // Listing is for records that render as one badge at the closest zoom, or the fallback when
        // the marker budget prevents splitting there. Otherwise the badge zooms in.
        const members = unseparated && (parts.length <= 1 || zoom === maxMapZoom);
        // At the closest zoom, show records that do not overlap as dots; group only those that do.
        if (zoom === maxMapZoom && parts.length > 1 && parts.length - 1 <= budget) {
          budget -= parts.length - 1;
          for (const part of parts) {
            const first = part.rows[0];
            if (first === undefined) continue;
            if (part.rows.length === 1) markers.push(tree(first));
            else
              markers.push({
                kind: "cluster",
                id,
                position: [part.lon, part.lat],
                count: part.rows.length,
                zoom: maxMapZoom,
                members: true,
                part: first,
              });
          }
          if (parts.some((part) => part.rows.length > 1)) mapAggregated = true;
          continue;
        }
        if (members) mapAggregated = true;
        markers.push({
          kind: "cluster",
          id,
          position: [lon, lat],
          count: feature.properties.point_count,
          zoom: Math.min(maxMapZoom, expansion),
          members,
          part: null,
        });
      }
      const items: Summary[] = [];
      for (const i of filtered.subarray(query.offset, query.offset + query.limit)) {
        const row = index.rows[i];
        if (row) items.push(summary(index, row));
      }
      return {
        total: filtered.length,
        items,
        markers,
        mapAggregated,
        elapsedMs: performance.now() - started,
      };
    },
    suggest(text) {
      open();
      return rankSuggestions(index.strings, normalized, stats, normalizeText(text));
    },
    profile,
    detail(sourceId) {
      open();
      return readDetail(sourceId);
    },
    dispose() {
      controller.abort();
      detach();
      cache.clear();
    },
    invalidateSpatial() {
      cache.clear();
    },
  };
}

/** The worker and conformance tests use this same verified catalogue interface. */
export async function loadInventory(
  base: string,
  dataset: Dataset,
  signal?: AbortSignal,
): Promise<InventorySession> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener("abort", abort, { once: true });
  const detach = () => signal?.removeEventListener("abort", abort);
  try {
    const raw = await verifiedJson(base, dataset.file, dataset.sha256, false, controller.signal);
    const legacy = releaseSchema.safeParse(raw);
    if (legacy.success) {
      const release = legacy.data;
      if (
        release.dataset !== dataset.id ||
        release.release !== dataset.release ||
        release.trees.length !== dataset.count
      )
        throw new Error("Release does not match the catalogue.");
      const trees = new Map<string, Tree>();
      for (const tree of release.trees) {
        if (
          tree.dataset !== dataset.id ||
          trees.has(tree.sourceId) ||
          (tree.position !== null && !contains(dataset.bounds, tree.position))
        )
          throw new Error("Invalid or duplicate inventory record.");
        trees.set(tree.sourceId, tree);
      }
      return engine(
        compactLegacy(release.trees, dataset),
        (id) => Promise.resolve(trees.get(id) ?? null),
        controller,
        detach,
      );
    }
    const descriptor = indexDescriptorSchema.parse(raw);
    if (descriptor.dataset !== dataset.id || descriptor.release !== dataset.release)
      throw new Error("Descriptor does not match the catalogue.");
    const selectedIndex = descriptor.index;
    const split = descriptor.version === 3;
    const stored = await readVerifiedAsset(
      new URL(selectedIndex.file, base),
      selectedIndex.sha256,
      controller.signal,
    );
    const unpacked = new Uint8Array(
      await new Response(
        new Blob([stored]).stream().pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer(),
    );
    controller.signal.throwIfAborted();
    const index =
      selectedIndex.encoding === "text-columns-v1"
        ? decodeTextColumns(unpacked)
        : selectedIndex.encoding === "columns-v1"
          ? decodeIndexColumns(unpacked)
          : compactIndexSchema.parse(JSON.parse(new TextDecoder().decode(unpacked)));
    const rows = validateIndex(
      index,
      descriptor,
      split ? { ...dataset, locatedCount: 0 } : dataset,
    );
    if (
      split &&
      (selectedIndex.count !== dataset.count ||
        descriptor.geometry?.count !== dataset.count ||
        index.rows.some((row) => row[1] !== null || row[2] !== null))
    )
      throw new Error("Invalid complete text index.");
    let geometryReady = !split;
    const cache = new Map<number, Map<string, Tree>>();
    const pending = new Map<number, Promise<Map<string, Tree>>>();
    async function readShard(shard: number): Promise<Map<string, Tree>> {
      const asset = descriptor.details[shard];
      if (!asset) throw new Error("Missing detail shard.");
      const release = releaseSchema.parse(
        await verifiedJson(base, asset.file, asset.sha256, true, controller.signal),
      );
      if (
        release.dataset !== dataset.id ||
        release.release !== dataset.release ||
        release.trees.length !== asset.count
      )
        throw new Error("Detail shard does not match the catalogue.");
      const trees = new Map<string, Tree>();
      for (const tree of release.trees) {
        const row = rows.get(tree.sourceId);
        if (!row || row[7] !== shard || tree.dataset !== dataset.id || trees.has(tree.sourceId))
          throw new Error("Detail record does not match its index.");
        const expected = summary(index, row);
        if (
          (geometryReady &&
            (tree.position?.[0] !== expected.position?.[0] ||
              tree.position?.[1] !== expected.position?.[1])) ||
          (tree.position !== null && !contains(dataset.bounds, tree.position)) ||
          tree.tag !== expected.tag ||
          tree.scientificName !== expected.scientificName ||
          tree.commonName !== expected.commonName ||
          tree.location !== expected.location
        )
          throw new Error("Detail record does not match its index.");
        trees.set(tree.sourceId, tree);
      }
      cache.set(shard, trees);
      while (cache.size > 4) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      return trees;
    }
    const readDetail = async (id: string): Promise<Tree | null> => {
      const row = rows.get(id);
      if (!row) return null;
      const shard = row[7];
      const cached = cache.get(shard);
      if (cached) {
        cache.delete(shard);
        cache.set(shard, cached);
        const tree = cached.get(id) ?? null;
        if (
          geometryReady &&
          tree !== null &&
          ((tree.position?.[0] ?? null) !== row[1] || (tree.position?.[1] ?? null) !== row[2])
        )
          throw new Error("Cached detail does not match exact geometry.");
        return tree;
      }
      let loading = pending.get(shard);
      if (!loading) {
        loading = readShard(shard);
        pending.set(shard, loading);
      }
      try {
        return (await loading).get(id) ?? null;
      } finally {
        pending.delete(shard);
      }
    };
    const active = engine(index, readDetail, controller, detach);
    if (!split) return active;
    const spatialReady = (async () => {
      const asset = descriptor.geometry;
      if (asset === undefined) throw new Error("Missing geometry asset.");
      const bytes = await readVerifiedAsset(
        new URL(asset.file, base),
        asset.sha256,
        controller.signal,
      );
      const decoded = new Uint8Array(
        await new Response(
          new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
        ).arrayBuffer(),
      );
      controller.signal.throwIfAborted();
      if (decoded.length !== index.rows.length * 16) throw new Error("Invalid geometry length.");
      const value = new DataView(new ArrayBuffer(8));
      const count = index.rows.length;
      const coordinates = new Float64Array(count * 2);
      let located = 0;
      for (let i = 0; i < count; i++) {
        for (let column = 0; column < 2; column++) {
          for (let lane = 0; lane < 8; lane++)
            value.setUint8(lane, decoded[column * count * 8 + lane * count + i] ?? 0);
          const coordinate = value.getFloat64(0, true);
          coordinates[i * 2 + column] = coordinate;
        }
        const lon = coordinates[i * 2];
        const lat = coordinates[i * 2 + 1];
        if (lon === undefined || lat === undefined || Number.isNaN(lon) !== Number.isNaN(lat))
          throw new Error("Invalid geometry coordinates.");
        if (!Number.isNaN(lon)) {
          if (
            !Number.isFinite(lon) ||
            !Number.isFinite(lat) ||
            !contains(dataset.bounds, [lon, lat])
          )
            throw new Error("Geometry lies outside catalogue bounds.");
          located++;
        }
      }
      if (dataset.locatedCount !== undefined && located !== dataset.locatedCount)
        throw new Error("Geometry count does not match catalogue.");
      const earlyDetails = new Map<string, Tree>();
      for (const shard of cache.values())
        for (const [id, tree] of shard) earlyDetails.set(id, tree);
      for (const [i, row] of index.rows.entries()) {
        const tree = earlyDetails.get(row[0]);
        if (tree === undefined) continue;
        const lon = coordinates[i * 2];
        const lat = coordinates[i * 2 + 1];
        if (
          (tree.position?.[0] ?? null) !== (lon === undefined || Number.isNaN(lon) ? null : lon) ||
          (tree.position?.[1] ?? null) !== (lat === undefined || Number.isNaN(lat) ? null : lat)
        )
          throw new Error("Cached detail does not match exact geometry.");
      }
      for (const [i, row] of index.rows.entries()) {
        const lon = coordinates[i * 2];
        const lat = coordinates[i * 2 + 1];
        row[1] = lon === undefined || Number.isNaN(lon) ? null : lon;
        row[2] = lat === undefined || Number.isNaN(lat) ? null : lat;
      }
      geometryReady = true;
      // Text and identifier normalisation are unchanged; only filters that saw no positions go.
      active.invalidateSpatial();
    })();
    // Keep failures observable through the session promise without an unhandled rejection.
    void spatialReady.catch(() => undefined);
    return {
      query(query) {
        if (!geometryReady && query.area !== null)
          throw new Error("Exact area search is still loading.");
        const result = active.query(query);
        return {
          ...result,
          items: geometryReady
            ? result.items
            : result.items.map((item) => ({ ...item, positionPending: true as const })),
          spatialReady: geometryReady,
        };
      },
      suggest: (text) => active.suggest(text),
      profile: active.profile,
      detail: readDetail,
      dispose: () => active.dispose(),
      spatialReady,
      hasGeometry: () => geometryReady,
    };
  } catch (error) {
    controller.abort();
    detach();
    throw error;
  }
}
