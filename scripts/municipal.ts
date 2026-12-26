import proj4 from "proj4";
import { z } from "zod";
import type { Tree, Measurement, Position, Bounds } from "../src/domain.ts";
import { contains } from "../src/domain.ts";

type Fields = Omit<Tree, "dataset" | "position">;
type City = "nottingham" | "helsinki" | "copenhagen";
const unknown: Measurement = { kind: "unknown" };
function defaults(sourceId: string): Fields {
  return {
    sourceId,
    idScope: "release",
    tag: null,
    scientificName: null,
    commonName: null,
    location: null,
    height: unknown,
    crown: unknown,
    circumference: unknown,
    plantingYear: null,
    plantingEstimated: false,
    age: null,
    observedAt: null,
    status: "unknown",
  };
}
function text(value: string | null) {
  return value?.trim() || null;
}
function joined(parts: (string | null)[], separator = " · ") {
  return [...new Set(parts.map(text).filter(Boolean))].join(separator) || null;
}
function planted(raw: string, year: number, notes: string[]) {
  if (!raw.trim()) return null;
  if (/^[1-9]\d{3}$/u.test(raw) && Number(raw) <= year) return Number(raw);
  notes.push(`Publisher planting year “${raw}” is outside 1000–${year}. Planting is unconfirmed.`);
  return null;
}
function point(wkt: string): Position {
  const match = /^POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)$/u.exec(wkt);
  if (!match) throw Error("Expected WFS POINT");
  return [Number(match[1]), Number(match[2])];
}
// Broad guards catch changed CRS, unit and axis order. The actual published bounds use every point.
const area: Record<City, Bounds> = {
  nottingham: [-1.4, 52.8, -1, 53.15],
  helsinki: [24.6, 60, 25.4, 60.4],
  copenhagen: [12.3, 55.5, 12.8, 55.9],
};
function feature(city: City, coordinates: Position, atlas: Fields, notes: string[]) {
  if (!contains(area[city], coordinates))
    throw Error(`Unexpected ${city} position for ${atlas.sourceId}`);
  if (notes.length) atlas.qualityNotes = notes;
  return { type: "Feature", geometry: { type: "Point", coordinates }, properties: { atlas } };
}
export type MunicipalFeature = ReturnType<typeof feature>;

const danish = z.object({
  uuid: z.uuid(),
  id: z.string(),
  traeart: z.string(),
  dansk_navn: z.string(),
  bydelsnavn: z.string(),
  planteaar: z.string(),
  wkb_geometry: z.string(),
});
export function copenhagen(row: unknown, year: number) {
  const r = danish.parse(row);
  const notes: string[] = [];
  const noName = r.dansk_navn.endsWith(", ikke navngivet på dansk");
  if (noName) notes.push(`No Danish name supplied (“${r.dansk_navn}”).`);
  return feature(
    "copenhagen",
    point(r.wkb_geometry),
    {
      ...defaults(r.uuid),
      tag: text(r.id),
      commonName: noName ? null : text(r.dansk_navn),
      scientificName: text(r.traeart),
      location: text(r.bydelsnavn),
      plantingYear: planted(r.planteaar, year, notes),
    },
    notes,
  );
}

const finnish = z.object({
  id: z.string().regex(/^[1-9]\d*$/u),
  tunnus: z.string(),
  kadunnimi: z.string(),
  puistonnimi: z.string(),
  suomenknimi: z.string(),
  suku: z.string(),
  laji: z.string(),
  kokoluokka: z.enum([
    "",
    "0 - 10 cm",
    "10 - 20 cm",
    "20 - 30 cm",
    "30 - 50 cm",
    "50 - 70 cm",
    "70 cm -",
  ]),
  istutusvuosi: z.string(),
  geom: z.string(),
});
const gk25 = proj4(
  "+proj=tmerc +lat_0=0 +lon_0=25 +k=1 +x_0=25500000 +y_0=0 +ellps=GRS80 +units=m +no_defs",
  "WGS84",
);
export function helsinki(row: unknown, year: number) {
  const r = finnish.parse(row);
  const [north, east] = point(r.geom);
  const notes: string[] = [];
  const unspecified = ["Määrittelemättä", "TunnistamatonHAVU", "TunnistamatonLEHTI"].includes(
    r.suku,
  );
  const unnamed = r.suomenknimi === "Ei 2012 Viljelykasvien nimistössä";
  const damaged = r.suku.includes("¿");
  if (unspecified) notes.push(`Species unidentified in the register (“${r.suku}”).`);
  if (unnamed) notes.push(`No Finnish name supplied (“${r.suomenknimi}”).`);
  if (damaged)
    notes.push(`Publisher scientific name has a damaged character (“${r.suku} ${r.laji}”).`);
  return feature(
    "helsinki",
    gk25.forward<Position>([east, north]),
    {
      ...defaults(r.id),
      tag: text(r.tunnus),
      commonName: unspecified || unnamed ? null : text(r.suomenknimi),
      scientificName: unspecified || damaged ? null : text([r.suku, r.laji].join(" ")),
      location: joined([r.kadunnimi, r.puistonnimi]),
      plantingYear: planted(r.istutusvuosi, year, notes),
      ...(r.kokoluokka
        ? {
            diameterAtBreastHeight:
              r.kokoluokka === "70 cm -"
                ? "70 cm and above (class)"
                : r.kokoluokka.replace(" - ", "–") + " (class)",
          }
        : {}),
    },
    notes,
  );
}

