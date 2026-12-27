import proj4 from "proj4";
import { z } from "zod";
import { contains, positionSchema } from "../src/domain.ts";
import type { Bounds, Position } from "../src/domain.ts";
import { blankRecord } from "./socrata-inventory.ts";
import type { SocrataInventory } from "./socrata-inventory.ts";

const positiveId = z.string().regex(/^[1-9]\d*$/u);
const text = z.string().trim().min(1);
const point = z.object({ type: z.literal("Point"), coordinates: positionSchema });
const decimal = z
  .string()
  .regex(/^\d+(?:\.\d+)?$/u)
  .transform(Number)
  .pipe(z.number());
const geographic = "Socrata GeoJSON point, longitude then latitude. Survey datum unspecified.";

function located(id: string, position: Position, bounds: Bounds) {
  if (!contains(bounds, position)) throw Error(`Unexpected position for ${id}`);
  const tree = blankRecord(id);
  tree.position = position;
  return tree;
}

const winnipegRow = z.object({
  tree_id: positiveId,
  point,
  x: decimal,
  y: decimal,
  common_name: text,
  botanical_name: text,
  diameter_at_breast_height: decimal.optional(),
  street: text.optional(),
  park: text,
  neighbourhood: text.optional(),
  location_class: text,
  planting_date: z.iso.datetime({ local: true }).optional(),
});
const zone14 = proj4("WGS84", "+proj=utm +zone=14 +datum=NAD83 +units=m");

export function winnipegTree(input: unknown, asOf: string) {
  const r = winnipegRow.parse(input);
  const position = r.point.coordinates;
  const tree = located(r.tree_id, position, [-97.5, 49.6, -96.8, 50.1]);
  const [x, y] = zone14.forward(position);
  if (!(Math.hypot(x - r.x, y - r.y) < 1))
    throw Error(`Inconsistent Winnipeg grid for ${r.tree_id}`);
  const placeholder = ["Not Suitable", "Not Available", "Unknown"];
  const site = r.common_name === "Not Suitable";
  const park = r.park === "Not In Park" || /^\d+\s/u.test(r.park) ? null : r.park;
  tree.location = [site ? r.common_name : "", r.street, park, r.neighbourhood, r.location_class]
    .filter(Boolean)
    .join(" · ");
  if (site) {
    tree.sourceStatus = r.common_name;
    return tree;
  }
  tree.commonName = placeholder.includes(r.common_name) ? null : r.common_name;
  tree.scientificName = placeholder.includes(r.botanical_name) ? null : r.botanical_name;
  const notes: string[] = [];
  const diameter = r.diameter_at_breast_height;
  if (diameter && diameter > 300)
    notes.push(`Check reported breast-height diameter of ${diameter} cm.`);
  else if (diameter) tree.diameterAtBreastHeight = `${diameter} cm`;
  if (r.planting_date) {
    const planting = r.planting_date.slice(0, 10);
    if (planting >= "1000-01-01" && planting <= asOf)
      tree.plantingYear = Number(planting.slice(0, 4));
    else notes.push(`Unconfirmed planting date “${planting}”.`);
  }
  if (notes.length) tree.qualityNotes = notes;
  return tree;
}

export const winnipeg: SocrataInventory = {
  metadata: {
    id: "winnipeg",
    url: "https://data.winnipeg.ca/d/hfwk-jp4h",
    attribution:
      "City of Winnipeg, Public Works, Tree Inventory. Contains information licensed under the Open Government Licence – Winnipeg. Fields selected and adapted by Tree Atlas.",
    licence: "Open Government Licence – Winnipeg",
    licenceUrl: "https://data.winnipeg.ca/stories/s/Open-Data-Licence/rwzh-4ijx/",
    coverage:
      "Public inventory, including parks, boulevards and sites marked Not Suitable. Some points coincide. Planting dates do not date observations. Current condition and position accuracy unspecified.",
    coordinateReferenceSystem:
      "Socrata geographic longitude and latitude checked against X and Y in NAD83 / UTM zone 14N (EPSG:26914).",
  },
  view: "hfwk-jp4h",
  key: "tree_id",
  positionField: "point",
  fields:
    "tree_id,point,x,y,botanical_name,common_name,diameter_at_breast_height,street,park,neighbourhood,location_class,planting_date",
  async checkTerms(get) {
    const terms = await get(winnipeg.metadata.licenceUrl);
    if (
      !terms.includes("Copy, modify, publish, translate, adapt, distribute") ||
      !terms.includes("Contains information licensed under the Open Government Licence – Winnipeg.")
    )
      throw Error("Review Winnipeg licence");
  },
  validateView(view) {
    // The portal's generic licence field points at Canada. The city's own dataset
    // metadata names its local licence, whose terms and attribution we check above.
    const info = z
      .object({
        id: z.literal("hfwk-jp4h"),
        name: z.literal("Tree Inventory"),
        licenseId: z.literal("OGL_CANADA"),
        license: z.object({
          termsLink: z.literal("http://open.canada.ca/en/open-government-licence-canada"),
        }),
        metadata: z.object({
          rowIdentifier: z.int().positive(),
          custom_fields: z.object({
            Department: z.object({ Department: z.literal("Public Works") }),
            Licence: z.object({ Licence: z.literal("Open Government Licence - Winnipeg") }),
          }),
        }),
        columns: z.array(
          z.object({ id: z.int(), fieldName: text, description: z.string().optional() }),
        ),
      })
      .parse(view);
    const column = (field: string) => info.columns.find((c) => c.fieldName === field);
    if (
      column("tree_id")?.id !== info.metadata.rowIdentifier ||
      !column("diameter_at_breast_height")?.description?.includes("centimeters (cm)") ||
      ![column("x"), column("y")].every((c) => c?.description?.includes("EPSG:26914"))
    )
      throw Error("Review Winnipeg columns");
  },
  parse: winnipegTree,
};

