import { z } from "zod";
import { expect, test } from "vitest";
import { parkway } from "../scripts/download-lacounty.ts";
import { auditMunicipal } from "../scripts/download-municipal.ts";
import { importInventory } from "../src/import.ts";

const attributes = {
  OBJECTID: 1,
  CW_ASSETID: "R-TREE-0000001  ",
  Status: "Active",
  SCIENTIFIC_NAME: "Ulmus parvifolia",
  COMMON_editable: "CHINESE ELM",
  PROPSTREET: "RAMSDELL AV",
  COMMUNITY: "LA CRESCENTA-MONTROSE",
  EXACT_DBH: 12,
  EXACT_HEIG: 30,
  CROWN: 20,
};
const geometry = { x: -118.24428182252879, y: 34.24231611177464 };
const row = { attributes, geometry };
test("County records use unique row IDs and warn on shared asset tags while preserving both points", () => {
  const features = [
    parkway(row, 1),
    parkway({ attributes: { ...attributes, OBJECTID: 2 }, geometry }, 2),
  ];
  auditMunicipal(features);
  const rows = importInventory("lacounty", { type: "FeatureCollection", features });
  expect(rows.map((r) => r.sourceId)).toEqual(["1", "2"]);
  for (const tree of rows) {
    expect(tree).toMatchObject({
      tag: "R-TREE-0000001",
      idScope: "release",
      commonName: "CHINESE ELM",
      scientificName: "Ulmus parvifolia",
      status: "unknown",
      sourceStatus: "Active",
      location: "RAMSDELL AV · LA CRESCENTA-MONTROSE",
      height: { kind: "unknown" },
      crown: { kind: "unknown" },
      observedAt: null,
    });
    expect(tree.qualityNotes?.join(" ")).toContain("share this tag");
    expect(tree.diameterAtBreastHeight).toBeUndefined();
  }
});
test("vacancies and conflicting name fields never imply a tree of a particular species", () => {
  for (const special of [
    { Status: "Vacant" },
    { COMMON_editable: "STUMP" },
    { SCIENTIFIC_NAME: "Vacant Planting Site" },
  ]) {
    const tree = parkway({ attributes: { ...attributes, ...special }, geometry }, 1).properties
      .atlas;
    expect(tree.commonName).toBeNull();
    expect(tree.scientificName).toBeNull();
    expect(tree.qualityNotes?.join(" ")).toContain("Species unconfirmed");
  }
  const unknown = parkway(
    {
      attributes: {
        ...attributes,
        COMMON_editable: "UNKNOWN SPECIES",
        SCIENTIFIC_NAME: "Other Tree",
      },
      geometry,
    },
    1,
  );
  expect(unknown.properties.atlas).toMatchObject({ commonName: null, scientificName: null });
});
test("County pages reject changes to key order, coordinate system and status domain", () => {
  expect(() => parkway(row, 2)).toThrow(/ID/u);
  expect(() => parkway({ attributes, geometry: { x: 34, y: -118 } }, 1)).toThrow(/point/u);
  expect(() =>
    parkway({ attributes: { ...attributes, Status: "New label" }, geometry }, 1),
  ).toThrow(/Status/u);
});

test("county text shortcuts exactly cover every named community in the audited snapshot", async () => {
  const { readFile, readdir } = await import("node:fs/promises");
  const { gunzipSync } = await import("node:zlib");
  const { default: names } = await import("../src/lacounty-communities.json");
  const { countyRelease } = await import("../src/related-inventories.ts");
  const directory = "public/data/releases/" + countyRelease;
  const counts = new Map<string, number>();
  let unnamed = 0;
  for (const file of await readdir(directory)) {
    if (!/^detail-\d+\.bin$/u.test(file)) continue;
    const { trees } = z
      .object({ trees: z.array(z.object({ location: z.string().nullable() })) })
      .parse(JSON.parse(gunzipSync(await readFile(directory + "/" + file)).toString()));
    for (const tree of trees) {
      const label = tree.location?.split(" · ").at(-1);
      if (label && (tree.location?.includes(" · ") || names.includes(label)))
        counts.set(label, (counts.get(label) ?? 0) + 1);
      else unnamed++;
    }
  }
  expect([...counts.keys()].sort()).toEqual(names);
  expect(names).toHaveLength(117);
  expect(unnamed).toBe(1662);
  expect(counts.get("ALTADENA")).toBe(14325);
}, 30000);
