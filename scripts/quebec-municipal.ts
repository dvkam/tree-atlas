import proj4 from "proj4";
import { z } from "zod";
import { ccBy, point } from "./ckan.ts";
import type { Source } from "./ckan.ts";
import { records } from "./csv.ts";
import { quebecCount } from "./quebec.ts";
import type { Position } from "../src/domain.ts";

const id = z.string().regex(/^[1-9]\d*$/u);
const text = z.string().trim();
const decimal = z
  .string()
  .regex(/^-?\d+(?:\.\d+)?$/u)
  .transform(Number)
  .pipe(z.number());
const diameter = z.union([
  z.literal("").transform(() => null),
  decimal.pipe(z.number().nonnegative()),
]);
const date = z.iso.date();

// NAD83 / MTM zones 7 and 8. Use these as independent axis checks and keep the
// publisher's geographic coordinates, including Repentigny's five-decimal rounding.
function mtm(meridian: number) {
  return proj4(
    "WGS84",
    `+proj=tmerc +lat_0=0 +lon_0=${meridian} +k=0.9999 +x_0=304800 +y_0=0 +ellps=GRS80 +units=m`,
  );
}
const zone7 = mtm(-70.5);
const zone8 = mtm(-73.5);
function checkGrid(grid: typeof zone7, position: Position, x: number, y: number) {
  const [easting, northing] = grid.forward(position);
  if (!(Math.hypot(x - easting, y - northing) < 2)) throw Error("Inconsistent MTM position");
}

// The provincial standard specifies measurement height (1.4 m) but no diameter unit.
function dhp(value: number | null) {
  return value ? { diameterAtBreastHeight: `${value} (unit unspecified)` } : {};
}

const saguenayRow = z.object({
  id,
  rue: text,
  parc: text,
  secteur: text.min(1),
  arrondissement: text.min(1),
  municipalite: z.literal("94068"),
  essence_fr: text,
  essence_latin: text,
  dhp: diameter,
  propriete: z.enum(["public", "privé"]),
  latitude: decimal,
  longitude: decimal,
  coord_x: decimal,
  coord_y: decimal,
  date_releve: date,
  date_plantation: z.literal(""),
  geom: z.string(),
});

export function saguenayRecord(input: unknown) {
  const r = saguenayRow.parse(input);
  const position: Position = [r.longitude, r.latitude];
  if (r.geom !== `POINT (${r.longitude} ${r.latitude})`) throw Error("Inconsistent Saguenay WKT");
  checkGrid(zone7, position, r.coord_x, r.coord_y);
  const parts = new Set([r.secteur, r.arrondissement, r.propriete]);
  // One park label contains a numbered street address. Keep ordinal street names.
  const places = r.propriete === "public" ? [r.rue, r.parc].filter((v) => !/\d+\s/u.test(v)) : [];
  const location = [...places, ...parts].filter(Boolean).join(" · ");
  const unknown = r.essence_fr === "indéterminée" || r.essence_latin === "Indet. sp.";
  return point([-71.6, 48.2, -70.65, 48.65], position, r.id, {
    location,
    commonName: unknown ? null : r.essence_fr || null,
    scientificName: unknown ? null : r.essence_latin || null,
    observedAt: r.date_releve,
    ...dhp(r.dhp),
  });
}

const repentignyRow = z.object({
  ID: id,
  RUE: text,
  ESSENCE_FR: text,
  ESSENCE_LATIN: text,
  DHP: diameter,
  ETAT: z.enum(["Entier", "Disparu", "Souche"]),
  PROPRIETE: z.enum(["Terrain privé", "Terrain municipal", "Sans statut", "Autre ville", ""]),
  Latitude: decimal,
  Longitude: decimal,
  Coord_X: decimal,
  Coord_Y: decimal,
  DATE_RELEVE: z
    .string()
    .transform((value) => value.replace(" ", "T"))
    .pipe(z.iso.datetime({ local: true })),
  DATE_PLANTATION: z.literal(""),
});

function name(value: string) {
  if (/^(?:N\/A\b|Arbre(?: sp\.)?$)/u.test(value)) return null;
  return value.replace(/\s+N\/A$/u, "") || null;
}

