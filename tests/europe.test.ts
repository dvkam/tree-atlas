import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { acquireEurope } from "../scripts/download-europe.ts";
import { auditMunicipal } from "../scripts/download-municipal.ts";
import {
  bratislava,
  grenoble,
  linz,
  southDublin,
  vejle,
  dunLaoghaire,
  mulhouse,
} from "../scripts/europe.ts";
import { loadSourceTrees } from "../scripts/source-loader.ts";
import { importInventory } from "../src/import.ts";

const slovak = {
  GS_ID: 1,
  lokalita: "M. Schneidra - Trnavského",
  NM4: "Bratislava-Dúbravka",
  vyska_7: 6.87,
  dátum_prebratia_zamerania: "2024-03-05",
};
it("keeps the public greenery locality and height without inventing a species or observation", () => {
  const result = bratislava("1", [17.043638180150634, 48.18030703065645], slovak);
  expect(result.properties.atlas).toMatchObject({
    sourceId: "1",
    idScope: "release",
    tag: "1",
    location: "M. Schneidra - Trnavského · Bratislava-Dúbravka",
    height: { kind: "value", unit: "m", value: 6.87 },
    observedAt: null,
    scientificName: null,
    commonName: null,
  });
  expect(bratislava("2", [17, 48], { ...slovak, vyska_7: null }).properties.atlas.height.kind).toBe(
    "unknown",
  );
  expect(() => bratislava("1", [48, 17], slovak)).toThrow("coordinates");
});

it("retains South Dublin classes, age text, leading zeroes, hedges and unidentified entries", () => {
  const irish = {
    ID: "ID 0001",
    Species: "Acer pseudoplatanus",
    Area: null,
    Street: "private",
    Age: "Mature final 1/3 life",
    Height: "10 to 15m",
    Spread: "3-6m",
    Stem_Diameter: "11cm-20cm",
  };
  const a = southDublin("1", [-6.427226701486915, 53.31416449569767], irish).properties.atlas;
  expect(a).toMatchObject({
    scientificName: irish.Species,
    age: irish.Age,
    tag: "ID 0001",
    height: { kind: "range", min: 10, max: 15, unit: "m" },
    crown: { kind: "range", min: 3, max: 6, unit: "m" },
    circumference: { kind: "unknown" },
    plantingYear: null,
  });
  expect(a.diameterAtBreastHeight).toBeUndefined();
  expect(JSON.stringify(a)).not.toContain("private");
  const b = southDublin("2", [-6.3, 53.3], {
    ...irish,
    Species: "Hedgerow Beech",
    Height: "Over 25m",
    Spread: "Up to 3m",
  });
  expect(b.properties.atlas).toMatchObject({
    scientificName: null,
    commonName: "Hedgerow Beech",
    height: { kind: "over", value: 25, unit: "m" },
    crown: { kind: "range", min: 0, max: 3, unit: "m" },
  });
  expect(
    southDublin("3", [-6.3, 53.3], { ...irish, Species: "Unknown Broadleaf" }).properties.atlas
      .scientificName,
  ).toBeNull();
  expect(() => southDublin("4", [-6.3, 53.3], { ...irish, Height: "10 to 15cm" })).toThrow("class");
});

it("keeps mixed Danish names and dates separate from free text and felling status", () => {
  const danish = {
    PlanteAar: 45,
    FaeldetAar: null,
    DanskNavn: "Fraxinus (ask)",
    BotaniskNavn: null,
    Status: "private",
    REGISTRERET_AF: "private",
  };
  const result = vejle("4066", [9.241365776846626, 55.84235755090094], danish, 2026);
  expect(JSON.stringify(result)).not.toContain("private");
  expect(result.properties.atlas).toMatchObject({
    commonName: "Fraxinus (ask)",
    scientificName: null,
    status: "unknown",
    plantingYear: null,
    qualityNotes: [expect.stringContaining("45")],
  });
  expect(
    vejle(
      "3",
      [9.4, 55.8],
      { ...danish, DanskNavn: "_andet", PlanteAar: 2001, FaeldetAar: 2025 },
      2026,
    ).properties.atlas,
  ).toMatchObject({ commonName: null, plantingYear: 2001, status: "removed" });
});

const header =
  "Flaeche;Gattung;Art;Sorte;NameDeutsch;Hoehe;Schirmdurchmesser;Stammumfang;Typ;XPos;YPos;lon;lat;BaumNr;DatumExport\n";
const birch =
  "1127;Betula;pendula; -;Weiß-Birke;16;8;200;L;68728;353883;14.25924976761750;48.31945538154956;005;20260701\n";
