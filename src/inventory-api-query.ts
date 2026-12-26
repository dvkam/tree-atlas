import { contains, positionSchema, treeSchema } from "./domain.ts";
import type { Dataset } from "./domain.ts";
import { maxMapZoom } from "./index-format.ts";
import type { InventoryQuery, InventoryResult, MapItem, Summary } from "./index-format.ts";
import { z, nonnegativeInt } from "./validation.ts";

const summary = z.pick(treeSchema, {
  dataset: true,
  sourceId: true,
  position: true,
  tag: true,
  scientificName: true,
  commonName: true,
  location: true,
});
const pageSchema = z.object({
  total: nonnegativeInt,
  items: z.array(summary).check(z.maxLength(100)),
  elapsedMs: z.number().check(z.nonnegative()),
});
const markerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("tree"), tree: summary }),
  z.object({
    kind: z.literal("cluster"),
    id: nonnegativeInt,
    cell: z.string().check(z.regex(/^(?:[0-9]|[12][0-9]):(?:[0-9]|[12][0-9])$/u)),
    position: positionSchema,
    count: z.int().check(z.gte(2)),
    zoom: z.int().check(z.gte(0), z.lte(maxMapZoom)),
    members: z.boolean(),
  }),
]);
const resultSchema = z.extend(pageSchema, {
  dataset: z.string(),
  release: z.string(),
  locatedTotal: nonnegativeInt,
  viewportLocatedTotal: nonnegativeInt,
  markers: z.optional(z.array(markerSchema).check(z.maxLength(1000))),
  mapAggregated: z.boolean(),
  spatialReady: z.literal(true),
});

type Scope = Pick<InventoryQuery, "q" | "area" | "viewport" | "zoom">;
type Page = z.infer<typeof pageSchema>;
type Grid = {
  scope: Scope;
  cells: Map<number, { cell: string; count: number }>;
};
type MapState = {
  key: string;
  total: number;
  locatedTotal: number;
  viewportLocatedTotal: number;
  markers: MapItem[];
  mapAggregated: boolean;
};

// API cluster IDs are reused across views. Pair them with an opaque grid token,
// outside the worker's range of part numbers (zero-based row indexes).
let nextGridToken = Number.MAX_SAFE_INTEGER;
export class UnavailableGroupError extends Error {
  constructor() {
    super("This map group is no longer available. Show all results to continue.");
  }
}

function matches(tree: Summary, dataset: Dataset, scope: Scope): boolean {
  if (tree.dataset !== dataset.id) return false;
  if (tree.position === null) return scope.area === null;
  return (
    contains(dataset.bounds, tree.position) &&
    (scope.area === null || contains(scope.area, tree.position))
  );
}

function validatePage(page: Page, dataset: Dataset, scope: Scope, offset: number, limit: number) {
  if (
    page.total > dataset.count ||
    page.items.length !== Math.min(limit, Math.max(0, page.total - offset)) ||
    new Set(page.items.map((item) => item.sourceId)).size !== page.items.length ||
    !page.items.every((item) => matches(item, dataset, scope))
  )
    throw new Error("Inventory page does not match the request.");
}

function readMap(
  dataset: Dataset,
  scope: Scope,
  result: z.infer<typeof resultSchema>,
  token: number,
) {
  if (result.markers === undefined) throw new Error("Missing inventory markers.");
  const cells: Grid["cells"] = new Map();
  const ids = new Set<number>();
  const names = new Set<string>();
  const singles = new Set<string>();
  let total = 0;
  const markers = result.markers.map((marker): MapItem => {
    if (scope.viewport === null) throw new Error("Unexpected inventory markers.");
    if (marker.kind === "tree") {
      const tree = marker.tree;
      if (
        tree.position === null ||
        !matches(tree, dataset, scope) ||
        !contains(scope.viewport, tree.position) ||
        singles.has(tree.sourceId)
      )
        throw new Error("Invalid inventory marker.");
      singles.add(tree.sourceId);
      total++;
      return marker;
    }
    const { cell, ...cluster } = marker;
    if (ids.has(cluster.id) || names.has(cell) || !contains(scope.viewport, cluster.position))
      throw new Error("Invalid inventory cluster.");
    ids.add(cluster.id);
    names.add(cell);
    total += cluster.count;
    if (!cluster.members) return cluster;
    cells.set(cluster.id, { cell, count: cluster.count });
    return { ...cluster, part: token };
  });
  const aggregated = ids.size > 0;
  if (total !== result.viewportLocatedTotal || result.mapAggregated !== aggregated)
    throw new Error("Inventory marker counts do not match.");
  return { markers, cells };
}

