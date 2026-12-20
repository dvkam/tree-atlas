import { importUkTree } from "./import-uk.ts";
import { importAdditionalTree } from "./import-additional.ts";
import { z } from "zod";
import { positionSchema, preparedTreeSchema } from "./domain.ts";
import { preparedAdapters } from "./import-status.ts";
import type { DatasetId, Measurement, Tree } from "./domain.ts";

const collectionSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z
    .array(
      z.object({
        type: z.literal("Feature"),
        geometry: z.object({ type: z.literal("Point"), coordinates: positionSchema }).nullish(),
        properties: z.record(z.string(), z.unknown()),
      }),
    )
    .min(1),
});
const unknown: Measurement = { kind: "unknown" };
const esriSchema = z.object({
  spatialReference: z.object({ wkid: z.literal(4326) }),
  features: z
    .array(
      z.object({
        attributes: z.record(z.string(), z.unknown()),
        geometry: z.object({ x: z.number(), y: z.number() }),
      }),
    )
    .min(1),
});
function text(value: unknown): string | null {
  return (typeof value === "string" || typeof value === "number") && String(value).trim() !== ""
    ? String(value).trim()
    : null;
}
function positive(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value.replace(",", ".")) : value;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}
function scalar(value: unknown, unit: "m" | "cm"): Measurement {
  const n = positive(value);
  return n === null ? unknown : { kind: "value", value: n, unit };
}
function sizeClass(value: unknown, step: number): Measurement {
  const code = positive(value);
  if (code === null || !Number.isInteger(code) || code > 8) return unknown;
  if (code === 8) return { kind: "over", value: step * 7, unit: "m" };
  return {
    kind: "range",
    min: code === 1 ? 0 : step * (code - 1) + 1,
    max: step * code,
    unit: "m",
  };
}
function requiredId(value: unknown): string {
  const id = text(value);
  if (id === null) throw new Error("Source record has no identifier");
  return id;
}
function epoch(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const timestamp = z.number().finite().parse(value);
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) throw new Error("Invalid source date");
  return date;
}
/** Observation dates outside this year range are treated as source errors, not surveys. */
export const OBSERVATION_YEARS = { min: 1900, max: 2100 } as const;
/**
 * Converts an epoch-millisecond observation date to `YYYY-MM-DD`. An implausible year is
 * never corrected (0202 is not assumed to mean 2002): the date stays unknown and the original
 * timestamp is kept in a quality note. The range check also keeps years above 9999, which
 * `toISOString()` writes as `+0YYYYY`, out of the fixed-width date field.
 */
export function observationDate(value: unknown): { date: string | null; note: string | null } {
  const observed = epoch(value);
  if (observed === null) return { date: null, note: null };
  const year = observed.getUTCFullYear();
  if (year < OBSERVATION_YEARS.min || year > OBSERVATION_YEARS.max)
    return {
      date: null,
      note: `Source observation date ${observed.toISOString().slice(0, -5)}Z (year ${year}) is outside the supported range (${OBSERVATION_YEARS.min}–${OBSERVATION_YEARS.max}); kept as unknown. Source timestamp: ${String(value)}.`,
    };
  return { date: observed.toISOString().slice(0, 10), note: null };
}

