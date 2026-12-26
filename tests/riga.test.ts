import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { acquire } from "../scripts/ckan.ts";
import { auditMunicipal } from "../scripts/download-municipal.ts";
import { riga, protectedTree } from "../scripts/riga.ts";
import { importInventory } from "../src/import.ts";

const tree = {
  gid: 2657,
  koka_nr: "2335",
  suga: "Duglāzija Menzīsa",
  adrese: "omit address",
  geom: Buffer.from("475000014228000001010000002603E10ED4331F413021AB256E2D1341", "hex"),
};

it("projects an LKS-2020 point to the matching KML position and keeps Latvian names", () => {
  const feature = protectedTree(tree);
  expect(feature.geometry.coordinates[0]).toBeCloseTo(24.1845724609677, 9);
  expect(feature.geometry.coordinates[1]).toBeCloseTo(56.9712748992009, 9);
  expect(JSON.stringify(feature)).not.toContain("omit address");
  const other = protectedTree({ ...tree, gid: 2, suga: null });
  const features = [feature, other];
  auditMunicipal(features);
  const rows = importInventory("riga", { type: "FeatureCollection", features });
  expect(rows[0]).toMatchObject({
    sourceId: "2657",
    idScope: "release",
    tag: "2335",
    commonName: "Duglāzija Menzīsa",
    scientificName: null,
    location: null,
    observedAt: null,
    status: "unknown",
  });
  expect(rows[1]?.commonName).toBeNull();
  expect(rows[1]?.qualityNotes?.join(" ")).toContain("share this tag");
  expect(protectedTree({ ...tree, koka_nr: "0314c" }).properties.atlas.tag).toBe("0314c");
  expect(() => auditMunicipal([feature, feature])).toThrow("Duplicate");
});

it("rejects unexpected GeoPackage CRS, geometry flags, bad points and swapped axes", () => {
  for (const [offset, value] of [
    [4, 0],
    [3, 3],
    [9, 2],
  ] as const) {
    const geom = Buffer.from(tree.geom);
    geom[offset] = value;
    expect(() => protectedTree({ ...tree, geom })).toThrow("geometry");
  }
  const geom = Buffer.from(tree.geom);
  geom.writeDoubleLE(tree.geom.readDoubleLE(21), 13);
  geom.writeDoubleLE(tree.geom.readDoubleLE(13), 21);
  expect(() => protectedTree({ ...tree, geom })).toThrow("coordinates");
  geom.writeDoubleLE(Number.NaN, 13);
  expect(() => protectedTree({ ...tree, geom })).toThrow("finite");
});

it("checks GeoPackage layer count before accepting any rows", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
      CREATE TABLE gpkg_geometry_columns(table_name, column_name, geometry_type_name, srs_id);
      INSERT INTO gpkg_geometry_columns VALUES ('rigas_dizkoku_datubaze','geom','POINT',10306);
      CREATE TABLE gpkg_ogr_contents(table_name, feature_count);
      INSERT INTO gpkg_ogr_contents VALUES ('rigas_dizkoku_datubaze',1);
      CREATE TABLE rigas_dizkoku_datubaze(gid, koka_nr, suga, geom);
    `);
    expect(() => riga.parse(db.serialize(), "2026-12-26")).toThrow("count");
    db.prepare("INSERT INTO rigas_dizkoku_datubaze VALUES (?,?,?,?)").run(
      tree.gid,
      tree.koka_nr,
      tree.suga,
      tree.geom,
    );
    expect(riga.parse(db.serialize(), "2026-12-26")).toEqual([protectedTree(tree)]);
  } finally {
    db.close();
  }
});

it("stops before requesting the inventory when a CKAN licence changes", async () => {
  const requested: string[] = [];
  await expect(
    acquire(riga, ".", async (url) => {
      requested.push(url);
      return Response.json({ success: true, result: { license_id: "other" } });
    }),
  ).rejects.toThrow("license_id");
  expect(requested).toEqual([riga.catalogue.url]);
});
