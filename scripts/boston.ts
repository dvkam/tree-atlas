import { z } from "zod";
import { point } from "./ckan.ts";
import type { Source } from "./ckan.ts";
import { records } from "./csv.ts";

const decimal = z
  .string()
  .regex(/^-?\d+(?:\.\d+)?$/u)
  .transform(Number)
  .pipe(z.number());
const text = z
  .string()
  .trim()
  .transform((value) => (value === "--" || !value ? null : value));
const row = z.object({
  id: z.string().regex(/^[1-9]\d*$/u),
  spp_com: text,
  spp_bot: text,
  date_plant: text,
  dbh: z.union([z.literal("").transform(() => null), decimal.pipe(z.number().nonnegative())]),
  neighborhood: text,
  street: text,
  park: text,
  suffix: text,
  x_longitude: decimal,
  y_latitude: decimal,
  shape_wkt: z.string(),
});

function site(label: string | null) {
  return label && /^(?:Empty|Vacant|Scheduled|Stump)\b/iu.test(label) ? label : null;
}

export function bostonRecord(input: unknown, asOf: string) {
  const r = row.parse(input);
  const position = /^POINT \((-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)\)$/u.exec(r.shape_wkt);
  if (
    !position ||
    Math.abs(Number(position[1]) - r.x_longitude) > 0.00001 ||
    Math.abs(Number(position[2]) - r.y_latitude) > 0.00001
  )
    throw Error(`Inconsistent Boston coordinates for ${r.id}`);

  // A vacant site can carry a former tree name, DBH and planting season.
  const sourceStatus = site(r.spp_com) ?? site(r.spp_bot);
  const notes: string[] = [];
  if (sourceStatus && r.spp_com !== r.spp_bot)
    notes.push(
      `Conflicting species fields “${r.spp_com ?? "—"}” and “${r.spp_bot ?? "—"}”. No species assigned.`,
    );
  const location =
    [sourceStatus, r.park ?? r.street, r.neighborhood].filter(Boolean).join(" · ") || null;
  if (!r.park && r.suffix)
    notes.push("The street comes from an assumed address and may be incorrect.");

  let plantingYear = null;
  if (r.date_plant) {
    const season = /^(?:Spring|Fall) ([1-9]\d{3})$/u.exec(r.date_plant);
    if (!sourceStatus && season && Number(season[1]) <= Number(asOf.slice(0, 4)))
      plantingYear = Number(season[1]);
    else notes.push(`Unconfirmed planting season “${r.date_plant}”.`);
  }
  let diameter = null;
  if (r.dbh !== null && r.dbh > 0) {
    if (sourceStatus || r.dbh > 120)
      notes.push(`Unconfirmed publisher diameter at breast height of ${r.dbh} in.`);
    else diameter = `${r.dbh} in`;
  }
  return point([-71.25, 42.15, -70.9, 42.45], [r.x_longitude, r.y_latitude], r.id, {
    commonName: sourceStatus ? null : r.spp_com,
    scientificName: sourceStatus ? null : r.spp_bot,
    location,
    plantingYear,
    ...(diameter ? { diameterAtBreastHeight: diameter } : {}),
    ...(sourceStatus ? { sourceStatus } : {}),
    ...(notes.length ? { qualityNotes: notes } : {}),
  });
}

export const boston: Source = {
  id: "boston",
  url: "https://data.boston.gov/dataset/bprd-trees",
  attribution:
    "Boston Parks and Recreation Department, BPRD Trees via Analyze Boston. Fields selected and adapted by Tree Atlas.",
  licence: "Open Data Commons PDDL 1.0",
  licenceUrl: "https://opendatacommons.org/licenses/pddl/1-0/",
  coverage:
    "Boston Parks and Recreation Department street and park records include vacant sites, scheduled plantings and stumps. Diameter is in inches at 4.5 ft, reported to the nearest 0.1 in. Street labels can be approximate. No survey dates or current live status supplied.",
  coordinateReferenceSystem: "EPSG:4326 x_longitude and y_latitude, checked against shape_wkt.",
  catalogue: {
    url: "https://data.boston.gov/api/3/action/package_show?id=bprd-trees",
    title: "BPRD Trees",
    publisher: "Boston Maps",
    licenseId: "odc-pddl",
    licenseTitle: "Open Data Commons Public Domain Dedication and License (PDDL)",
    licenseUrl: "http://www.opendefinition.org/licenses/odc-pddl",
  },
  distribution:
    "https://data.boston.gov/dataset/e4c76e72-dcf1-40a0-b426-97c52214a9fe/resource/995cd80f-2489-41bf-b16b-113dba4f2797/download/bprd_trees.csv",
  format: "CSV",
  async count(get) {
    const url =
      "https://services.arcgis.com/sFnw0xNflSi8J0uh/arcgis/rest/services/BPRD_Trees/FeatureServer/0/query?where=1%3D1&returnCountOnly=true&f=json";
    return z.object({ count: z.int().positive() }).parse(await get(url)).count;
  },
  parse(bytes, asOf) {
    const csv = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return Array.from(records(csv), (r) => bostonRecord(r, asOf));
  },
};