export function repentignyRecord(input: unknown) {
  const r = repentignyRow.parse(input);
  const position: Position = [r.Longitude, r.Latitude];
  checkGrid(zone8, position, r.Coord_X, r.Coord_Y);
  const street = r.PROPRIETE === "Terrain municipal" && !/\d/u.test(r.RUE) ? r.RUE : "";
  const intact = r.ETAT === "Entier";
  return point([-73.6, 45.65, -73.3, 45.9], position, r.ID, {
    location: [street, r.PROPRIETE, intact ? "" : r.ETAT].filter(Boolean).join(" · ") || null,
    sourceStatus: r.ETAT,
    status: intact ? "existing" : "unknown",
    observedAt: date.parse(r.DATE_RELEVE.slice(0, 10)),
    commonName: intact ? name(r.ESSENCE_FR) : null,
    scientificName: intact && r.ESSENCE_LATIN !== "ginnala" ? name(r.ESSENCE_LATIN) : null,
    ...(intact ? dhp(r.DHP) : {}),
  });
}

const common = {
  licence: "CC BY 4.0",
  licenceUrl: ccBy,
  format: "CSV",
} as const;
const grant = {
  licenseId: "cc-by",
  licenseTitle: "Attribution (CC-BY 4.0)",
  licenseUrl: "https://www.donneesquebec.ca/licence/#cc-by",
};
const base = "https://www.donneesquebec.ca/recherche";
const saguenayId = "e529b48b-b17d-46e7-aaf2-6e408a38b6e8";
const repentignyId = "0ab4da5a-b470-4774-9f2a-4d9bb19763a5";

export const saguenay: Source = {
  ...common,
  id: "saguenay",
  url: base + "/dataset/sag_inventaire-des-arbres-repertories",
  attribution:
    "Ville de Saguenay, Inventaire des arbres répertoriés via Données Québec. Fields selected and adapted by Tree Atlas.",
  coverage:
    "Municipal rights-of-way and city land. Some rows are marked privé. Street and park labels are restricted to public sites. Two park records share an ID and position. Survey dates are reported by the city. Diameter unit and position accuracy unspecified.",
  coordinateReferenceSystem:
    "CSV longitude then latitude checked against WKT and NAD83 / MTM zone 7.",
  catalogue: {
    ...grant,
    title: "Inventaire des arbres répertoriés",
    publisher: "Ville de Saguenay",
    url: base + "/api/3/action/package_show?id=sag_inventaire-des-arbres-repertories",
  },
  distribution: `${base}/dataset/9d688a5e-1725-4b7e-ad68-21533d6cb36d/resource/${saguenayId}/download/sag_inventairearbres.csv`,
  count: quebecCount(saguenayId),
  parse(bytes) {
    const features = Array.from(
      records(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
      saguenayRecord,
    );
    // Retain both source rows for this known conflict. Any other duplicate fails the common audit.
    const repeated = features.filter((f) => f.properties.atlas.sourceId === "72659");
    if (repeated.length > 1) {
      const parks = ["PARC DES VETERANS", "PARC DE LA COULEE JOULE"];
      for (const row of repeated) {
        const atlas = row.properties.atlas;
        const park = parks.findIndex((label) => atlas.location?.startsWith(label + " · "));
        if (
          park < 0 ||
          repeated.length !== 2 ||
          row.geometry.coordinates[0] !== repeated[0]?.geometry.coordinates[0] ||
          row.geometry.coordinates[1] !== repeated[0]?.geometry.coordinates[1]
        )
          throw Error("Review duplicate Saguenay ID");
        atlas.sourceId += `:park:${park + 1}`;
        atlas.qualityNotes = [
          "Two rows share publisher ID 72659 and one position but name different parks. They may refer to the same tree.",
        ];
      }
    }
    return features;
  },
};

export const repentigny: Source = {
  ...common,
  id: "repentigny",
  url: base + "/dataset/vrep-arbres",
  attribution:
    "Ville de Repentigny, Arbres via Données Québec. Fields selected and adapted by Tree Atlas.",
  coverage:
    "Trees visible from public lots outside forest zones, including private land, stumps and missing trees. Most records lack species. Street names shown only on municipal land. Relevé dates may reflect batch updates. Diameter unit and position accuracy unspecified.",
  coordinateReferenceSystem: "WGS84 longitude then latitude, checked against NAD83 / MTM zone 8.",
  catalogue: {
    ...grant,
    title: "Arbres",
    publisher: "Ville de Repentigny",
    url: base + "/api/3/action/package_show?id=vrep-arbres",
  },
  distribution: `${base}/dataset/d65f10dd-9948-4b52-bc4c-b40261e2c593/resource/${repentignyId}/download/arbres.csv`,
  count: quebecCount(repentignyId),
  parse(bytes) {
    return Array.from(
      records(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
      repentignyRecord,
    );
  },
};
