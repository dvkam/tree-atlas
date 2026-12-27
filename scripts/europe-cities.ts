import proj4 from "proj4";
import { z } from "zod";
import type { Position } from "../src/domain.ts";
import { point } from "./ckan.ts";
import { municipalPoint } from "./europe.ts";
import { records } from "./csv.ts";

const text = z.string().trim();
const required = text.min(1);
const positive = z.int().positive();
const numeric = z
  .string()
  .regex(/^[0-9]+(?:\.[0-9]+)?$/u)
  .transform(Number)
  .pipe(z.number());
const coordinate = z.tuple([numeric, numeric]);
function position(value: string): Position {
  // Opendatasoft writes latitude first in its CSV geo_point_2d fields.
  const [lat, lon] = coordinate.parse(value.split(/,\s*/u));
  return [lon, lat];
}

function planting(value: string, year: number) {
  if (!value) return {};
  if (/^[1-9]\d{3}$/u.test(value) && Number(value) <= year) return { plantingYear: Number(value) };
  return { qualityNotes: [`Unconfirmed planting year “${value}” outside 1000–${year}.`] };
}

const utm = proj4("WGS84", "+proj=utm +zone=32 +ellps=GRS80 +units=m +no_defs");
const westphalia = z.object({
  id: z.string().regex(/^[a-f0-9]{8}:[a-f0-9]{8}$/u),
  kommune: z.literal("Dortmund"),
  geo_point_2d: required,
  ostwert: numeric,
  hochwert: numeric,
  art_botani: text,
  art_deutsc: text,
  pflanzjahr: text,
  ubz: text,
  statbezibe: text,
  stadtbezbe: text,
});
export function dortmund(input: unknown, year: number) {
  const r = westphalia.parse(input);
  const xy = position(r.geo_point_2d);
  const [x, y] = utm.forward(xy);
  if (!(Math.hypot(x - r.ostwert, y - r.hochwert) < 0.1))
    throw Error("Inconsistent Dortmund UTM position");
  return point([7.25, 51.35, 7.7, 51.65], xy, r.id, {
    location: [...new Set([r.ubz, r.statbezibe, r.stadtbezbe].filter(Boolean))].join(" · ") || null,
    scientificName: r.art_botani === "UNBEKANNT" ? null : r.art_botani || null,
    commonName: r.art_deutsc === "UNBEKANNT" ? null : r.art_deutsc || null,
    ...planting(r.pflanzjahr, year),
  });
}

const rhineland = z.object({
  column_1: required.regex(/^[^:]+$/u),
  column_3: required,
  column_4: required,
  column_7: text,
  column_8: text,
  column_9: text,
  berechnung2: text,
});
export function neuss(csv: string, year: number) {
  const seen = new Map<string, number>();
  const features = Array.from(records(csv, ";"), (input) => {
    const r = rhineland.parse(input);
    const id = r.column_1;
    seen.set(id, (seen.get(id) ?? 0) + 1);
    const unnamed = r.column_7.endsWith(" unbekannt") || r.column_7 === "Großstrauch";
    const data = planting(r.column_9, year);
    if (unnamed) (data.qualityNotes ??= []).push(`Publisher description: ${r.column_7}.`);
    return municipalPoint(
      [6.56, 51.08, 6.85, 51.29],
      r.berechnung2 ? position(r.berechnung2) : null,
      id,
      {
        tag: id,
        commonName: unnamed ? null : r.column_7 || null,
        scientificName: r.column_8.endsWith(" unbekannt") ? null : r.column_8 || null,
        location: [r.column_4, r.column_3].join(" · "),
        ...data,
      },
    );
  });
  // Some BaumIDs repeat even at identical positions. Preserve every occurrence.
  const ordinal = new Map<string, number>();
  for (const {
    properties: { atlas },
  } of features) {
    const id = atlas.sourceId;
    if (seen.get(id) === 1) continue;
    const index = (ordinal.get(id) ?? 0) + 1;
    ordinal.set(id, index);
    atlas.sourceId = `${id}:${index}`;
  }
  return features;
}

