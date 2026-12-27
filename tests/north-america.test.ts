import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { decodeBody } from "../scripts/http-body.ts";
import { auditMunicipal } from "../scripts/download-municipal.ts";
import { saguenay, saguenayRecord, repentignyRecord } from "../scripts/quebec-municipal.ts";
import {
  winnipeg,
  winnipegTree,
  bloomingtonTree,
  providence,
  providenceTree,
} from "../scripts/north-america-socrata.ts";
import { acquireInventory } from "../scripts/socrata-inventory.ts";
import { loadSourceTrees } from "../scripts/source-loader.ts";
import { cityDirectory, cityShortcuts } from "../src/city-directory.ts";
import { locations } from "../src/datasets.ts";

const sag = {
  id: "999",
  no_civique: "OMIT",
  rue: "Rue Powell",
  parc: "",
  secteur: "Jonquière",
  arrondissement: "Jonquière",
  municipalite: "94068",
  essence_fr: "ERABLE ARGENTE",
  essence_latin: "Acer saccharinum",
  dhp: "57.00000000",
  propriete: "public",
  latitude: "48.42984867867917",
  longitude: "-71.18641341290122",
  coord_x: "254008.35",
  coord_y: "5365915.41",
  date_releve: "2026-02-16",
  date_plantation: "",
  geom: "POINT (-71.18641341290122 48.42984867867917)",
};

test("Saguenay checks the WKT and grid, omits addresses and keeps distinct dates and units", () => {
  const feature = saguenayRecord(sag);
  expect(feature.properties.atlas).toMatchObject({
    sourceId: "999",
    idScope: "release",
    location: "Rue Powell · Jonquière · public",
    commonName: "ERABLE ARGENTE",
    scientificName: "Acer saccharinum",
    diameterAtBreastHeight: "57 (unit unspecified)",
    observedAt: "2026-02-16",
    plantingYear: null,
  });
  expect(JSON.stringify(feature)).not.toContain("OMIT");
  expect(
    saguenayRecord({
      ...sag,
      propriete: "privé",
      parc: "private park",
      essence_latin: "Indet. sp.",
    }).properties.atlas,
  ).toMatchObject({ location: "Jonquière · privé", scientificName: null, commonName: null });
  expect(
    saguenayRecord({ ...sag, rue: "6e Rue", parc: "PARC XXX 1500 RUE DES CEDRES" }).properties.atlas
      .location,
  ).toBe("6e Rue · Jonquière · public");
  expect(() => saguenayRecord({ ...sag, geom: "POINT (0 0)" })).toThrow(/WKT/u);
  expect(() => saguenayRecord({ ...sag, coord_x: "254018.35" })).toThrow(/MTM/u);
  expect(() => saguenayRecord({ ...sag, date_releve: "2026-02-31" })).toThrow(/date_releve/u);
});

test("Saguenay qualifies only the two reviewed park records and rejects all other collisions", () => {
  const rows = (key: string, second: string) => {
    const csv = [
      Object.keys(sag).join(","),
      ...["PARC DES VETERANS", second].map((parc) =>
        Object.values({ ...sag, id: key, rue: "", parc }).join(","),
      ),
    ];
    return saguenay.parse(Buffer.from(csv.join("\n")), "2026-12-27");
  };
  const features = rows("72659", "PARC DE LA COULEE JOULE");
  expect(features.map((f) => f.properties.atlas.sourceId)).toEqual([
    "72659:park:1",
    "72659:park:2",
  ]);
  expect(features.every((f) => f.properties.atlas.qualityNotes?.[0]?.includes("72659"))).toBe(true);
  expect(() => rows("72659", "unknown")).toThrow(/duplicate/u);
  expect(() => auditMunicipal(rows("72659", "PARC DES VETERANS"))).toThrow(/Duplicate/u);
  expect(() => auditMunicipal(rows("999", "PARC DE LA COULEE JOULE"))).toThrow(/Duplicate/u);
});

const rep = {
  ID: "3528",
  NO_CIVIQUE: "OMIT",
  RUE: "NOTRE-DAME",
  ESSENCE_FR: "Peuplier deltoïde",
  ESSENCE_LATIN: "Populus deltoides",
  DHP: "32",
  ETAT: "Entier",
  PROPRIETE: "Terrain municipal",
  Latitude: "45.72592",
  Longitude: "-73.45661",
  Coord_X: "308177.0842",
  Coord_Y: "5065115.7275",
  DATE_RELEVE: "2017-06-21 13:00:16",
  DATE_PLANTATION: "",
};