/** Each import is all-or-nothing. Provider schema failures cannot publish a partial inventory. */
export function importInventory(dataset: DatasetId, raw: unknown): Tree[] {
  if (
    ![
      "vienna",
      "geneva",
      "porto",
      "amsterdam",
      "hamburg",
      "zurich",
      "london",
      "camden",
      "edinburgh",
      "belfast",
    ].includes(dataset)
  ) {
    const { features } = collectionSchema.parse(raw);
    const ids = new Set<string>();
    return features.map(({ geometry, properties }) => {
      const baked = preparedTreeSchema
        .omit({ dataset: true, position: true })
        .strict()
        .parse(properties["atlas"]);
      const atlas = preparedAdapters[dataset]?.(baked, properties) ?? baked;
      if (ids.has(atlas.sourceId)) throw new Error("Duplicate source identity");
      ids.add(atlas.sourceId);
      return preparedTreeSchema.parse({
        ...atlas,
        dataset,
        position: geometry?.coordinates ?? null,
      });
    });
  }
  const input =
    dataset === "geneva"
      ? (() => {
          const esri = esriSchema.parse(raw);
          return {
            type: "FeatureCollection",
            features: esri.features.map((f) => ({
              type: "Feature",
              properties: f.attributes,
              geometry: { type: "Point", coordinates: [f.geometry.x, f.geometry.y] },
            })),
          };
        })()
      : raw;
  const { features } = collectionSchema.parse(input);
  const genevaIds = new Map<string, number>();
  if (dataset === "geneva")
    for (const f of features) {
      const id = requiredId(f.properties["ID_ARBRE"]);
      genevaIds.set(id, (genevaIds.get(id) ?? 0) + 1);
    }
  const sourceIds = new Set<string>();
  return features.map(({ geometry, properties: p }) => {
    const uk =
      dataset === "london" ||
      dataset === "camden" ||
      dataset === "edinburgh" ||
      dataset === "belfast";
    if (geometry == null && dataset !== "amsterdam" && !uk)
      throw new Error("Missing source geometry");
    const position = geometry?.coordinates ?? null;
    const stableId = dataset === "geneva" ? requiredId(p["ID_ARBRE"]) : "";
    const conflict = (genevaIds.get(stableId) ?? 0) > 1;
    const sourceId =
      dataset === "geneva"
        ? conflict
          ? `${stableId}:object:${requiredId(p["OBJECTID"])}`
          : stableId
        : requiredId(
            p[
              dataset === "london"
                ? "uniqueid"
                : dataset === "camden"
                  ? ":id"
                  : dataset === "belfast"
                    ? "source_row"
                    : dataset === "amsterdam"
                      ? "id"
                      : dataset === "hamburg"
                        ? "baumid"
                        : dataset === "porto" || dataset === "zurich"
                          ? "objectid"
                          : "OBJECTID"
            ],
          );
    if (sourceIds.has(sourceId)) throw new Error("Duplicate source identity");
    sourceIds.add(sourceId);
    if (uk) return importUkTree(dataset, sourceId, p, position);
    if (dataset === "amsterdam" || dataset === "hamburg" || dataset === "zurich")
      return importAdditionalTree(dataset, sourceId, p, position);
    if (dataset === "porto")
      return preparedTreeSchema.parse({
        dataset,
        sourceId,
        idScope: "release",
        position,
        tag: null,
        scientificName: text(p["esp_nomecientifico"]),
        commonName: text(p["esp_nomecomum"]),
        location: null,
        height: unknown,
        crown: unknown,
        circumference: unknown,
        plantingYear: null,
        plantingEstimated: false,
        age: text(p["arv_intervalo_idade"]),
        observedAt: null,
        status: "unknown",
      });
    if (dataset === "geneva") {
      const planted = epoch(p["DATE_PLANTATION"]);
      const observed = observationDate(p["DATE_OBSERVATION"]);
      const year = planted?.getUTCFullYear() ?? null;
      const invalidYear = year !== null && (year < 1000 || year > 2200);
      const notes = [
        ...(invalidYear
          ? [
              `Source planting year ${year} is outside the supported range (1000–2200); kept as unknown. Source timestamp: ${String(p["DATE_PLANTATION"])}.`,
            ]
          : []),
        ...(observed.note === null ? [] : [observed.note]),
      ];
      return preparedTreeSchema.parse({
        dataset,
        sourceId,
        idScope: conflict ? "release" : "stable",
        position,
        tag: text(p["NO_INVENTAIRE"]),
        scientificName: text(p["NOM_COMPLET"]),
        commonName: null,
        location: text(p["SITUATION"]),
        height: scalar(p["HAUTEUR_TOTALE"], "m"),
        crown: scalar(p["DIAMETRE_COURONNE"], "m"),
        circumference: scalar(p["CIRCONFERENCE_1M"], "cm"),
        plantingYear: invalidYear ? null : year,
        ...(notes.length > 0 ? { qualityNotes: notes } : {}),
        plantingEstimated: p["DATE_PLANTATION_ESTIMEE"] === 1,
        age: null,
        observedAt: observed.date,
        status: p["SOUCHE"] === "Oui" ? "removed" : p["SOUCHE"] === "Non" ? "existing" : "unknown",
      });
    }
    const species = text(p["GATTUNG_ART"]);
    const match = species === null ? null : /^(.*?)\s*\(([^()]+)\)$/u.exec(species);
    return preparedTreeSchema.parse({
      dataset,
      sourceId,
      idScope: "release",
      position,
      tag: text(p["BAUMNUMMER"]),
      scientificName: match?.[1]?.trim() ?? species,
      commonName: match?.[2]?.trim() ?? null,
      location: text(p["OBJEKT_STRASSE"]),
      height: sizeClass(p["BAUMHOEHE"], 5),
      crown: sizeClass(p["KRONENDURCHMESSER"], 3),
      circumference: scalar(p["STAMMUMFANG"], "cm"),
      plantingYear: positive(p["PFLANZJAHR"]),
      plantingEstimated: false,
      age: null,
      observedAt: null,
      status: "unknown",
    });
  });
}
