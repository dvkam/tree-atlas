import { DatabaseSync } from "node:sqlite";
import proj4 from "proj4";
import { z } from "zod";
import type { Position } from "../src/domain.ts";
import { ccBy, point } from "./ckan.ts";
import type { Source } from "./ckan.ts";

const lks2020 = proj4(
  "+proj=tmerc +lat_0=0 +lon_0=24 +k=0.9996 +x_0=500000 +y_0=-6000000 +ellps=GRS80 +units=m +no_defs",
  "WGS84",
);
const row = z.object({
  gid: z.int().positive(),
  koka_nr: z.string().trim().min(1),
  suga: z.string().trim().min(1).nullable(),
  geom: z.instanceof(Uint8Array),
});

export function protectedTree(input: unknown) {
  const tree = row.parse(input);
  const blob = Buffer.from(tree.geom);
  // GeoPackage v0, standard little-endian geometry without envelope. WKB Point XY.
  if (
    blob.length !== 29 ||
    blob.toString("hex", 0, 4) !== "47500001" ||
    blob.readUInt32LE(4) !== 10306 ||
    blob[8] !== 1 ||
    blob.readUInt32LE(9) !== 1
  )
    throw Error("Unexpected Riga geometry");
  const position = lks2020.forward<Position>([blob.readDoubleLE(13), blob.readDoubleLE(21)]);
  return point([23.8, 56.8, 24.5, 57.2], position, String(tree.gid), {
    tag: tree.koka_nr,
    commonName: tree.suga,
  });
}

function geoPackage(bytes: Uint8Array) {
  const db = new DatabaseSync(":memory:", { defensive: true });
  try {
    db.deserialize(bytes);
    db.exec("PRAGMA trusted_schema = OFF; PRAGMA query_only = ON;");
    z.object({ integrity_check: z.literal("ok") }).parse(
      db.prepare("PRAGMA integrity_check").get(),
    );
    const [layer] = z
      .array(
        z.object({
          table_name: z.literal("rigas_dizkoku_datubaze"),
          column_name: z.literal("geom"),
          geometry_type_name: z.literal("POINT"),
          srs_id: z.literal(10306),
          feature_count: z.int().positive(),
        }),
      )
      .length(1)
      .parse(
        db
          .prepare("SELECT * FROM gpkg_geometry_columns JOIN gpkg_ogr_contents USING(table_name)")
          .all(),
      );
    const rows = db
      .prepare("SELECT gid,koka_nr,suga,geom FROM rigas_dizkoku_datubaze ORDER BY gid")
      .all();
    if (layer?.feature_count !== rows.length) throw Error("Riga feature count mismatch");
    return rows.map(protectedTree);
  } finally {
    db.close();
  }
}

export const riga: Source = {
  id: "riga",
  url: "https://data.gov.lv/dati/dataset/rigas-dizkoku-datubaze",
  attribution:
    "Rīgas dome, Rīgas dižkoku datubāze. Coordinates transformed and fields adapted by Tree Atlas.",
  licence: "CC BY 4.0",
  licenceUrl: ccBy,
  coverage:
    "Locally protected trees in Riga under municipal rule 154. Latvian names only. The source does not explain its position accuracy codes. No survey dates, dimensions or current condition supplied.",
  coordinateReferenceSystem:
    "EPSG:10306 (LKS-2020 / Latvia TM), GeoPackage easting and northing projected to WGS84.",
  catalogue: {
    url: "https://data.gov.lv/dati/api/3/action/package_show?id=rigas-dizkoku-datubaze",
    title: "Rīgas dižkoku datubāze",
    publisher: "Rīgas dome",
    licenseId: "CC-BY-4.0",
    licenseTitle: "Creative Commons Attribution 4.0",
    licenseUrl: ccBy,
  },
  distribution:
    "https://data.gov.lv/dati/dataset/59301610-7d4b-4f79-9692-51f0fb86665e/resource/bd8b98a3-a98d-4fb0-8b34-6492b11b6cd9/download/rigas_dizkoku_datubaze.gpkg",
  format: "GPKG",
  parse: geoPackage,
};
