import { z, nonemptyString, positiveInt, nonnegativeInt } from "./validation.ts";
import { datasetIdSchema } from "./domain.ts";
import type { Bounds, Tree } from "./domain.ts";

export const assetSchema = z.object({
  file: z.string().check(z.regex(/^releases\/[a-zA-Z0-9-]+\/[a-zA-Z0-9-]+\.bin$/u)),
  sha256: z.string().check(z.regex(/^[a-f0-9]{64}$/u)),
  count: positiveInt,
});
export const indexDescriptorSchema = z
  .object({
    version: z.union([z.literal(2), z.literal(3)]),
    dataset: datasetIdSchema,
    release: z.string(),
    index: z.extend(assetSchema, {
      encoding: z.optional(z.enum(["columns-v1", "text-columns-v1"])),
    }),
    geometry: z.optional(assetSchema),
    details: z.array(assetSchema).check(z.minLength(1)),
  })
  .check(
    z.refine(
      (value) => (value.version === 3) === (value.geometry !== undefined),
      "Invalid geometry descriptor",
    ),
  );
export type IndexDescriptor = z.infer<typeof indexDescriptorSchema>;
// Dictionary indexes use -1 for an absent value. Source IDs are never converted to numbers.
const dictionaryIndex = z.int().check(z.gte(-1));
export const indexRowSchema = z
  .tuple([
    nonemptyString,
    z.nullable(z.number().check(z.gte(-180), z.lte(180))),
    z.nullable(z.number().check(z.gte(-90), z.lte(90))),
    dictionaryIndex,
    dictionaryIndex,
    dictionaryIndex,
    dictionaryIndex,
    nonnegativeInt,
  ])
  .check(
    z.refine(
      (row) => (row[1] === null) === (row[2] === null),
      "Both coordinates must be present or absent",
    ),
  );
export const compactIndexSchema = z.object({
  version: z.literal(2),
  dataset: datasetIdSchema,
  release: z.string(),
  strings: z.array(z.string()),
  rows: z.array(indexRowSchema).check(z.minLength(1)),
});
export type CompactIndex = z.infer<typeof compactIndexSchema>;
export type IndexRow = z.infer<typeof indexRowSchema>;
export type Summary = Pick<
  Tree,
  "dataset" | "sourceId" | "position" | "tag" | "scientificName" | "commonName" | "location"
> & { positionPending?: true | undefined };
/** The closest map zoom. Records that stay grouped at this zoom are listed, not zoomed. */
export const maxMapZoom = 19;
export type MapItem =
  | { kind: "tree"; tree: Summary }
  | {
      kind: "cluster";
      id: number;
      position: [number, number];
      count: number;
      zoom: number;
      /** True when no map zoom separates the records; the engine lists them by `id`. */
      members: boolean;
      /** Worker: first overlapping row. API: opaque token for the grid that owns this badge. */
      part?: number | null | undefined;
    };
/** A map group to list: a cluster, or one overlapping part of it at the closest zoom. */
export type MapGroup = { id: number; part: number | null };
export type InventoryQuery = {
  q: string;
  area: Bounds | null;
  /** Null when the visible map shows no part of the world (beyond a pole). */
  viewport: Bounds | null;
  zoom: number;
  offset: number;
  limit: number;
  /** Lists the members of this map group from the same filter instead of all matches. */
  group?: MapGroup | null | undefined;
};
export type InventoryResult = {
  total: number;
  items: Summary[];
  markers: MapItem[];
  mapAggregated: boolean;
  elapsedMs: number;
  spatialReady?: boolean | undefined;
};
