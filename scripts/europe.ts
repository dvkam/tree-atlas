import { z } from "zod";
import type { Bounds, Measurement, Position } from "../src/domain.ts";
import { atlasFields, point } from "./ckan.ts";
import type { MunicipalRecord } from "./download-municipal.ts";
import { records } from "./csv.ts";

const text = z.string().trim();
const nullable = text.nullable().transform((value) => value || null);
const unknown: Measurement = { kind: "unknown" };
const number = z
  .string()
  .regex(/^-?\d+(?:\.\d+)?$/u)
  .transform(Number);
const dimension = z.union([z.literal("").transform(() => null), number]);

function metric(
  value: number | null,
  unit: "m" | "cm",
  label: string,
  notes: string[],
): Measurement {
  if (value === null || value === 0) return unknown;
  if (value < 0) {
    notes.push(`Negative source ${label} (${value} ${unit}) left unknown.`);
    return unknown;
  }
  // These are flags for review, not corrections to the publisher's measurements.
  if (value > (unit === "m" ? 50 : 900))
    notes.push(`Unusually large source ${label} (${value} ${unit}). Verify before use.`);
  return { kind: "value", unit, value };
}
function planted(value: number | null, year: number, notes: string[]) {
  if (value === null || (value >= 1000 && value <= year)) return value;
  notes.push(
    `Publisher planting year “${value}” is outside 1000–${year}. Planting is unconfirmed.`,
  );
  return null;
}
function joined(parts: (string | null)[], delimiter = " ") {
  return parts.filter(Boolean).join(delimiter) || null;
}
function warnings(notes: string[]) {
  return notes.length ? { qualityNotes: notes } : {};
}

export function municipalPoint(
  area: Bounds,
  xy: Position | null,
  id: string,
  fields: Parameters<typeof atlasFields>[1],
): MunicipalRecord {
  if (xy !== null) return point(area, xy, id, fields);
  const atlas = atlasFields(id, fields);
  (atlas.qualityNotes ??= []).push("No coordinates in the published inventory.");
  return { type: "Feature", geometry: null, properties: { atlas } };
}

const slovak = z.object({
  GS_ID: z.int().nullable(),
  vyska_7: z.number().nullable(),
  lokalita: nullable,
  NM4: nullable,
});

export function bratislava(id: string, xy: Position | null, input: unknown) {
  const tree = slovak.parse(input);
  const notes: string[] = [];
  return municipalPoint([16.8, 47.9, 17.4, 48.4], xy, id, {
    tag: tree.GS_ID === null ? null : String(tree.GS_ID),
    location: joined([tree.lokalita, tree.NM4], " · "),
    height: metric(tree.vyska_7, "m", "height", notes),
    ...warnings(notes),
  });
}

const irish = z.object({
  ID: nullable,
  Species: nullable,
  Area: nullable,
  Age: nullable,
  Height: nullable,
  Spread: nullable,
});

function metres(label: string | null): Measurement {
  if (label === null) return unknown;
  if (label === "Up to 3m") return { kind: "range", min: 0, max: 3, unit: "m" };
  const over = /^Over (\d+)m$/u.exec(label);
  if (over) return { kind: "over", value: Number(over[1]), unit: "m" };
  const range = /^(\d+)(?: to |-)(\d+)m$/u.exec(label);
  if (range && Number(range[1]) < Number(range[2]))
    return { kind: "range", min: Number(range[1]), max: Number(range[2]), unit: "m" };
  throw Error(`Unrecognised South Dublin size class: ${label}`);
}

export function southDublin(id: string, xy: Position | null, input: unknown) {
  const tree = irish.parse(input);
  const species = tree.Species;
  const unspecified = species !== null && /^(?:Unidentified|Unknown )/u.test(species);
  const group =
    species !== null && /^(?:Mixed |Fruit Tree Mix|G\. Shrubbery|Hedgerow )/u.test(species);
  const notes: string[] = [];
  if (unspecified) notes.push(`Species not identified (“${species}”).`);
  if (group) notes.push("This label may refer to a group or hedge.");
  return municipalPoint([-6.6, 53.15, -6.15, 53.45], xy, id, {
    tag: tree.ID,
    location: tree.Area,
    scientificName: unspecified || group ? null : species,
    commonName: group ? species : null,
    height: metres(tree.Height),
    crown: metres(tree.Spread),
    age: tree.Age,
    ...warnings(notes),
  });
}

