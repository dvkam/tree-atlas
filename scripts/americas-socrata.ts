import { z } from "zod";
import { contains, positionSchema } from "../src/domain.ts";
import { blankRecord } from "./socrata-inventory.ts";
import type { SocrataInventory } from "./socrata-inventory.ts";

const pddl = {
  licence: "ODC PDDL 1.0",
  licenceUrl: "https://opendatacommons.org/licenses/pddl/1-0/",
};
const open = {
  licenseId: z.literal("PDDL"),
  license: z.object({ termsLink: z.literal("http://opendatacommons.org/licenses/pddl/1.0/") }),
};
const positiveId = z.string().regex(/^[1-9]\d*$/u);
const decimal = z
  .string()
  .regex(/^-?\d+(?:\.\d+)?$/u)
  .transform(Number)
  .pipe(z.number());
const text = z.string().trim().optional();
const date = z.iso.date();

function label(...parts: (string | undefined)[]) {
  return parts.filter(Boolean).join(" · ") || null;
}

const sanFranciscoRow = z.object({
  treeid: positiveId,
  species: text,
  onstreet: text,
  analysis_neighborhood: text,
  planteddate: text,
  longitude: decimal.optional(),
  latitude: decimal.optional(),
  point: z.string().optional(),
});

// Site labels occur on either side of the separator, even beside a botanical name.
function site(value: string) {
  return /^(?:Planting site|Potential site|Basin|Stump|Pave|Landscape Plants|(?:Private )?Shrub|Ornamental not Tree)/iu.test(
    value,
  );
}
export function sanFranciscoTree(input: unknown, asOf: string) {
  const r = sanFranciscoRow.parse(input);
  const tree = blankRecord(r.treeid);
  if (r.point !== undefined || r.longitude !== undefined || r.latitude !== undefined) {
    const wkt = /^POINT\((-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)\)$/u.exec(r.point ?? "");
    if (
      !wkt ||
      r.longitude === undefined ||
      r.latitude === undefined ||
      Math.abs(Number(wkt[1]) - r.longitude) > 1e-10 ||
      Math.abs(Number(wkt[2]) - r.latitude) > 1e-10 ||
      !contains([-122.6, 37.65, -122.3, 37.86], [r.longitude, r.latitude])
    )
      throw Error(`Invalid San Francisco coordinates for ${r.treeid}`);
    tree.position = [Number(wkt[1]), Number(wkt[2])];
  }
  const [left = "", right = "", extra] = (r.species ?? "").split("::").map((x) => x.trim());
  if (extra !== undefined) throw Error("Unexpected San Francisco species separator");
  const category = site(left) ? left : site(right) ? right : undefined;
  tree.location = label(category, r.onstreet, r.analysis_neighborhood);
  if (category) {
    tree.sourceStatus = category;
    tree.qualityNotes = [`Publisher label “${r.species}” does not confirm a standing tree.`];
    return tree;
  }
  const notes: string[] = [];
  if (
    r.species &&
    (!left ||
      ["Tree", "Tree(s)", "Other", "Palm (unknown Genus)"].includes(left) ||
      left.endsWith(" Site") ||
      left.includes(" / ") ||
      left.includes(" or "))
  ) {
    notes.push(`Species unconfirmed (“${r.species}”).`);
  } else if (left === "Privet" || left === "New Zealand Tea Tree") {
    tree.commonName = left;
  } else {
    tree.scientificName = left || null;
    tree.commonName = right || null;
  }
  if (r.planteddate) {
    if (
      date.safeParse(r.planteddate).success &&
      r.planteddate >= "1000-01-01" &&
      r.planteddate <= asOf
    )
      tree.plantingYear = Number(r.planteddate.slice(0, 4));
    else notes.push(`Unconfirmed planting date “${r.planteddate}”.`);
  }
  if (notes.length) tree.qualityNotes = notes;
  return tree;
}