it("retains every Linz row even when area and tree number repeat and flags implausible dimensions", () => {
  const { features, exportDate } = linz(header + birch + birch.replace("16;8;200", "101;-2;0"));
  expect(exportDate).toBe("2026-07-01");
  auditMunicipal(features);
  const rows = importInventory("linz", { type: "FeatureCollection", features });
  expect(rows[0]).toMatchObject({
    sourceId: "row-1",
    tag: "1127-005",
    scientificName: "Betula pendula",
    commonName: "Weiß-Birke",
    position: [14.2592497676175, 48.31945538154956],
    height: { value: 16, unit: "m" },
    crown: { value: 8, unit: "m" },
    circumference: { value: 200, unit: "cm" },
    observedAt: null,
  });
  expect(rows[1]).toMatchObject({
    sourceId: "row-2",
    tag: "1127-005",
    height: { value: 101 },
    crown: { kind: "unknown" },
    circumference: { kind: "unknown" },
  });
  expect(rows[1]?.qualityNotes?.join(" ")).toMatch(/101.*-2.*share this tag/u);
  expect(() => linz(header + birch + birch.replace("20260701", "20260702"))).toThrow("Mixed");
});

it("reverses Grenoble's lat/lon pairs while keeping the unlocated row out of map bounds", () => {
  const row = {
    elem_point_id: "34835",
    code: "ESP36318",
    code_parent_desc: "Av La Bruyère Helbronner au Sq",
    genre_bota: "Prunus",
    espece: "serrulata",
    variete: "",
    anneedeplantation: "2015",
    anneeabattage: "",
    hauteurarbre: "",
    geo_point_2d: "45.167098421885385,5.740131798404362",
    remarques: "private",
  };
  const features = [
    grenoble(row, 2026),
    grenoble(
      {
        ...row,
        elem_point_id: "47620",
        code: "ESP43135",
        geo_point_2d: ",",
        genre_bota: "",
        espece: "",
        anneedeplantation: "",
      },
      2026,
    ),
  ];
  const xy = [5.740131798404362, 45.167098421885385];
  expect(auditMunicipal(features)).toEqual([...xy, ...xy]);
  const rows = importInventory("grenoble", { type: "FeatureCollection", features });
  expect(rows[0]).toMatchObject({
    position: xy,
    scientificName: "Prunus serrulata",
    plantingYear: 2015,
  });
  expect(rows[1]).toMatchObject({
    sourceId: "47620",
    position: null,
    scientificName: null,
    plantingYear: null,
  });
  expect(JSON.stringify(rows)).not.toContain("private");
  expect(() => grenoble({ ...row, geo_point_2d: "45.12," }, 2026)).toThrow("Invalid");
  expect(() => grenoble({ ...row, geo_point_2d: "5.74,45.16" }, 2026)).toThrow("coordinates");
  expect(
    grenoble({ ...row, hauteurarbre: "Moins de 10 m" }, 2026).properties.atlas.qualityNotes?.join(
      " ",
    ),
  ).toContain("excludes 10 m");
});

it("stops every download at the licence check if the grant disappears", async () => {
  for (const id of [
    "bratislava",
    "southdublin",
    "linz",
    "grenoble",
    "vejle",
    "dunlaoghaire",
    "mulhouse",
  ] as const) {
    const calls: string[] = [];
    await expect(
      acquireEurope(
        id,
        ".",
        async (url) => {
          calls.push(url);
          return Response.json({ license: "restricted" });
        },
        0,
      ),
    ).rejects.toThrow("Invalid");
    expect(calls).toHaveLength(1);
  }
});

