import { z, positiveInt, nonnegativeInt } from "./validation.ts";
import { boundsSchema, datasetSchema, treeSchema, positionSchema } from "./domain.ts";

const requestId = nonnegativeInt;
export const inventoryQuerySchema = z.object({
  q: z.string().check(z.maxLength(500)),
  area: z.nullable(boundsSchema),
  viewport: z.nullable(boundsSchema),
  zoom: z.number().check(z.gte(0), z.lte(24)),
  offset: nonnegativeInt,
  limit: z.int().check(z.gte(1), z.lte(100)),
  group: z.optional(z.nullable(z.object({ id: nonnegativeInt, part: z.nullable(nonnegativeInt) }))),
});
export const inventoryRequestSchema = z.discriminatedUnion("kind", [
  z.object({ id: requestId, kind: z.literal("init"), base: z.url(), dataset: datasetSchema }),
  z.object({ id: requestId, kind: z.literal("query"), query: inventoryQuerySchema }),
  z.object({ id: requestId, kind: z.literal("suggest"), text: z.string().check(z.maxLength(500)) }),
  z.object({ id: requestId, kind: z.literal("detail"), sourceId: z.string() }),
  // Withdraws the request with this id. A request that already started still finishes.
  z.object({ id: requestId, kind: z.literal("cancel") }),
]);
export type InventoryRequest = z.infer<typeof inventoryRequestSchema>;
const summarySchema = z.extend(
  z.pick(treeSchema, {
    dataset: true,
    sourceId: true,
    position: true,
    tag: true,
    scientificName: true,
    commonName: true,
    location: true,
  }),
  { positionPending: z.optional(z.literal(true)) },
);
const resultSchema = z.object({
  total: nonnegativeInt,
  items: z.array(summarySchema).check(z.maxLength(100)),
  markers: z
    .array(
      z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("tree"), tree: summarySchema }),
        z.object({
          kind: z.literal("cluster"),
          id: z.number(),
          position: positionSchema,
          count: positiveInt,
          zoom: z.number(),
          members: z.boolean(),
          part: z.optional(z.nullable(nonnegativeInt)),
        }),
      ]),
    )
    .check(z.maxLength(1000)),
  mapAggregated: z.boolean(),
  elapsedMs: z.number().check(z.nonnegative()),
  spatialReady: z.optional(z.boolean()),
});
const fieldProfileSchema = z.object({
  records: nonnegativeInt,
  example: z.nullable(z.string().check(z.maxLength(200))),
});
export const searchProfileSchema = z.object({
  species: fieldProfileSchema,
  location: fieldProfileSchema,
  tag: fieldProfileSchema,
});
export const inventoryResponseSchema = z.discriminatedUnion("kind", [
  z.object({ id: requestId, kind: z.literal("spatial"), error: z.nullable(z.string()) }),
  z.object({ id: requestId, kind: z.literal("ready"), profile: z.optional(searchProfileSchema) }),
  z.object({ id: requestId, kind: z.literal("result"), result: resultSchema }),
  z.object({
    id: requestId,
    kind: z.literal("suggestions"),
    values: z
      .array(z.object({ text: z.string(), field: z.enum(["species", "location", "tag"]) }))
      .check(z.maxLength(8)),
  }),
  z.object({ id: requestId, kind: z.literal("record"), tree: z.nullable(treeSchema) }),
  z.object({ id: requestId, kind: z.literal("error"), message: z.string() }),
]);
export type InventoryResponse = z.infer<typeof inventoryResponseSchema>;