export const sanFrancisco: SocrataInventory = {
  metadata: {
    id: "sanfrancisco",
    url: "https://data.sfgov.org/d/tkzw-k3nq",
    attribution:
      "San Francisco Public Works, San Francisco Street Tree Inventory. Fields selected and adapted by Tree Atlas.",
    ...pddl,
    coverage:
      "Street inventory includes labels for stumps, planting sites and other vegetation. No current condition or observation date. Position accuracy varies. Records without coordinates remain searchable.",
    coordinateReferenceSystem: "WGS84 point WKT checked against longitude and latitude.",
  },
  view: "tkzw-k3nq",
  key: "treeid",
  positionField: "point",
  allowUnlocated: true,
  fields: "treeid,species,longitude,latitude,point,onstreet,analysis_neighborhood,planteddate",
  validateView(view) {
    z.object({
      id: z.literal("tkzw-k3nq"),
      name: z.literal("San Francisco Street Tree Inventory"),
      attribution: z.literal("San Francisco Public Works"),
      ...open,
    }).parse(view);
  },
  parse: sanFranciscoTree,
};

const cambridgeRow = z.object({
  treeid: z.string().regex(/^[HM]?[1-9]\d*$/u),
  the_geom: z.object({ type: z.literal("Point"), coordinates: positionSchema }),
  scientific: text,
  commonname: text,
  sitetype: z
    .enum([
      "Tree",
      "Stump",
      "Planting Site",
      "Retired",
      "Damaged Tree Well",
      "Not Installed Issue",
      "Proposed Tree",
      "Refused Not Planted",
      "Spar",
      "Unknown",
    ])
    .optional(),
  location: text,
  streetname: text,
  trunks: decimal.pipe(z.int().nonnegative()),
  diameter: decimal.pipe(z.number().nonnegative()),
  removaldat: z.iso.datetime({ local: true }).optional(),
});

function named(value: string | undefined) {
  return value && !/^unknown(?: tree)?$/iu.test(value) ? value : null;
}

export function cambridgeTree(input: unknown) {
  const r = cambridgeRow.parse(input);
  const tree = blankRecord(r.treeid);
  tree.position = r.the_geom.coordinates;
  if (!contains([-71.2, 42.3, -71, 42.45], tree.position))
    throw Error(`Invalid Cambridge position for ${r.treeid}`);
  const occupied = r.sitetype === "Tree";
  if (r.sitetype) tree.sourceStatus = r.sitetype;
  tree.location = label(occupied ? undefined : r.sitetype, r.streetname, r.location);
  // Cambridge's site type supersedes any conflicting species and diameter fields.
  if (!occupied && r.sitetype && r.sitetype !== "Unknown") {
    tree.qualityNotes = [
      "Site history may include former or proposed trees. Current occupancy is unconfirmed.",
    ];
    return tree;
  }
  const notes: string[] = [];
  if (!occupied) notes.push("Unknown site occupancy. Names may refer to a former tree.");
  else if (r.removaldat)
    notes.push(
      `Site also reports a removal on ${r.removaldat.slice(0, 10)}. Current occupancy is unconfirmed.`,
    );
  else tree.status = "existing";
  tree.commonName = named(r.commonname);
  tree.scientificName = named(r.scientific);
  if (tree.status === "existing" && r.diameter > 0) {
    if (r.diameter * 2.54 > 300)
      notes.push(`Check reported breast-height diameter of ${r.diameter} in.`);
    else {
      tree.diameterAtBreastHeight = `${r.diameter} in`;
      if (r.trunks > 1)
        notes.push(`Reported diameter for ${r.trunks} trunks. Averaging method unconfirmed.`);
    }
  }
  if (notes.length) tree.qualityNotes = notes;
  return tree;
}

