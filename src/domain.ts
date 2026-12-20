import { z } from "zod";
import { datasetIdSchema } from "./datasets.ts";
export { datasetIdSchema } from "./datasets.ts";
export type { DatasetId } from "./datasets.ts";

export const positionSchema = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
export const boundsSchema = z
  .tuple([z.number(), z.number(), z.number(), z.number()])
  .refine(
    ([w, s, e, n]) => w >= -180 && e <= 180 && s >= -90 && n <= 90 && w < e && s < n,
    "Invalid geographic bounds",
  );
export type Position = z.infer<typeof positionSchema>;
export type Bounds = z.infer<typeof boundsSchema>;

export const observedAtSchema = z
  .string()
  .regex(
    /^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/u,
    "Invalid observedAt format",
  )
  .refine((value) => {
    const parts = value.split("-").map(Number);
    const year = parts[0] ?? 0;
    if (year < 1000 || year > 2200) return false;
    if (parts.length < 3) return true;
    const month = parts[1] ?? 0;
    const day = parts[2] ?? 0;
    const check = new Date(Date.UTC(year, month - 1, day));
    return (
      check.getUTCFullYear() === year &&
      check.getUTCMonth() === month - 1 &&
      check.getUTCDate() === day
    );
  }, "Implausible or invalid observedAt date");

export const measurementSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("unknown") }),
  z.object({ kind: z.literal("value"), value: z.number().positive(), unit: z.enum(["m", "cm"]) }),
  z
    .object({
      kind: z.literal("range"),
      min: z.number().nonnegative(),
      max: z.number().positive(),
      unit: z.enum(["m", "cm"]),
    })
    .refine(({ min, max }) => min <= max, "A range's minimum must not exceed its maximum"),
  z.object({ kind: z.literal("over"), value: z.number().positive(), unit: z.enum(["m", "cm"]) }),
]);
export type Measurement = z.infer<typeof measurementSchema>;
export const treeSchema = z.object({
  dataset: datasetIdSchema,
  sourceId: z.string().min(1),
  idScope: z.enum(["stable", "release"]),
  position: positionSchema.nullable(),
  tag: z.string().nullable(),
  scientificName: z.string().nullable(),
  commonName: z.string().nullable(),
  location: z.string().nullable(),
  height: measurementSchema,
  crown: measurementSchema,
  circumference: measurementSchema,
  plantingYear: z.number().int().min(1000).max(2200).nullable(),
  plantingEstimated: z.boolean(),
  age: z.string().nullable(),
  // Legacy archived pilot releases (e.g. geneva-d4250459b8e3aba6) contain pre-normalised dates;
  // new imports and release builds enforce observedAtSchema via preparedTreeSchema.
  observedAt: z.string().nullable(),
  status: z.enum(["existing", "removed", "unknown"]),
  /**
   * The publisher's verbatim status where the source supplies one, e.g. Bordeaux `MORT`.
   * Optional so older releases stay valid; older clients strip it and still show `status`.
   */
  sourceStatus: z.string().min(1).optional(),
  qualityNotes: z.array(z.string()).optional(),
});
export type Tree = z.infer<typeof treeSchema>;
export const preparedTreeSchema = treeSchema.extend({
  observedAt: observedAtSchema.nullable(),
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
  viewBounds: boundsSchema.optional(),
  map: z
    .object({
      file: z.string().regex(/^releases\/[a-zA-Z0-9-]+\/map\.bin$/u),
      sha256: z.string().regex(/^[a-f0-9]{64}$/u),
    })
    .optional(),
  release: z.string().regex(/^[a-zA-Z0-9-]+$/u),
  file: z.string().regex(/^releases\/[a-zA-Z0-9-]+\/[a-z]+\.json$/u),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  count: z.number().int().positive(),
  locatedCount: z.number().int().nonnegative().optional(),
  fetchedAt: z.iso.datetime(),
  sourceUrl: z.url(),
  attribution: z.string(),
  license: z.string(),
  licenseUrl: z.url(),
  coverage: z.string(),
  scope: z.enum(["study", "full"]).optional(),
});
export type Dataset = z.infer<typeof datasetSchema>;
export const manifestSchema = z.object({
  version: z.literal(1),
  publishedAt: z.iso.datetime(),
  provenance: z.string().regex(/^provenance\/[a-f0-9]{64}\.json$/u),
  datasets: z.array(datasetSchema).min(1),
});
export type Manifest = z.infer<typeof manifestSchema>;
export const releaseSchema = z.object({
  version: z.literal(1),
  dataset: datasetIdSchema,
  release: z.string(),
  trees: z.array(treeSchema).min(1),
});
export type Release = z.infer<typeof releaseSchema>;
export const preparedReleaseSchema = releaseSchema.extend({
  trees: z.array(preparedTreeSchema).min(1),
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