test("Repentigny separates intact, missing and stump labels and withholds private streets", () => {
  const tree = repentignyRecord(rep).properties.atlas;
  expect(tree).toMatchObject({
    sourceId: "3528",
    sourceStatus: "Entier",
    status: "existing",
    location: "NOTRE-DAME · Terrain municipal",
    commonName: "Peuplier deltoïde",
    scientificName: "Populus deltoides",
    observedAt: "2017-06-21",
    diameterAtBreastHeight: "32 (unit unspecified)",
  });
  expect(JSON.stringify(tree)).not.toContain("OMIT");
  for (const ETAT of ["Souche", "Disparu"]) {
    const row = repentignyRecord({ ...rep, ETAT, PROPRIETE: "Terrain privé" }).properties.atlas;
    expect(row).toMatchObject({
      location: "Terrain privé · " + ETAT,
      sourceStatus: ETAT,
      status: "unknown",
      scientificName: null,
      commonName: null,
    });
    expect(row.diameterAtBreastHeight).toBeUndefined();
  }
  expect(
    repentignyRecord({ ...rep, ESSENCE_FR: "Épinette N/A", ESSENCE_LATIN: "N/A N/A" }).properties
      .atlas,
  ).toMatchObject({ commonName: "Épinette", scientificName: null });
  expect(() => repentignyRecord({ ...rep, Coord_X: rep.Coord_Y })).toThrow(/MTM/u);
  expect(() => repentignyRecord({ ...rep, ETAT: "new code" })).toThrow(/ETAT/u);
});

const wpg = {
  tree_id: "296729",
  botanical_name: "Ulmus pumila",
  common_name: "Siberian Elm",
  neighbourhood: "JEFFERSON",
  diameter_at_breast_height: "69",
  park: "Not In Park",
  location_class: "Boulevard",
  street: "Jefferson Av",
  x: "634336.395876404",
  y: "5533249.48593754",
  point: { type: "Point", coordinates: [-97.12795738057504, 49.93649179942883] },
};
const today = "2026-12-27";

test("Winnipeg cross-checks the UTM grid and distinguishes planting, diameter and site labels", async () => {
  expect(winnipegTree({ ...wpg, planting_date: "2019-04-04T00:00:00.000" }, today)).toMatchObject({
    sourceId: "296729",
    scientificName: "Ulmus pumila",
    commonName: "Siberian Elm",
    location: "Jefferson Av · JEFFERSON · Boulevard",
    plantingYear: 2019,
    observedAt: null,
    diameterAtBreastHeight: "69 cm",
    circumference: { kind: "unknown" },
  });
  const flagged = winnipegTree(
    { ...wpg, diameter_at_breast_height: "3343", planting_date: "2030-01-01T00:00:00.000" },
    today,
  );
  expect(flagged.qualityNotes).toHaveLength(2);
  expect(flagged.plantingYear).toBeNull();
  expect(flagged.diameterAtBreastHeight).toBeUndefined();
  expect(winnipegTree({ ...wpg, common_name: "Not Suitable" }, today)).toMatchObject({
    commonName: null,
    scientificName: null,
    sourceStatus: "Not Suitable",
  });
  expect(() => winnipegTree({ ...wpg, x: "634356" }, today)).toThrow(/grid/u);
  expect(() =>
    winnipegTree({ ...wpg, point: { type: "Point", coordinates: [0, 0] } }, today),
  ).toThrow(/position/u);
  await expect(winnipeg.checkTerms?.(async () => "missing attribution")).rejects.toThrow(
    /licence/u,
  );
});

