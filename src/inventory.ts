import type { InventoryColumns } from "./index-codec.ts";
import { decodeColumns, decodeCoordinates, inventoryColumns, inventoryRow } from "./index-codec.ts";
import { readVerifiedAsset } from "./verified-asset.ts";
import Supercluster from "supercluster";
import type { PointFeature } from "supercluster";
import { contains, releaseSchema } from "./domain.ts";
import type { Bounds, Dataset, Tree } from "./domain.ts";
import { countyRelease } from "./related-inventories.ts";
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

function dictionary(index: InventoryColumns, value: number): string | null {
  if (value === -1) return null;
  const text = index.strings[value];
  if (text === undefined) throw new Error("Invalid inventory dictionary reference.");
  return text;
}
function summary(index: InventoryColumns, row: IndexRow): Summary {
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
/** Strict source order proves uniqueness and lets detail lookups reuse the ID column.
 * Older or unsorted inputs still need a full duplicate check, in their original order. */
function sourceLookup(ids: readonly string[]) {
  if (!ids.every((id, i) => i === 0 || id > (ids[i - 1] ?? ""))) {
    const positions = new Map<string, number>();
    ids.forEach((id, i) => {
      if (positions.has(id)) throw new Error("Invalid or duplicate inventory index record.");
      positions.set(id, i);
    });
    return (id: string) => positions.get(id);
  }
  return (id: string) => {
    let low = 0;
    let high = ids.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      const candidate = ids[mid];
      if (candidate === undefined) return undefined;
      if (candidate === id) return mid;
      if (candidate < id) low = mid + 1;
      else high = mid;
    }
    return undefined;
  };
}

/** Both decoders already checked that coordinates are paired and within world bounds. */
function validatePositions(coordinates: Float64Array | null, bounds: Bounds) {
  if (coordinates === null) return 0;
  let located = 0;
  for (let i = 0; i < coordinates.length; i += 2) {
    const lon = coordinates[i];
    const lat = coordinates[i + 1];
    if (lon === undefined || lat === undefined) throw new Error("Invalid geometry length.");
    if (Number.isNaN(lon)) continue;
    if (!contains(bounds, [lon, lat])) throw new Error("Geometry lies outside catalogue bounds.");
    located++;
  }
  return located;
}