const optionalDay = z.union([z.literal(""), z.iso.date()]);
const wallonia = z.object({
  identifiant: required.regex(/^\d+$/u),
  acom_nom_m: required,
  rue_nom: text,
  genre: text,
  nom_vernaculaire: text,
  nom_latin: text,
  date_plantation: optionalDay,
  annee_plantation: text,
  stade_dev: text,
  mesur1_date: optionalDay,
  mesur2_date: optionalDay,
  abattu: z.enum(["", "Non"]),
  abattu_date: z.literal(""),
  geo_point_2d: required,
  geo_shape: required,
});
const shape = z.object({
  type: z.literal("Point"),
  coordinates: z.tuple([z.number(), z.number()]),
});
export function namur(input: unknown, day: string) {
  const r = wallonia.parse(input);
  const xy = position(r.geo_point_2d);
  const [x, y] = shape.parse(JSON.parse(r.geo_shape)).coordinates;
  if (x !== xy[0] || y !== xy[1]) throw Error("Inconsistent Namur point");
  if (r.date_plantation.slice(0, 4) !== r.annee_plantation || r.date_plantation > day)
    throw Error("Check Namur planting dates");
  const latest = r.mesur2_date || r.mesur1_date;
  if ((r.mesur2_date && r.mesur2_date < r.mesur1_date) || latest > day)
    throw Error("Check Namur measurement dates");
  const conflict = latest && latest < r.date_plantation;
  return point([4.65, 50.34, 5.05, 50.6], xy, r.identifiant, {
    location: [r.rue_nom, r.acom_nom_m].filter(Boolean).join(" · "),
    scientificName: r.nom_latin || r.genre || null,
    commonName: r.nom_vernaculaire || null,
    age: r.stade_dev || null,
    observedAt: conflict ? null : latest || null,
    plantingYear: r.annee_plantation ? Number(r.annee_plantation) : null,
    ...(conflict
      ? {
          qualityNotes: [
            `Measurement date ${latest} precedes reported planting on ${r.date_plantation}. Observation unconfirmed.`,
          ],
        }
      : {}),
    ...(r.abattu ? { sourceStatus: "Abattu: Non" } : {}),
  });
}

const iceland = z.object({
  OBJECTID: positive,
  TEG: required,
  FLOKKUR: required.nullable(),
  HEIMILD: z.enum(["Skógræktarfélag Reykjavíkur", "Borgarskógar"]).nullable(),
});
export function reykjavik(input: unknown, xy: Position) {
  const r = iceland.parse(input);
  const grove = r.TEG === "Trjálundur";
  const notes = [];
  if (grove) notes.push("Trjálundur denotes a grove.");
  if (r.HEIMILD) notes.push(`Heimild: ${r.HEIMILD}.`);
  return point([-22.08, 64.04, -21.55, 64.28], xy, String(r.OBJECTID), {
    commonName: grove ? null : r.TEG,
    ...(r.FLOKKUR ? { sourceStatus: r.FLOKKUR } : {}),
    ...(notes.length ? { qualityNotes: notes } : {}),
  });
}

const czech = z.object({
  ID_ISOP: positive,
  KOD: positive,
  TYP: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  NAZEV: required,
  DRUH: required.nullable(),
});
export function prague(input: unknown, xy: Position) {
  const r = czech.parse(input);
  const group = r.TYP === 2 ? "stromořadí (avenue)" : "skupina stromů (group)";
  return point([14.2, 49.9, 14.75, 50.2], xy, String(r.ID_ISOP), {
    commonName: r.DRUH,
    tag: String(r.KOD),
    location: `Praha · ${r.NAZEV}`,
    ...(r.TYP === 1 ? {} : { qualityNotes: [`Individual point in a protected ${group}.`] }),
  });
}

// ČÚZK returns Prague as one simple, closed outer ring. Reject multipart or
// ambiguous boundaries instead of silently treating holes as part of the city.
const boundary = z.object({
  geometryType: z.literal("esriGeometryPolygon"),
  spatialReference: z.object({ wkid: z.literal(4326) }),
  exceededTransferLimit: z.literal(false).optional(),
  features: z.tuple([
    z.object({
      attributes: z.object({ kod: z.literal(554782), nazev: z.literal("Praha") }),
      geometry: z.object({
        rings: z.tuple([
          z
            .array(z.tuple([z.number().min(14.2).max(14.75), z.number().min(49.9).max(50.2)]))
            .min(4),
        ]),
      }),
    }),
  ]),
});
export function pragueContains(input: unknown) {
  const [ring] = boundary.parse(input).features[0].geometry.rings;
  const first = ring[0],
    last = ring.at(-1);
  if (!first || !last || first[0] !== last[0] || first[1] !== last[1])
    throw Error("Open Prague boundary");
  return ([x, y]: Position) => {
    let inside = false;
    let [a, b] = first;
    for (const [c, d] of ring) {
      // Defer points within about a metre of the boundary for manual review.
      const length = (c - a) ** 2 + (d - b) ** 2;
      if (!length) continue;
      const t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / length));
      if ((x - a - t * (c - a)) ** 2 + (y - b - t * (d - b)) ** 2 < 1e-10)
        throw Error("Review point on Prague boundary");
      if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) inside = !inside;
      a = c;
      b = d;
    }
    return inside;
  };
}