const danish = z.object({
  PlanteAar: z.int().nullable(),
  FaeldetAar: z.int().nullable(),
  BotaniskNavn: nullable,
  DanskNavn: nullable,
});

export function vejle(id: string, xy: Position | null, input: unknown, year: number) {
  const tree = danish.parse(input);
  const notes: string[] = [];
  // Both fields mix Danish and botanical terms. They aren't interchangeable taxonomic keys.
  const names = [tree.DanskNavn, tree.BotaniskNavn].filter(
    (name) => name !== "_andet" && name !== "?",
  );
  const felled = tree.FaeldetAar;
  if (felled !== null && (felled < 1000 || felled > year)) throw Error("Verify felling year");
  return municipalPoint([8.9, 55.4, 9.95, 56.15], xy, id, {
    commonName: joined([...new Set(names)], " · "),
    plantingYear: planted(tree.PlanteAar, year, notes),
    ...(felled !== null ? { status: "removed", sourceStatus: `Fældet år: ${felled}` } : {}),
    ...warnings(notes),
  });
}

const austrian = z.object({
  Flaeche: text,
  BaumNr: text.min(1),
  Gattung: text,
  Art: text,
  Sorte: text,
  NameDeutsch: text,
  Hoehe: dimension,
  Schirmdurchmesser: dimension,
  Stammumfang: dimension,
  lon: number,
  lat: number,
  DatumExport: z.string().regex(/^\d{8}$/u),
});

export function linz(csv: string) {
  let exported: string | undefined;
  const features = Array.from(records(csv, ";"), (input, index) => {
    const tree = austrian.parse(input);
    exported ??= tree.DatumExport;
    if (tree.DatumExport !== exported) throw Error("Mixed Linz export dates");
    const notes: string[] = [];
    const scientificName = joined(
      [tree.Gattung, tree.Art, tree.Sorte].filter(
        (part) => part !== "-" && part !== "nicht bestimmt",
      ),
    );
    if (scientificName && scientificName.split("(").length !== scientificName.split(")").length)
      notes.push("The source botanical label appears truncated. Original spelling retained.");
    return point([14, 48.1, 14.55, 48.55], [tree.lon, tree.lat], `row-${index + 1}`, {
      tag: joined([tree.Flaeche, tree.BaumNr], "-"),
      scientificName,
      commonName: tree.NameDeutsch === "nicht bestimmt" ? null : tree.NameDeutsch || null,
      height: metric(tree.Hoehe, "m", "height", notes),
      crown: metric(tree.Schirmdurchmesser, "m", "crown diameter", notes),
      circumference: metric(tree.Stammumfang, "cm", "trunk circumference", notes),
      ...warnings(notes),
    });
  });
  const exportDate = z.iso.date().parse(exported?.replace(/^(\d{4})(\d{2})(\d{2})$/u, "$1-$2-$3"));
  return { features, exportDate };
}

const french = z.object({
  elem_point_id: text.regex(/^\d+$/u),
  code: text.min(1),
  code_parent_desc: text,
  genre_bota: text,
  espece: text,
  variete: text,
  anneedeplantation: z.union([
    z.literal("").transform(() => null),
    text.regex(/^\d{4}$/u).transform(Number),
  ]),
  anneeabattage: z.literal(""),
  hauteurarbre: z.enum(["", "Moins de 10 m", "de 10 m à 20 m", "Plus de 20 m"]),
  geo_point_2d: text,
});