function validateIndex(index: InventoryColumns, descriptor: IndexDescriptor, dataset: Dataset) {
  if (
    index.dataset !== dataset.id ||
    index.release !== dataset.release ||
    index.ids.length !== dataset.count ||
    descriptor.index.count !== dataset.count ||
    descriptor.details.reduce((sum, asset) => sum + asset.count, 0) !== dataset.count
  )
    throw new Error("Index does not match the catalogue.");
  const expected = descriptor.version === 3 ? 0 : dataset.locatedCount;
  const located = validatePositions(index.coordinates, dataset.bounds);
  if (expected !== undefined && located !== expected)
    throw new Error("Index does not match the catalogue.");
  const counts = descriptor.details.map(() => 0);
  const size = index.strings.length;
  for (let i = 0; i < index.ids.length; i++) {
    const shard = index.shard[i] ?? -1;
    const count = counts[shard];
    if (count === undefined) throw new Error("Invalid or duplicate inventory index record.");
    counts[shard] = count + 1;
    // The decoders check the lower bound (-1 means absent). The dictionary is dense.
    if (
      (index.tag[i] ?? size) >= size ||
      (index.scientific[i] ?? size) >= size ||
      (index.common[i] ?? size) >= size ||
      (index.location[i] ?? size) >= size
    )
      throw new Error("Invalid inventory dictionary reference.");
  }
  if (descriptor.details.some((asset, i) => asset.count !== counts[i]))
    throw new Error("Detail shard counts do not match the index.");
  const files = [
    descriptor.index.file,
    ...(descriptor.geometry === undefined ? [] : [descriptor.geometry.file]),
    ...descriptor.details.map((asset) => asset.file),
  ];
  if (new Set(files).size !== files.length) throw new Error("Duplicate inventory asset path.");
  return sourceLookup(index.ids);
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

// Decimal IDs already have their normalized spelling. Keep the original text, including zeros.
function normalizedIds(ids: readonly string[]) {
  return ids.every((id) => /^\d+$/u.test(id)) ? null : ids.map(normalizeText);
}

type Engine = InventorySession & { invalidateSpatial(): void; profile: SearchProfile };
function engine(
  index: InventoryColumns,
  readDetail: (sourceId: string) => Promise<Tree | null>,
  controller: AbortController,
  detach: () => void,
): Engine {
  const normalized = index.strings.map(normalizeText);
  const ids = normalizedIds(index.ids);
  const stats = suggestionStats(normalized, index);
  const profile = searchProfile(index.strings, index, stats);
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
    const community = index.release === countyRelease && term.startsWith("community: ");
    if (community) {
      // This release encodes location as "street · community" or a single field.
      // Every valid community also occurs with a street. A lone street cannot qualify.
      // Normalization removes the middle dot. Match the raw uppercase publisher label.
      const label = term.slice("community: ".length).toUpperCase();
      let named = false;
      let standalone = -1;
      const suffix = " · " + label;
      for (const [i, text] of index.strings.entries()) {
        if (text.endsWith(suffix)) {
          textMatch[i] = 1;
          named = true;
        } else if (text === label) standalone = i;
      }
      if (named && standalone >= 0) textMatch[standalone] = 1;
    } else if (term !== "")
      for (let i = 0; i < normalized.length; i++)
        if (normalized[i]?.includes(term) === true) textMatch[i] = 1;
    const matches = (reference: number) => reference >= 0 && textMatch[reference] === 1;
    const searchIds = ids ?? (/^\d+$/u.test(term) ? index.ids : null);
    const selected = new Uint32Array(index.ids.length);
    let count = 0;
    if (term === "" && area === null) {
      for (let i = 0; i < selected.length; i++) selected[i] = i;
      count = selected.length;
    } else {
      for (let i = 0; i < index.ids.length; i++) {
        if (area !== null) {
          const lon = index.coordinates?.[i * 2];
          const lat = index.coordinates?.[i * 2 + 1];
          if (lon === undefined || lat === undefined || !contains(area, [lon, lat])) continue;
        }
        if (
          community
            ? !matches(index.location[i] ?? -1)
            : term !== "" &&
              !matches(index.scientific[i] ?? -1) &&
              !matches(index.common[i] ?? -1) &&
              !matches(index.location[i] ?? -1) &&
              !matches(index.tag[i] ?? -1) &&
              !searchIds?.[i]?.includes(term)
        )
          continue;
        selected[count++] = i;
      }
    }
    const rows = count === selected.length ? selected : selected.slice(0, count);
    const points: PointFeature<PointProperties>[] = [];
    if (index.coordinates !== null) {
      for (const i of rows) {
        const lon = index.coordinates[i * 2];
        const lat = index.coordinates[i * 2 + 1];
        if (lon !== undefined && lat !== undefined && !Number.isNaN(lon))
          points.push({
            type: "Feature",
            geometry: { type: "Point", coordinates: [lon, lat] },
            properties: { row: i },
          });
      }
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
        return { kind: "tree", tree: summary(index, inventoryRow(index, i)) };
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
        items.push(summary(index, inventoryRow(index, i)));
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
        inventoryColumns(compactLegacy(release.trees, dataset)),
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
    if (split && descriptor.geometry?.count !== dataset.count)
      throw new Error("Invalid complete text index.");
    // Text leads on shared links. Overlap the large payload with text decompression,
    // validation and indexing. A failed geometry fetch must never prevent text search.
    const stored = await readVerifiedAsset(
      new URL(selectedIndex.file, base),
      selectedIndex.sha256,
      controller.signal,
    );
    const geometry = descriptor.geometry;
    const positions =
      geometry === undefined
        ? undefined
        : readVerifiedAsset(new URL(geometry.file, base), geometry.sha256, controller.signal);
    // Observe early rejections even when the text decoder subsequently throws.
    void positions?.catch(() => undefined);
    const unpacked = new Uint8Array(
      await new Response(
        new Blob([stored]).stream().pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer(),
    );
    controller.signal.throwIfAborted();
    const index =
      selectedIndex.encoding === "text-columns-v1"
        ? decodeColumns(unpacked, true)
        : selectedIndex.encoding === "columns-v1"
          ? decodeColumns(unpacked, false)
          : inventoryColumns(
              compactIndexSchema.parse(JSON.parse(new TextDecoder().decode(unpacked))),
            );
    const locate = validateIndex(index, descriptor, dataset);
    function byId(id: string) {
      const i = locate(id);
      return i === undefined ? undefined : inventoryRow(index, i);
    }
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
        const row = byId(tree.sourceId);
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
      const row = byId(id);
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
      if (positions === undefined) throw new Error("Missing geometry asset.");
      const bytes = await positions;
      const decoded = new Uint8Array(
        await new Response(
          new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
        ).arrayBuffer(),
      );
      controller.signal.throwIfAborted();
      const count = index.ids.length;
      const coordinates = decodeCoordinates(decoded, count);
      const located = validatePositions(coordinates, dataset.bounds);
      if (dataset.locatedCount !== undefined && located !== dataset.locatedCount)
        throw new Error("Geometry count does not match catalogue.");
      // Check just the cached detail shards before publishing any positions.
      for (const shard of cache.values())
        for (const [id, tree] of shard) {
          const i = locate(id);
          if (i === undefined) throw new Error("Detail record does not match its index.");
          const lon = coordinates[i * 2];
          const lat = coordinates[i * 2 + 1];
          if (
            (tree.position?.[0] ?? null) !==
              (lon === undefined || Number.isNaN(lon) ? null : lon) ||
            (tree.position?.[1] ?? null) !== (lat === undefined || Number.isNaN(lat) ? null : lat)
          )
            throw new Error("Cached detail does not match exact geometry.");
        }
      index.coordinates = coordinates;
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