const uk = z.object({
  attributes: z.object({
    OBJECTID: z.int().positive(),
    Tree_ID: z.string().trim().min(1),
    Species: z.string().nullable(),
    Common_Name: z.string().nullable(),
    Site_Name: z.string().nullable(),
    Ward: z.string().nullable(),
    Age: z.string().nullable(),
    Height_m: z.number().nullable(),
    Crown_Spread_m: z.number().nullable(),
    Crown_Radius_m: z.number().nullable(),
    Trunk_DBH_cm: z.number().nullable(),
  }),
  geometry: z.object({ x: z.number(), y: z.number() }),
});
const nationalGrid = proj4(
  "+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +towgs84=446.448,-125.157,542.060,0.150,0.247,0.842,-20.489 +units=m +no_defs",
  "WGS84",
);
function metres(n: number | null): Measurement {
  return n !== null && n > 0 ? { kind: "value", unit: "m", value: n } : unknown;
}
export function nottingham(row: unknown, expectedId: number) {
  const { attributes: r, geometry: g } = uk.parse(row);
  if (r.OBJECTID !== expectedId) throw Error("Nottingham page ID mismatch");
  if (
    r.Crown_Spread_m !== null &&
    r.Crown_Radius_m !== null &&
    Math.abs(r.Crown_Spread_m - 2 * r.Crown_Radius_m) > 1e-8
  )
    throw Error("Inconsistent Nottingham crown dimensions");
  const notes: string[] = [];
  const age = text(r.Age),
    species = text(r.Species),
    common = text(r.Common_Name);
  const site = common?.startsWith("!") === true;
  const group = species?.startsWith("Mixed ") === true;
  const dead = species === "Dead";
  const undefinedSpecies = species?.startsWith("Unknown Species") === true;
  const special = site || group || dead || undefinedSpecies;
  const annotation =
    age !== null && ["Stump", "Unused", "New Location", "Tree Pit Exists"].includes(age)
      ? age
      : null;
  const sourceStatus = annotation ?? (site ? common : dead ? species : null);
  const label = site ? common.replace(/^!X?\s*/u, "") : special ? species : null;
  if (special)
    notes.push(
      `Publisher labels: ${joined([species, common])}. These labels do not identify a species.`,
    );
  if (annotation || site || dead) notes.push("This record does not confirm a standing live tree.");
  if (age === "~~~") notes.push("Publisher age code “~~~” is uninterpreted.");
  const diameter = r.Trunk_DBH_cm;
  if (diameter !== null && diameter > 300)
    notes.push(
      `Suspect source diameter at breast height: ${diameter} cm. Excluded from the estimate above 300 cm.`,
    );
  if ((r.Crown_Spread_m ?? 0) > 50)
    notes.push("Crown spread exceeds 50 m. The source value may be wrong.");
  return feature(
    "nottingham",
    nationalGrid.forward<Position>([g.x, g.y]),
    {
      ...defaults(r.Tree_ID),
      scientificName: special ? null : species,
      commonName: special ? null : common,
      age: annotation || age === "Unknown" || age === "~~~" ? null : age,
      ...(sourceStatus === null ? {} : { sourceStatus }),
      location: joined([annotation, label, r.Site_Name, r.Ward]),
      height: metres(r.Height_m),
      crown: metres(r.Crown_Spread_m),
      ...(diameter !== null && diameter > 0 && diameter <= 300
        ? { diameterAtBreastHeight: `${diameter} cm (estimated)` }
        : {}),
    },
    notes,
  );
}