export function grenoble(input: unknown, year: number): MunicipalRecord {
  const tree = french.parse(input);
  const notes: string[] = [];
  const label = joined([tree.genre_bota, tree.espece, tree.variete]);
  const missing = !tree.genre_bota || tree.genre_bota === "inconnu";
  if (missing && label) notes.push(`No genus supplied for “${label}”.`);
  let height: Measurement = unknown;
  if (tree.hauteurarbre === "Plus de 20 m") height = { kind: "over", value: 20, unit: "m" };
  if (tree.hauteurarbre === "de 10 m à 20 m")
    height = { kind: "range", min: 10, max: 20, unit: "m" };
  if (tree.hauteurarbre === "Moins de 10 m") {
    height = { kind: "range", min: 0, max: 10, unit: "m" };
    notes.push("Height class “Moins de 10 m” excludes 10 m.");
  }
  const fields = {
    tag: tree.code,
    location: tree.code_parent_desc || null,
    scientificName: missing ? null : label,
    plantingYear: planted(tree.anneedeplantation, year, notes),
    height,
    ...warnings(notes),
  };
  if (tree.geo_point_2d === ",") {
    notes.push("No coordinates in the city export.");
    const atlas = atlasFields(tree.elem_point_id, { ...fields, qualityNotes: notes });
    return { type: "Feature", geometry: null, properties: { atlas } };
  }
  const [lat, lon] = z.tuple([number, number]).parse(tree.geo_point_2d.split(","));
  return point([5.6, 45, 5.9, 45.35], [lon, lat], tree.elem_point_id, fields);
}

const geojson = z.object({
  type: z.literal("FeatureCollection"),
  crs: z.never().optional(),
  features: z
    .array(
      z.object({
        id: z.int().nonnegative().optional(),
        type: z.literal("Feature"),
        geometry: z.object({
          type: z.literal("Point"),
          coordinates: z.tuple([z.number(), z.number()]),
        }),
        properties: z.unknown(),
      }),
    )
    .min(1),
});
const dublinCounty = z.object({
  FID: z.int().nonnegative(),
  Tree_code: z.int().positive(),
  Location: nullable,
  Common_nam: nullable,
});
export function dunLaoghaire(input: unknown) {
  return geojson.parse(input).features.map(({ geometry, id, properties }, index) => {
    const tree = dublinCounty.parse(properties);
    if (id !== index || tree.FID !== index) throw Error("Unexpected DLR feature order");
    const label = tree.Common_nam;
    const site = label !== null && ["Stump", "Vacant tree pit", "Unknown - Dead"].includes(label);
    const unidentified = label?.startsWith("Unknown") === true;
    const notes: string[] = [];
    if (site) notes.push("This record does not confirm a standing live tree.");
    else if (unidentified) notes.push(`Species not identified (“${label}”).`);
    else if (label?.startsWith("Mixed ")) notes.push("This label may refer to a group.");
    return point([-6.4, 53.1, -6, 53.4], geometry.coordinates, String(tree.Tree_code), {
      location: tree.Location,
      commonName: site || unidentified ? null : label,
      ...(site ? { sourceStatus: label } : {}),
      ...warnings(notes),
    });
  });
}

const alsace = z.object({
  obj_ident: text.regex(/^\d+$/u),
  nom_rue: nullable,
  com_nom: nullable,
  libelle_es: nullable,
  date_plant: z.iso.date().nullable(),
  geo_point_2d: z.object({ lon: z.number(), lat: z.number() }),
});
export function mulhouse(input: unknown, year: number) {
  return geojson.parse(input).features.map(({ geometry, properties }) => {
    const tree = alsace.parse(properties);
    const [lon, lat] = geometry.coordinates;
    if (
      Math.abs(lon - tree.geo_point_2d.lon) > 1e-10 ||
      Math.abs(lat - tree.geo_point_2d.lat) > 1e-10
    )
      throw Error("Inconsistent Mulhouse coordinates");
    const notes: string[] = [];
    const placeholder = tree.date_plant === "1900-01-01";
    if (placeholder)
      notes.push("The frequent planting date 1900-01-01 may be a placeholder. Year left unknown.");
    const plantingYear =
      tree.date_plant && !placeholder
        ? planted(Number(tree.date_plant.slice(0, 4)), year, notes)
        : null;
    return point([7.1, 47.5, 7.6, 48], geometry.coordinates, tree.obj_ident, {
      location: joined([tree.nom_rue, tree.com_nom], " · "),
      scientificName: tree.libelle_es,
      plantingYear,
      ...warnings(notes),
    });
  });
}