const bloomingtonRow = z.object({
  site_id: positiveId,
  the_geom: point,
  species_common: text,
  park_name: text.optional(),
  condition: z.enum(["Fair", "Good", "Poor", "Dead", "Removed", "N/A"]),
});

export function bloomingtonTree(input: unknown) {
  const r = bloomingtonRow.parse(input);
  const tree = located(r.site_id, r.the_geom.coordinates, [-86.7, 39, -86.35, 39.3]);
  const park = r.park_name === "N/A" || r.park_name === "No Value" ? null : r.park_name;
  const site = /^(?:Vacant site\b|Stump$)/iu.test(r.species_common);
  const removed = r.condition === "Removed";
  const label = site ? r.species_common : removed ? r.condition : "";
  tree.location = [label, park].filter(Boolean).join(" · ") || null;
  if (r.condition !== "N/A") tree.sourceStatus = r.condition;
  else if (site) tree.sourceStatus = r.species_common;
  if (removed) tree.status = "removed";
  if (site && !removed && r.condition !== "N/A")
    tree.qualityNotes = ["Condition may describe a previous tree at this site."];
  if (!site && !removed && !/^unknown\b/iu.test(r.species_common))
    tree.commonName = r.species_common;
  return tree;
}

export const bloomington: SocrataInventory = {
  metadata: {
    id: "bloomington",
    url: "https://data.bloomington.in.gov/d/ndfd-h5qf",
    attribution:
      "City of Bloomington, Indiana, Parks Department and GIS Department, TreeKeeper Inventory. Fields selected and adapted by Tree Atlas.",
    licence: "ODC PDDL 1.0",
    licenceUrl: "https://opendatacommons.org/licenses/pddl/1-0/",
    coverage:
      "Municipal inventory includes trees, stumps, vacant sites and removals. Recorded condition may refer to a former tree. Some sites have park names. No street names, observation dates or position accuracy supplied.",
    coordinateReferenceSystem: geographic,
  },
  view: "ndfd-h5qf",
  key: "site_id",
  positionField: "the_geom",
  fields: "site_id,the_geom,species_common,park_name,condition",
  validateView(view) {
    z.object({
      id: z.literal("ndfd-h5qf"),
      name: z.literal("TreeKeeper Inventory"),
      description: z.string().includes("City of Bloomington, Indiana").includes("Parks Department"),
      licenseId: z.literal("PDDL"),
      license: z.object({ termsLink: z.literal("http://opendatacommons.org/licenses/pddl/1.0/") }),
      columns: z
        .array(z.object({ fieldName: text, description: z.string().optional() }))
        .refine((cols) =>
          cols.some((c) => c.fieldName === "site_id" && c.description === "Unique tree ID"),
        ),
    }).parse(view);
  },
  parse: bloomingtonTree,
};

const providenceRow = z.object({
  ":id": z.string().regex(/^row-[a-z0-9_~.-]+$/u),
  the_geom: point,
  spp: text,
  onstr: text,
});

export function providenceTree(input: unknown) {
  const r = providenceRow.parse(input);
  const tree = located(r[":id"], r.the_geom.coordinates, [-71.55, 41.7, -71.3, 41.95]);
  const empty = r.spp === "Empty Site";
  if (empty) tree.sourceStatus = r.spp;
  tree.location = empty ? `${r.spp} · ${r.onstr}` : r.onstr;
  if (!empty && !/^unknown\b/iu.test(r.spp)) tree.scientificName = r.spp;
  return tree;
}

export const providence: SocrataInventory = {
  metadata: {
    id: "providence",
    url: "https://data.providenceri.gov/d/b77h-59tz",
    attribution:
      "City of Providence, Forestry Division. Contains information from Providence Tree Dataset which is made available under the ODC Attribution License. Fields selected and adapted by Tree Atlas under the same licence.",
    licence: "ODC Attribution License 1.0",
    licenceUrl: "https://opendatacommons.org/licenses/by/1-0/",
    coverage:
      "Historical Providence street inventory. The catalogue describes a 2006 survey excluding parks. The published rows were updated in 2021. No individual survey dates, position accuracy or current condition supplied.",
    coordinateReferenceSystem: geographic,
  },
  view: "b77h-59tz",
  key: ":id",
  positionField: "the_geom",
  fields: ":id,spp,onstr,the_geom",
  validateView(view) {
    z.object({
      id: z.literal("b77h-59tz"),
      name: z.literal("Providence Tree Dataset"),
      attribution: z.literal("Forestry Division"),
      licenseId: z.literal("ODC_BY"),
      license: z.object({ termsLink: z.literal("http://opendatacommons.org/licenses/by/1.0/") }),
      metadata: z.object({
        custom_fields: z.object({
          "Data Management": z.object({ "Data Owner": z.literal("City of Providence") }),
        }),
      }),
      rowsUpdatedAt: z.literal(1619630997),
    }).parse(view);
  },
  parse: providenceTree,
};