test("Bloomington keeps recorded condition distinct from site type and removal", () => {
  const row = {
    site_id: "24368",
    the_geom: { type: "Point", coordinates: [-86.523538768698, 39.17535991068] },
    species_common: "Honeylocust, Thornless",
    park_name: "N/A",
    condition: "Good",
  };
  expect(bloomingtonTree(row)).toMatchObject({
    sourceId: "24368",
    commonName: "Honeylocust, Thornless",
    location: null,
    sourceStatus: "Good",
  });
  expect(bloomingtonTree({ ...row, condition: "Dead" })).toMatchObject({
    sourceStatus: "Dead",
    status: "unknown",
  });
  expect(bloomingtonTree({ ...row, condition: "Removed" })).toMatchObject({
    status: "removed",
    commonName: null,
  });
  for (const species_common of ["Stump", "Vacant site small"]) {
    const tree = bloomingtonTree({ ...row, species_common, park_name: "Bryan Park" });
    expect(tree).toMatchObject({
      commonName: null,
      location: species_common + " · Bryan Park",
      sourceStatus: "Good",
    });
    expect(tree.qualityNotes).toHaveLength(1);
  }
  expect(() => bloomingtonTree({ ...row, condition: "Available" })).toThrow(/condition/u);
});

const pv = {
  ":id": "row-ux3c-2cxc_mv9s",
  spp: "Acer rubrum",
  onstr: "METROPOLITAN RD",
  the_geom: { type: "Point", coordinates: [-71.45214670730408, 41.8365405522219] },
};

test("Providence uses the on-street label without civic numbers and separates generic entries", () => {
  const tree = providenceTree({ ...pv, address: "OMIT", street: "OMIT", dbh: "20" });
  expect(tree).toMatchObject({
    sourceId: pv[":id"],
    location: "METROPOLITAN RD",
    scientificName: "Acer rubrum",
    observedAt: null,
  });
  expect(tree.diameterAtBreastHeight).toBeUndefined();
  expect(JSON.stringify(tree)).not.toContain("OMIT");
  for (const spp of ["Empty Site", "unknown tree", "Unknown spp."])
    expect(providenceTree({ ...pv, spp }).scientificName).toBeNull();
  expect(() =>
    providenceTree({ ...pv, the_geom: { type: "Point", coordinates: [41.8, -71.4] } }),
  ).toThrow(/position/u);
});

test("Providence reconciles opaque row IDs in server order and rejects changed grants, duplicate keys and moving revisions", async () => {
  const view = {
    id: "b77h-59tz",
    name: "Providence Tree Dataset",
    attribution: "Forestry Division",
    licenseId: "ODC_BY",
    license: { termsLink: "http://opendatacommons.org/licenses/by/1.0/" },
    metadata: { custom_fields: { "Data Management": { "Data Owner": "City of Providence" } } },
    rowsUpdatedAt: 1619630997,
    viewLastModified: 1619631019,
  };
  const reply = (value: unknown) => ({
    ...decodeBody(Buffer.from(JSON.stringify(value))),
    retrievedAt: today + "T00:00:00.000Z",
  });
  const secondId = "row-3guy-jzcp_zap2";
  const fixture =
    (id: string, changed = false) =>
    async (url: string) => {
      if (url.includes("/api/views/"))
        return reply(
          changed && url.includes("metadata=true")
            ? { ...view, viewLastModified: 1619631020 }
            : view,
        );
      if (url.includes("count(distinct%20:id)"))
        return reply([{ count: "2", count_distinct_id: "2", count_the_geom: "2" }]);
      expect(url).toContain("$order=:id");
      return reply([pv, { ...pv, ":id": id }]);
    };
  const root = await mkdtemp(join(tmpdir(), "providence-"));
  try {
    expect(() => providence.validateView({ ...view, licenseId: "OTHER" })).toThrow(/licenseId/u);
    await expect(acquireInventory(providence, root, fixture(pv[":id"]))).rejects.toThrow(
      /Duplicate/u,
    );
    await expect(acquireInventory(providence, root, fixture(secondId, true))).rejects.toThrow(
      /changed/u,
    );
    expect(await readdir(root)).toEqual([]);
    const source = await acquireInventory(providence, root, fixture(secondId));
    const data = await loadSourceTrees("providence", join(root, source.file), source.sha256);
    expect(data.map((t) => t.sourceId)).toEqual([pv[":id"], secondId]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test.each([
  ["Jonquiere", "saguenay"],
  ["Ville de Repentigny", "repentigny"],
  ["Providence Rhode Island", "providence"],
  ["Bloomington Indiana", "bloomington"],
  ["Winnipeg Canada", "winnipeg"],
])("finds %s in the city directory", (query, id) => {
  const directory = cityDirectory(locations);
  expect(cityShortcuts(directory, query).matches[0]?.dataset.id).toBe(id);
});