/** Keep only one reusable marker set. A group also remembers the grid it was opened from,
 * because selecting a badge may zoom the map before the first member page arrives. */
export function createApiQuery(
  dataset: Dataset,
  post: (path: string, body: object, signal: AbortSignal) => Promise<unknown>,
) {
  let cached: MapState | undefined;
  const grids = new Map<number, Grid>();
  async function load(scope: Scope, offset: number, limit: number, signal: AbortSignal) {
    // Dataset and release are immutable for this entire client.
    const key = JSON.stringify(scope);
    // The opt-out parameter costs more than an empty array for an empty viewport.
    const previous = cached?.key === key && cached.markers.length > 0 ? cached : undefined;
    const result = resultSchema.parse(
      await post(
        "query",
        {
          // Match the v1 JSON defaults. Keep the complete scope in the reuse key above.
          zoom: scope.zoom,
          q: scope.q || undefined,
          area: scope.area ?? undefined,
          viewport: scope.viewport ?? undefined,
          offset: offset || undefined,
          limit: limit === 30 ? undefined : limit,
          ...(previous ? { includeMarkers: false } : {}),
        },
        signal,
      ),
    );
    signal.throwIfAborted();
    validatePage(result, dataset, scope, offset, limit);
    const { total, locatedTotal, viewportLocatedTotal, mapAggregated, items, elapsedMs } = result;
    if (
      result.dataset !== dataset.id ||
      result.release !== dataset.release ||
      locatedTotal > total ||
      viewportLocatedTotal > locatedTotal ||
      (scope.area !== null && locatedTotal !== total) ||
      (scope.q === "" &&
        scope.area === null &&
        (total !== dataset.count ||
          (dataset.locatedCount !== undefined && locatedTotal !== dataset.locatedCount)))
    )
      throw new Error("Search results do not match the published release.");
    if (previous !== undefined) {
      if (
        previous.total !== total ||
        previous.locatedTotal !== locatedTotal ||
        previous.viewportLocatedTotal !== viewportLocatedTotal ||
        previous.mapAggregated !== mapAggregated
      )
        throw new Error("Inconsistent inventory page.");
      return { total, items, elapsedMs, markers: previous.markers, mapAggregated };
    }
    const token = nextGridToken--;
    const { markers, cells } = readMap(dataset, scope, result, token);
    if (cells.size > 0) {
      grids.set(token, { scope, cells });
      // Keep the selected grid and recent renderings through camera transitions.
      if (grids.size > 8) {
        const oldest = grids.keys().next().value;
        if (oldest !== undefined) grids.delete(oldest);
      }
    }
    cached = { key, total, locatedTotal, viewportLocatedTotal, mapAggregated, markers };
    return { total, items, elapsedMs, markers, mapAggregated };
  }

  return async function query(
    input: InventoryQuery,
    signal: AbortSignal,
  ): Promise<InventoryResult> {
    const { q, area, viewport, zoom, group, offset, limit } = input;
    const scope = { q, area, viewport, zoom };
    if (group == null) return { ...(await load(scope, offset, limit, signal)), spatialReady: true };
    if (group.part === null) throw new UnavailableGroupError();
    const grid = grids.get(group.part);
    const member = grid?.cells.get(group.id);
    if (
      !grid ||
      !member ||
      grid.scope.q !== q ||
      JSON.stringify(grid.scope.area) !== JSON.stringify(area)
    )
      throw new UnavailableGroupError();
    grids.delete(group.part);
    grids.set(group.part, grid);
    const [raw, map] = await Promise.all([
      post("cluster-members", { ...grid.scope, cell: member.cell, offset, limit }, signal),
      viewport === null
        ? { markers: [], mapAggregated: false }
        : cached?.key === JSON.stringify(scope)
          ? cached
          : load(scope, 0, 1, signal),
    ]);
    const page = pageSchema.parse(raw);
    validatePage(page, dataset, grid.scope, offset, limit);
    const source = grid.scope.viewport;
    if (
      page.total !== member.count ||
      source === null ||
      !page.items.every((item) => item.position !== null && contains(source, item.position))
    )
      throw new Error("Inventory group does not match its map badge.");
    return { ...page, markers: map.markers, mapAggregated: map.mapAggregated, spatialReady: true };
  };
}