export const cambridge: SocrataInventory = {
  metadata: {
    id: "cambridge",
    url: "https://data.cambridgema.gov/d/82zb-7qc9",
    attribution:
      "Cambridge GIS and Cambridge Public Works, Street Trees. Fields selected and adapted by Tree Atlas.",
    ...pddl,
    coverage:
      "Cambridge, Massachusetts. Public, university and private trees and planting sites, including retired sites. Tree denotes recorded occupancy only. Diameter in inches at about 4.5 ft. No observation date or position accuracy supplied.",
    coordinateReferenceSystem:
      "Socrata GeoJSON point, longitude then latitude. Survey datum unspecified.",
  },
  view: "82zb-7qc9",
  key: "treeid",
  textKey: true,
  positionField: "the_geom",
  fields:
    "treeid,the_geom,sitetype,commonname,scientific,diameter,trunks,removaldat,location,streetname",
  validateView(view) {
    z.object({
      id: z.literal("82zb-7qc9"),
      name: z.literal("Street Trees"),
      attribution: z.literal("Cambridge GIS"),
      ...open,
      columns: z
        .array(z.object({ fieldName: z.string(), description: z.string().optional() }))
        .refine(
          (cols) =>
            cols.some(
              (col) =>
                col.fieldName === "diameter" &&
                col.description?.includes("in inches taken at approximately 4.5 feet"),
            ) &&
            cols.some(
              (col) =>
                col.fieldName === "sitetype" &&
                col.description?.includes("supersedes any conflicting data"),
            ),
        ),
    }).parse(view);
  },
  parse: cambridgeTree,
};

const bucaramangaRow = z.object({
  objectid: positiveId,
  num_plaqueta: positiveId,
  lat: decimal,
  long_: decimal,
  barrio: z.string().trim().min(1),
  comuna: z.string().trim().min(1),
  nom_comun: z.string().trim().min(1),
  nom_cient: z.string().trim().min(1),
  dap: decimal.pipe(z.number().nonnegative()),
  fecha_captura: z.iso.datetime({ local: true }),
});

export function bucaramangaTree(input: unknown) {
  const r = bucaramangaRow.parse(input);
  const tree = blankRecord(r.objectid);
  const { long_: longitude } = r;
  tree.position = [longitude, r.lat];
  if (!contains([-73.22, 7, -73, 7.25], tree.position))
    throw Error(`Invalid Bucaramanga position for ${r.objectid}`);
  tree.tag = r.num_plaqueta;
  tree.location = label(r.barrio, r.comuna);
  tree.commonName = r.nom_comun === "NN" ? null : r.nom_comun;
  tree.scientificName = r.nom_cient === "NN" ? null : r.nom_cient;
  tree.observedAt = r.fecha_captura.slice(0, 10);
  if (tree.observedAt < "2017-11-14" || tree.observedAt > "2017-12-07")
    throw Error("Review Bucaramanga census dates");
  if (r.dap > 0) tree.diameterAtBreastHeight = `${r.dap} cm`;
  return tree;
}

export const bucaramanga: SocrataInventory = {
  metadata: {
    id: "bucaramanga",
    url: "https://www.datos.gov.co/d/3ah4-2b5a",
    attribution:
      "Alcaldía de Bucaramanga, Santander, 01. BASE DE DATOS CENSO ARBOREO BUCARAMANGA 2018. Fields selected and adapted by Tree Atlas under CC BY-SA 4.0.",
    licence: "CC BY-SA 4.0",
    licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    coverage:
      "Historical census. The catalogue says November–December 2018, but individual capture dates run from 14 November to 7 December 2017. The atlas shows those row dates. Position accuracy and present condition unknown.",
    coordinateReferenceSystem:
      "Published geographic longitude and latitude in degrees. Datum unspecified.",
  },
  view: "3ah4-2b5a",
  key: "objectid",
  textKey: true,
  positionField: "long_",
  fields: "objectid,num_plaqueta,nom_cient,nom_comun,lat,long_,dap,barrio,comuna,fecha_captura",
  validateView(view) {
    z.object({
      id: z.literal("3ah4-2b5a"),
      name: z.literal("01. BASE DE DATOS CENSO ARBOREO BUCARAMANGA 2018"),
      attribution: z.literal("Alcaldía de Bucaramanga, Santander"),
      licenseId: z.literal("CC_40_BY_SA"),
      license: z.object({
        termsLink: z.literal("http://creativecommons.org/licenses/by-sa/4.0/legalcode"),
      }),
      columns: z
        .array(z.object({ fieldName: z.string(), description: z.string().optional() }))
        .refine(
          (cols) =>
            cols.some((col) => col.fieldName === "dap" && col.description?.includes("pecho[cm]")) &&
            cols.some(
              (col) =>
                col.fieldName === "fecha_captura" &&
                col.description?.includes("Fecha de recolección"),
            ),
        ),
    }).parse(view);
  },
  parse: bucaramangaTree,
};
