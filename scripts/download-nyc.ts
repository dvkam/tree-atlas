import { z } from "zod";
import { contains, positionSchema } from "../src/domain.ts";
import { blankRecord, acquireInventory } from "./socrata-inventory.ts";
import type { SocrataInventory } from "./socrata-inventory.ts";

const treePoint = z.object({
  objectid: z.string().regex(/^[1-9]\d*$/u),
  genusspecies: z.string().trim().optional(),
  location: z.object({ type: z.literal("Point"), coordinates: positionSchema }),
  geometry: z.string(),
  tpstructure: z.enum(["Full", "Retired", "Shaft", "Stump", "Stump - Uprooted"]).optional(),
  dbh: z
    .string()
    .regex(/^-?\d+(?:\.\d+)?$/u)
    .optional(),
  planteddate: z.string().optional(),
});

export function newYorkTree(input: unknown, asOf: string) {
  const r = treePoint.parse(input);
  const tree = blankRecord(r.objectid);
  const notes: string[] = [];
  const xy = r.location.coordinates;
  const wkt = /^POINT\((-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)\)$/u.exec(r.geometry);
  if (
    !wkt ||
    Number(wkt[1]) !== xy[0] ||
    Number(wkt[2]) !== xy[1] ||
    !contains([-74.3, 40.45, -73.65, 40.95], xy)
  )
    throw Error(`Invalid NYC planting space ${r.objectid}`);
  tree.position = xy;
  if (r.genusspecies && r.genusspecies !== "Unknown - Unknown") {
    const parts = r.genusspecies.split(/ [-–] /u);
    const [scientific, common] = parts;
    if (parts.length !== 2 || !scientific?.trim() || !common?.trim())
      throw Error("Unexpected NYC species label");
    tree.scientificName = scientific.trim();
    tree.commonName = common.trim();
  }
  if (r.tpstructure) {
    tree.sourceStatus = r.tpstructure;
    if (r.tpstructure === "Full") tree.status = "existing";
    if (r.tpstructure === "Retired") tree.status = "removed";
  }
  if (r.planteddate) {
    const date = r.planteddate.split(" ")[0] ?? "";
    if (z.iso.date().safeParse(date).success && date >= "1000-01-01" && date <= asOf)
      tree.plantingYear = Number(date.slice(0, 4));
    else notes.push(`Unconfirmed planting date “${r.planteddate}”.`);
  }
  if (r.dbh && Number(r.dbh) !== 0) {
    // Match the 300 cm upper review threshold used for Nottingham.
    if (Number(r.dbh) < 0 || Number(r.dbh) * 2.54 > 300)
      notes.push(`Check reported breast-height diameter of ${r.dbh} in.`);
    else {
      const prior = r.tpstructure === "Retired" || r.tpstructure?.startsWith("Stump");
      tree.diameterAtBreastHeight = r.dbh + (prior ? " in (prior tree measurement)" : " in");
    }
  }
  if (notes.length) tree.qualityNotes = notes;
  return tree;
}

const dictionary =
  "https://docs.google.com/spreadsheets/d/1yMfZgcsrvx9M0b3-ZdEQ3WCk2dFxgitCWytTrJSwEAs/export?format=csv";
const terms = "https://www.nyc.gov/opendata/get-started/FAQs";
export const nyc: SocrataInventory = {
  metadata: {
    id: "nyc",
    url: "https://data.cityofnewyork.us/Environment/Forestry-Tree-Points/hn5i-inap",
    attribution:
      "NYC Department of Parks and Recreation, Forestry Tree Points via NYC Open Data. Fields selected and adapted by Tree Atlas.",
    licence: "NYC Open Data (unrestricted use)",
    licenceUrl: terms,
    coverage:
      "NYC Parks forestry records, including stumps, shafts and retired trees. Successive trees can share a planting space. Full describes structure, not health. No inspection date or survey accuracy supplied. Diameters in inches at 4.5 ft.",
    coordinateReferenceSystem:
      "WGS84 longitude then latitude from location, checked against planting-space WKT.",
  },
  view: "hn5i-inap",
  key: "objectid",
  fields: "objectid,genusspecies,location,geometry,tpstructure,dbh,planteddate",
  async checkTerms(get) {
    if (!(await get(terms)).includes("There are no restrictions on the use of Open Data."))
      throw Error("Review NYC Open Data reuse terms");
    const docs = await get(dictionary);
    if (
      !/TREEPOINT_EVW,Tree Points,DBH,.*in inches/iu.test(docs) ||
      !docs.includes("Retired indicates that the tree is no longer present")
    )
      throw Error("Review NYC Parks data dictionary");
  },
  validateView(view) {
    z.object({
      id: z.literal("hn5i-inap"),
      name: z.literal("Forestry Tree Points"),
      attribution: z.literal("Department of Parks and Recreation"),
      description: z.string().includes("1yMfZgcsrvx9M0b3-ZdEQ3WCk2dFxgitCWytTrJSwEAs"),
      licenseId: z.null().optional(),
      license: z.null().optional(),
    }).parse(view);
  },
  parse: newYorkTree,
};

if (import.meta.main) {
  const evidence = await acquireInventory(nyc, "data/raw");
  console.log(`Retrieved New York City: ${evidence.count} records`);
}
