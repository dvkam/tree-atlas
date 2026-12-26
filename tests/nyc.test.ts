import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { newYorkTree, nyc } from "../scripts/download-nyc.ts";
import { acquireInventory } from "../scripts/socrata-inventory.ts";
import { decodeBody } from "../scripts/http-body.ts";
import { loadSourceTrees } from "../scripts/source-loader.ts";

const date = "2026-12-26";
const row = {
  objectid: "12",
  tpstructure: "Full",
  genusspecies: "Platanus x acerifolia - London planetree",
  dbh: "18",
  geometry: "POINT(-73.91 40.78)",
  location: { type: "Point", coordinates: [-73.91, 40.78] },
  planteddate: "2016-05-17 04:00:00.0000000",
};

test("tree points retain publisher structure and inches without deriving health or observation dates", () => {
  expect(newYorkTree(row, date)).toMatchObject({
    sourceId: "12",
    idScope: "release",
    position: [-73.91, 40.78],
    status: "existing",
    sourceStatus: "Full",
    observedAt: null,
    plantingYear: 2016,
    scientificName: "Platanus x acerifolia",
    commonName: "London planetree",
    diameterAtBreastHeight: "18 in",
    circumference: { kind: "unknown" },
  });
  for (const tpstructure of ["Retired", "Stump", "Stump - Uprooted"]) {
    expect(newYorkTree({ ...row, tpstructure }, date)).toMatchObject({
      status: tpstructure === "Retired" ? "removed" : "unknown",
      sourceStatus: tpstructure,
      diameterAtBreastHeight: "18 in (prior tree measurement)",
    });
  }
  expect(
    newYorkTree({ ...row, tpstructure: "Shaft", genusspecies: "Asimina triloba – Pawpaw" }, date),
  ).toMatchObject({
    status: "unknown",
    sourceStatus: "Shaft",
    scientificName: "Asimina triloba",
    commonName: "Pawpaw",
  });
});

test("NYC flags invalid planting dates and extreme DBH, and rejects suspect locations", () => {
  for (const planteddate of [
    "0202-12-25 04:56:01.0000000",
    "2108-11-23 05:00:00.0000000",
    "2026-12-27",
  ]) {
    const tree = newYorkTree(
      { ...row, planteddate, dbh: "2427", genusspecies: "Unknown - Unknown" },
      date,
    );
    expect(tree).toMatchObject({ plantingYear: null, commonName: null, scientificName: null });
    expect(tree.diameterAtBreastHeight).toBeUndefined();
    expect(tree.qualityNotes?.join(" ")).toContain(planteddate);
    expect(tree.qualityNotes?.join(" ")).toContain("2427 in");
  }
  expect(newYorkTree({ ...row, dbh: "0" }, date).diameterAtBreastHeight).toBeUndefined();
  expect(() => newYorkTree({ ...row, geometry: "POINT(-73.92 40.78)" }, date)).toThrow(
    /planting space/u,
  );
  expect(() =>
    newYorkTree(
      {
        ...row,
        geometry: "POINT(40.78 -73.91)",
        location: { type: "Point", coordinates: [40.78, -73.91] },
      },
      date,
    ),
  ).toThrow(/planting space/u);
});

function reply(rows: unknown[], changeView = false) {
  return async (url: string) => {
    const view = {
      id: nyc.view,
      name: "Forestry Tree Points",
      attribution: "Department of Parks and Recreation",
      description: "1yMfZgcsrvx9M0b3-ZdEQ3WCk2dFxgitCWytTrJSwEAs",
      rowsUpdatedAt: changeView && url.endsWith("?metadata=true") ? 123 : 122,
      viewLastModified: 121,
    };
    let text: string;
    if (url === nyc.metadata.licenceUrl)
      text = "There are no restrictions on the use of Open Data.";
    else if (url.startsWith("https://docs.google.com/"))
      text =
        "TREEPOINT_EVW,Tree Points,DBH,Measurement in inches\nRetired indicates that the tree is no longer present";
    else if (url.includes("/api/views/")) text = JSON.stringify(view);
    else if (url.includes("count(*)"))
      text = '[{"count":"2","count_distinct_objectid":"2","count_location":"2"}]';
    else text = JSON.stringify(rows);
    return { ...decodeBody(Buffer.from(text)), retrievedAt: date + "T00:00:00.000Z" };
  };
}
test("a replacement can share a planting space, never a row ID or changed snapshot", async () => {
  const root = await mkdtemp(join(tmpdir(), "nyc-"));
  try {
    const rows = [row, { ...row, objectid: "13", tpstructure: "Retired" }];
    await expect(acquireInventory(nyc, root, reply(rows, true))).rejects.toThrow(/changed/u);
    await expect(acquireInventory(nyc, root, reply([row, row]))).rejects.toThrow(/duplicate/u);
    await expect(acquireInventory(nyc, root, reply([row]))).rejects.toThrow(/Incomplete/u);
    expect(await readdir(root)).toEqual([]);
    const source = await acquireInventory(nyc, root, reply(rows));
    const data = await loadSourceTrees("nyc", join(root, source.file), source.sha256);
    expect(data.map((tree) => [tree.sourceId, tree.status])).toEqual([
      ["12", "existing"],
      ["13", "removed"],
    ]);
    expect(await readFile(join(root, "nyc-provenance.json"), "utf8")).toContain(source.sha256);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