function survey(): unknown[] {
  const id = "c676285f8534424e86495859594f53be";
  const item = {
    id,
    properties: {
      title: "Zameranie verejnej zelene v Bratislave ",
      source: "Magistrát hlavného mesta SR, Bratislava",
      access: "public",
      license: "CC-BY-4.0",
      url: "https://services8.arcgis.com/pRlN1m0su5BYaFAS/arcgis/rest/services/Zameranie_zelene_v_Bratislave_test/FeatureServer",
    },
  };
  const geometryType = "esriGeometryPoint";
  const layer = {
    id: 0,
    name: "pasport_stromy_all_fin",
    serviceItemId: id,
    objectIdField: "OBJECTID",
    geometryType,
    capabilities: "Query",
    maxRecordCount: 1,
    advancedQueryCapabilities: { supportsOrderBy: true, supportsPagination: true },
    fields: [{ name: "vyska_7", alias: "Výška stromu (m)" }],
    editingInfo: { lastEditDate: 1, schemaLastEditDate: 1, dataLastEditDate: 1 },
  };
  const ids = { objectIdFieldName: "OBJECTID", objectIds: [3, 1] };
  const page = (key: number) => ({
    geometryType,
    spatialReference: { wkid: 4326 },
    features: [
      {
        geometry: { x: 17.1, y: 48.2 },
        attributes: { OBJECTID: key, ...slovak, GS_ID: key },
      },
    ],
  });
  return [
    item,
    layer,
    { count: 2 },
    ids,
    page(1),
    page(3),
    { objectIdFieldName: "OBJECTID", objectIds: null },
    ids,
    { count: 2 },
    layer,
  ];
}
it("checks each sorted page against full IDs and rejects same-count changes or missing geometry", async () => {
  const dir = await mkdtemp(join(tmpdir(), "europe-source-"));
  const run = (responses: unknown[]) =>
    acquireEurope("bratislava", dir, async () => Response.json(responses.shift()), 0);
  try {
    const source = await run(survey());
    expect(source.requests).toHaveLength(10);
    expect(source.requests[5]?.url).toContain("resultOffset=1");
    const rows = await loadSourceTrees("bratislava", join(dir, source.file), source.sha256);
    expect(rows.map((r) => r.sourceId)).toEqual(["1", "3"]);
    const repeated = survey();
    repeated[5] = repeated[4];
    await expect(run(repeated)).rejects.toThrow("page ID");
    const changed = survey();
    changed[7] = { objectIdFieldName: "OBJECTID", objectIds: [2, 1] };
    await expect(run(changed)).rejects.toThrow("changed");
    const missing = survey();
    missing[4] = {
      geometryType: "esriGeometryPoint",
      spatialReference: { wkid: 4326 },
      features: [{ attributes: { ...slovak, OBJECTID: 1 }, geometry: null }],
    };
    await expect(run([...missing])).rejects.toThrow("geometry");
    missing[6] = { objectIdFieldName: "OBJECTID", objectIds: [1] };
    const partial = await run(missing);
    const searchable = await loadSourceTrees("bratislava", join(dir, partial.file), partial.sha256);
    expect(searchable[0]).toMatchObject({ sourceId: "1", position: null, height: { value: 6.87 } });
    expect(searchable[1]?.position).toEqual([17.1, 48.2]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("checks DLR order, suppresses addresses and keeps vacant pits and stumps separate from names", () => {
  const geometry = { type: "Point", coordinates: [-6.2319886205072885, 53.270435657972854] };
  const rows = ["Cypress spp", "Stump", "Vacant tree pit", "Unknown - Dead"].map((label, id) => ({
    type: "Feature",
    id,
    geometry,
    properties: {
      FID: id,
      Tree_code: 607 + id,
      Location: "Dundrum-Sandyford",
      Common_nam: label,
      Tree_locn: "private",
      Site_name: "private",
      Act_height: 15,
    },
  }));
  const collection = { type: "FeatureCollection", features: rows };
  const results = dunLaoghaire(collection);
  expect(JSON.stringify(results)).not.toContain("private");
  expect(results[0]?.properties.atlas).toMatchObject({
    sourceId: "607",
    commonName: "Cypress spp",
    location: "Dundrum-Sandyford",
    height: { kind: "unknown" },
  });
  for (const entry of results.slice(1)) {
    expect(entry.properties.atlas.commonName).toBeNull();
    expect(entry.properties.atlas.sourceStatus).toBeDefined();
  }
  expect(() => dunLaoghaire({ ...collection, features: rows.toReversed() })).toThrow("order");
  expect(() => dunLaoghaire({ ...collection, crs: "EPSG:2157" })).toThrow("crs");
});

it("checks both Mulhouse coordinate representations and keeps likely placeholder dates unknown", () => {
  const xy = { lon: 7.288673124931862, lat: 47.72685366045053 };
  const properties = {
    obj_ident: "18212",
    nom_rue: "STRASBOURG, Avenue de",
    com_nom: "BRUNSTATT-DIDENHEIM",
    libelle_es: "ACER PLAT. OLMSTED",
    date_plant: "2010-02-17",
    geo_point_2d: xy,
  };
  const row = {
    type: "Feature",
    geometry: { type: "Point", coordinates: [xy.lon, xy.lat] },
    properties,
  };
  const collection = { type: "FeatureCollection", features: [row] };
  expect(mulhouse(collection, 2026)[0]?.properties.atlas).toMatchObject({
    sourceId: "18212",
    scientificName: "ACER PLAT. OLMSTED",
    location: "STRASBOURG, Avenue de · BRUNSTATT-DIDENHEIM",
    plantingYear: 2010,
    observedAt: null,
  });
  properties.date_plant = "1900-01-01";
  expect(mulhouse(collection, 2026)[0]?.properties.atlas).toMatchObject({
    plantingYear: null,
    qualityNotes: [expect.stringContaining("1900-01-01")],
  });
  properties.geo_point_2d.lat += 0.1;
  expect(() => mulhouse(collection, 2026)).toThrow("coordinates");
});
