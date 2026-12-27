import { z, nonemptyString, positiveInt, nonnegativeInt } from "./validation.ts";
import { datasetIdSchema } from "./datasets.ts";
export { datasetIdSchema } from "./datasets.ts";
export type { DatasetId } from "./datasets.ts";

export const positionSchema = z.tuple([
  z.number().check(z.gte(-180), z.lte(180)),
  z.number().check(z.gte(-90), z.lte(90)),
]);
export const boundsSchema = z
  .tuple([z.number(), z.number(), z.number(), z.number()])
  .check(
    z.refine(
      ([w, s, e, n]) => w >= -180 && e <= 180 && s >= -90 && n <= 90 && w < e && s < n,
      "Invalid geographic bounds",
    ),
  );
export type Position = z.infer<typeof positionSchema>;
export type Bounds = z.infer<typeof boundsSchema>;

/** Observation dates outside this year range are treated as source errors, not surveys. */
export const OBSERVATION_YEARS = { min: 1900, max: 2100 } as const;
export const observedAtSchema = z.iso.date("Invalid observedAt date").check(
  z.refine((value) => {
    const year = Number(value.slice(0, 4));
    return year >= OBSERVATION_YEARS.min && year <= OBSERVATION_YEARS.max;
  }, "Implausible observedAt year"),
);

const positiveLength = z.number().check(z.positive());
const lengthUnit = z.enum(["m", "cm"]);
export const measurementSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("unknown") }),
  z.object({
    kind: z.literal("value"),
    value: positiveLength,
    unit: lengthUnit,
  }),
  z
    .object({
      kind: z.literal("range"),
      min: z.number().check(z.nonnegative()),
      max: positiveLength,
      unit: lengthUnit,
    })
    .check(z.refine(({ min, max }) => min <= max, "A range's minimum must not exceed its maximum")),
  z.object({
    kind: z.literal("over"),
    value: positiveLength,
    unit: lengthUnit,
  }),
]);
export type Measurement = z.infer<typeof measurementSchema>;
export const treeSchema = z.object({
  dataset: datasetIdSchema,
  sourceId: nonemptyString,
  idScope: z.enum(["stable", "release"]),
  position: z.nullable(positionSchema),
  tag: z.nullable(z.string()),
  scientificName: z.nullable(z.string()),
  commonName: z.nullable(z.string()),
  location: z.nullable(z.string()),
  height: measurementSchema,
  crown: measurementSchema,
  circumference: measurementSchema,
  // Source labels preserve open-ended classes and estimates without deriving girth.
  diameterAtBreastHeight: z.optional(nonemptyString),
  plantingYear: z.nullable(z.int().check(z.gte(1000), z.lte(2200))),
  plantingEstimated: z.boolean(),
  age: z.nullable(z.string()),
  // Legacy archived pilot releases (e.g. geneva-d4250459b8e3aba6) contain pre-normalised dates;
  // new imports and release builds enforce observedAtSchema via preparedTreeSchema.
  observedAt: z.nullable(z.string()),
  status: z.enum(["existing", "removed", "unknown"]),
  /**
   * The publisher's verbatim status where the source supplies one, e.g. Bordeaux `MORT`.
   * Optional so older releases stay valid; older clients strip it and still show `status`.
   */
  sourceStatus: z.optional(nonemptyString),
  qualityNotes: z.optional(z.array(z.string())),
});
export type Tree = z.infer<typeof treeSchema>;
export const preparedTreeSchema = z.extend(treeSchema, {
  observedAt: z.nullable(observedAtSchema),
});
/** Display text for a record's status that never hides a publisher status the enum lacks. */
export function statusLabel(tree: Pick<Tree, "status" | "sourceStatus">): string {
  const normalised = tree.status === "unknown" ? "Not recorded" : tree.status;
  if (tree.sourceStatus === undefined) return normalised;
  return tree.status === "unknown"
    ? `Publisher status: ${tree.sourceStatus}`
    : `${normalised} (publisher status: ${tree.sourceStatus})`;
}
export const datasetSchema = z.object({
  id: datasetIdSchema,
  city: z.string(),
  country: z.string(),
  center: positionSchema,
  bounds: boundsSchema,
  viewBounds: z.optional(boundsSchema),
  map: z.optional(
    z.object({
      file: z.string().check(z.regex(/^releases\/[a-zA-Z0-9-]+\/map\.bin$/u)),
      sha256: z.string().check(z.regex(/^[a-f0-9]{64}$/u)),
    }),
  ),
  release: z.string().check(z.regex(/^[a-zA-Z0-9-]+$/u)),
  file: z.string().check(z.regex(/^releases\/[a-zA-Z0-9-]+\/[a-z]+\.json$/u)),
  sha256: z.string().check(z.regex(/^[a-f0-9]{64}$/u)),
  count: positiveInt,
  locatedCount: z.optional(nonnegativeInt),
  fetchedAt: z.iso.datetime(),
  communitySha256: z.optional(z.string().check(z.regex(/^[a-f0-9]{64}$/u))),
  sourceUrl: z.url(),
  attribution: z.string(),
  license: z.string(),
  licenseUrl: z.url(),
  coverage: z.string(),
  scope: z.optional(z.enum(["study", "full"])),
});
export type Dataset = z.infer<typeof datasetSchema>;
export const manifestSchema = z.object({
  version: z.literal(1),
  publishedAt: z.iso.datetime(),
  provenance: z.string().check(z.regex(/^provenance\/[a-f0-9]{64}\.json$/u)),
  datasets: z.array(datasetSchema).check(z.minLength(1)),
});
export type Manifest = z.infer<typeof manifestSchema>;
export const releaseSchema = z.object({
  version: z.literal(1),
  dataset: datasetIdSchema,
  release: z.string(),
  trees: z.array(treeSchema).check(z.minLength(1)),
});
export type Release = z.infer<typeof releaseSchema>;
export const preparedReleaseSchema = z.extend(releaseSchema, {
  trees: z.array(preparedTreeSchema).check(z.minLength(1)),
});

export function contains(bounds: Bounds, [lon, lat]: Position): boolean {
  return lon >= bounds[0] && lon <= bounds[2] && lat >= bounds[1] && lat <= bounds[3];
}
export function treeKey(tree: Tree): string {
  return `${tree.dataset}:${tree.sourceId}`;
}
export function measurementLabel(value: Measurement): string {
  switch (value.kind) {
    case "unknown":
      return "Not recorded";
    case "value":
      return `${value.value} ${value.unit}`;
    case "over":
      return `Over ${value.value} ${value.unit}`;
    case "range":
      return `${value.min}–${value.max} ${value.unit}`;
  }
}
