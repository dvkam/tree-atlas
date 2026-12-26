import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { acquireCsv, buenosAiresRecord, vancouverRecord } from "../scripts/americas-csv.ts";
import {
  bucaramangaTree,
  cambridge,
  cambridgeTree,
  sanFrancisco,
  sanFranciscoTree,
} from "../scripts/americas-socrata.ts";
import { acquireInventory } from "../scripts/socrata-inventory.ts";
import { loadSourceTrees } from "../scripts/source-loader.ts";
import { decodeBody } from "../scripts/http-body.ts";

const date = "2026-12-26";
const ba = {
  nro_registro: "26779",
  long: "-58.3785628928503",
  lat: "-34.5949023233017",
  comuna: "1",
  calle_nombre: "Esmeralda",
  tipo_activ: "Lineal",
  estado_plantera: "Ocupada",
  nombre_cientifico: "Tipuana tipu",
  diametro_altura_pecho: "88.0",
  altura_arbol: "34.0",
  direccion_normalizada: "DO NOT EXPORT",
};

test("Buenos Aires keeps historical pit status, verbatim IDs and date names without addresses", () => {
  const tree = buenosAiresRecord(ba);
  expect(tree).toMatchObject({
    sourceId: "26779",
    sourceStatus: "Ocupada",
    status: "unknown",
    location: "Esmeralda · Comuna 1",
    scientificName: "Tipuana tipu",
    position: [-58.3785628928503, -34.5949023233017],
    height: { kind: "value", unit: "m", value: 34 },
    diameterAtBreastHeight: "88 cm",
    observedAt: null,
  });
  expect(JSON.stringify(tree)).not.toContain("DO NOT EXPORT");
  const unusual = buenosAiresRecord({
    ...ba,
    nro_registro: "}",
    calle_nombre: "2 de Abril de 1982",
    long: "",
    lat: "",
  });
  expect(unusual).toMatchObject({
    sourceId: "}",
    position: null,
    location: "2 de Abril de 1982 · Comuna 1",
  });
  expect(unusual.qualityNotes).toHaveLength(1);
  expect(
    buenosAiresRecord({ ...ba, calle_nombre: "Av. Salvador María del Carril 3500" }).location,
  ).not.toContain("3500");
  expect(() => buenosAiresRecord({ ...ba, long: "" })).toThrow(/coordinates/u);
  expect(() => buenosAiresRecord({ ...ba, lat: ba.long, long: ba.lat })).toThrow(/coordinates/u);
});

test("vacant pits and generic Spanish labels never become botanical suggestions", () => {
  const vacant = buenosAiresRecord({ ...ba, estado_plantera: "Vacía" });
  expect(vacant).toMatchObject({
    sourceStatus: "Vacía",
    scientificName: null,
    height: { kind: "unknown" },
  });
  expect(vacant.diameterAtBreastHeight).toBeUndefined();
  expect(vacant.qualityNotes?.join(" ")).toContain("Tipuana tipu");
  for (const name of ["No identificado", "Cactus", "Arbusto"]) {
    const tree = buenosAiresRecord({
      ...ba,
      nombre_cientifico: name,
      diametro_altura_pecho: "0",
      altura_arbol: "",
    });
    expect(tree.scientificName).toBeNull();
    expect(tree.location).toContain(name);
    expect(tree.diameterAtBreastHeight).toBeUndefined();
  }
});

const vc = {
  asset_id: "1",
  common_name: "KWANZAN FLOWERING CHERRY",
  genus_name: "PRUNUS",
  species_name: "SERRULATA",
  cultivar_name: "KWANZAN",
  height_m: "4.6",
  diameter_cm: "30.5",
  local_area: "Riley Park",
  geom: '{"type":"Point","coordinates":[-123.1,49.24]}',
  geo_point_2d: "49.24, -123.1",
};

test("Vancouver checks both axis orders, preserves cultivar and excludes sites from names", () => {
  const tree = vancouverRecord(vc);
  expect(tree).toMatchObject({
    position: [-123.1, 49.24],
    scientificName: "PRUNUS SERRULATA 'KWANZAN'",
    location: "Riley Park",
    height: { kind: "value", unit: "m", value: 4.6 },
    circumference: { kind: "unknown" },
  });
  expect(tree.diameterAtBreastHeight).toBeUndefined();
  for (const name of ["PLANTING SITE", "STUMP"]) {
    expect(vancouverRecord({ ...vc, common_name: name })).toMatchObject({
      sourceStatus: name,
      commonName: null,
      scientificName: null,
      height: { kind: "unknown" },
    });
  }
  expect(vancouverRecord({ ...vc, genus_name: "UNIDENTIFIED", diameter_cm: "6673" })).toMatchObject(
    {
      scientificName: null,
      qualityNotes: [expect.stringContaining("6673 cm")],
    },
  );
  expect(() => vancouverRecord({ ...vc, geo_point_2d: "-123.1, 49.24" })).toThrow(/coordinates/u);
  expect(() =>
    vancouverRecord({ ...vc, geom: '{"type":"Point","coordinates":[0,0]}', geo_point_2d: "0,0" }),
  ).toThrow(/coordinates/u);
});

const sf = {
  treeid: "1",
  species: "Pinus radiata :: Monterey Pine",
  mapdbh: "3",
  longitude: "-122.468983",
  latitude: "37.78661",
  point: "POINT(-122.468983 37.78661)",
  analysis_neighborhood: "Inner Richmond",
  planteddate: "2012-01-03",
};

test("San Francisco distinguishes one-sided labels, inconsistent positions and absent points", () => {
  const tree = sanFranciscoTree(sf, date);
  expect(tree).toMatchObject({
    sourceId: "1",
    scientificName: "Pinus radiata",
    commonName: "Monterey Pine",
    plantingYear: 2012,
    position: [-122.468983, 37.78661],
  });
  expect(tree.diameterAtBreastHeight).toBeUndefined();
  expect(
    sanFranciscoTree({ treeid: "2", species: "Chitalpa tashkentensis ::" }, date),
  ).toMatchObject({ position: null, scientificName: "Chitalpa tashkentensis", commonName: null });
  expect(() => sanFranciscoTree({ ...sf, latitude: "37.8" }, date)).toThrow(/coordinates/u);
  expect(() => sanFranciscoTree({ treeid: "1", point: sf.point }, date)).toThrow(/coordinates/u);
  for (const species of [
    "Other :: Other",
    "Tree(s) ::",
    ":: To Be Determine",
    "Stump :: Stump",
    "Zelkova serrata :: Planting Site (plant)",
  ]) {
    expect(sanFranciscoTree({ ...sf, species }, date)).toMatchObject({
      commonName: null,
      scientificName: null,
    });
  }
  expect(
    sanFranciscoTree({ ...sf, species: "Zelkova serrata :: Planting Site (plant)" }, date),
  ).toMatchObject({ sourceStatus: "Planting Site (plant)", plantingYear: null });
});

const cm = {
  treeid: "H12",
  the_geom: { type: "Point", coordinates: [-71.116, 42.383] },
  sitetype: "Tree",
  commonname: "Littleleaf linden",
  scientific: "Tilia cordata",
  diameter: "5.35",
  trunks: "2",
  streetname: "Garfield St",
  plantdate: "2018-06-11T00:00:00.000",
};
test("Cambridge treats planting and removal dates as site history and follows the occupancy field", () => {
  expect(cambridgeTree(cm)).toMatchObject({
    sourceId: "H12",
    status: "existing",
    sourceStatus: "Tree",
    diameterAtBreastHeight: "5.35 in",
    plantingYear: null,
    qualityNotes: [expect.stringContaining("2 trunks")],
  });
  for (const sitetype of ["Retired", "Stump", "Planting Site", "Proposed Tree", "Spar"]) {
    const site = cambridgeTree({ ...cm, sitetype });
    expect(site).toMatchObject({
      scientificName: null,
      commonName: null,
      status: "unknown",
      sourceStatus: sitetype,
    });
    expect(site.diameterAtBreastHeight).toBeUndefined();
  }
  const conflict = cambridgeTree({ ...cm, removaldat: "2022-12-07T00:00:00.000" });
  expect(conflict.status).toBe("unknown");
  expect(conflict.diameterAtBreastHeight).toBeUndefined();
  expect(cambridgeTree({ ...cm, diameter: "999" }).qualityNotes?.join(" ")).toContain("999 in");
  expect(
    cambridgeTree({
      ...cm,
      sitetype: undefined,
      commonname: "Unknown",
      scientific: "unknown tree",
    }),
  ).toMatchObject({ status: "unknown", scientificName: null, commonName: null });
  expect(() => cambridgeTree({ ...cm, sitetype: "new code" })).toThrow(/sitetype/u);
});

test("Bucaramanga preserves plate IDs, Spanish names and conflicting 2017 capture dates", () => {
  const row = {
    objectid: "1",
    num_plaqueta: "23479",
    nom_cient: "Licania tomentosa",
    nom_comun: "Oití",
    lat: "7.14552613800",
    long_: "-73.12654644800",
    dap: "24.50986165420",
    barrio: "San Cristóbal",
    comuna: "02. NORORIENTAL",
    fecha_captura: "2017-12-02T00:00:00.000",
  };
  expect(bucaramangaTree(row)).toMatchObject({
    sourceId: "1",
    tag: "23479",
    commonName: "Oití",
    location: "San Cristóbal · 02. NORORIENTAL",
    observedAt: "2017-12-02",
    position: [-73.126546448, 7.145526138],
    diameterAtBreastHeight: "24.5098616542 cm",
  });
  expect(bucaramangaTree({ ...row, nom_cient: "NN", nom_comun: "NN", dap: "0" })).toMatchObject({
    scientificName: null,
    commonName: null,
  });
  expect(() => bucaramangaTree({ ...row, fecha_captura: "2018-12-02T00:00:00.000" })).toThrow(
    /dates/u,
  );
  expect(() => bucaramangaTree({ ...row, lat: "-73.12" })).toThrow(/position/u);
});

function reply(value: unknown) {
  const body = typeof value === "string" ? value : JSON.stringify(value);
  return { ...decodeBody(Buffer.from(body)), retrievedAt: date + "T00:00:00.000Z" };
}

test("Socrata counts missing points separately from IDs, checks both reads and rejects changed grants", async () => {
  const view = {
    id: sanFrancisco.view,
    name: "San Francisco Street Tree Inventory",
    attribution: "San Francisco Public Works",
    licenseId: "PDDL",
    license: { termsLink: "http://opendatacommons.org/licenses/pddl/1.0/" },
    rowsUpdatedAt: 122,
    viewLastModified: 121,
  };
  const rows = [sf, { treeid: "2", species: "Pinus radiata" }];
  const fixture = (first: string, last: string) => async (url: string) => {
    if (url.includes("/api/views/")) return reply(view);
    if (url.includes("count(point)"))
      return reply([
        {
          count: "2",
          count_distinct_treeid: "2",
          count_point: url.endsWith("limit=1") ? last : first,
        },
      ]);
    return reply(rows);
  };
  const root = await mkdtemp(join(tmpdir(), "sf-"));
  try {
    expect(() => sanFrancisco.validateView({ ...view, licenseId: "OTHER" })).toThrow(/licenseId/u);
    await expect(acquireInventory(sanFrancisco, root, fixture("2", "2"))).rejects.toThrow(
      /geometry/u,
    );
    await expect(acquireInventory(sanFrancisco, root, fixture("1", "2"))).rejects.toThrow(
      /geometry/u,
    );
    expect(await readdir(root)).toEqual([]);
    const source = await acquireInventory(sanFrancisco, root, fixture("1", "1"));
    const data = await loadSourceTrees("sanfrancisco", join(root, source.file), source.sha256);
    expect(data.map((t) => t.position)).toEqual([[-122.468983, 37.78661], null]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Vancouver requires a complete CSV with distinct keys even when points coincide", async () => {
  const fixture = (ids: string[]) => async (url: string) => {
    if (url.endsWith("/licence/"))
      return reply(
        "adapt, distribute. Contains information licensed under the Open Government Licence",
      );
    if (url.includes("/records?"))
      return reply({
        total_count: 2,
        results: [{ "count(*)": 2, "count(asset_id)": 2, "count(geom)": 2 }],
      });
    if (url.endsWith("/exports/csv"))
      return reply(
        [
          Object.keys(vc).join(";"),
          ...ids.map((asset) =>
            Object.values({ ...vc, asset_id: asset })
              .map((v) => '"' + v.replaceAll('"', '""') + '"')
              .join(";"),
          ),
        ].join("\r\n"),
      );
    return reply({
      dataset_id: "public-trees",
      metas: {
        default: {
          title: "Public trees",
          publisher: "City of Vancouver",
          license: "Open Government Licence - Vancouver",
          license_url: "https://opendata.vancouver.ca/pages/licence/",
          records_count: 2,
          modified: "2026-12-21T14:51:47+00:00",
        },
      },
    });
  };
  const root = await mkdtemp(join(tmpdir(), "vc-"));
  try {
    await expect(acquireCsv("vancouver", root, fixture(["1"]))).rejects.toThrow(/Incomplete/u);
    await expect(acquireCsv("vancouver", root, fixture(["1", "1"]))).rejects.toThrow(/Duplicate/u);
    expect(await readdir(root)).toEqual([]);
    const source = await acquireCsv("vancouver", root, fixture(["1", "2"]));
    const data = await loadSourceTrees("vancouver", join(root, source.file), source.sha256);
    expect(data.map((t) => t.sourceId)).toEqual(["1", "2"]);
    expect(data[0]?.position).toEqual(data[1]?.position);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Socrata text IDs retain publisher order across digits and university prefixes", async () => {
  const view = {
    id: cambridge.view,
    name: "Street Trees",
    attribution: "Cambridge GIS",
    licenseId: "PDDL",
    license: { termsLink: "http://opendatacommons.org/licenses/pddl/1.0/" },
    columns: [
      { fieldName: "diameter", description: "Diameter in inches taken at approximately 4.5 feet" },
      { fieldName: "sitetype", description: "This supersedes any conflicting data" },
    ],
    rowsUpdatedAt: 100,
    viewLastModified: 101,
  };
  const fixture = (ids: string[]) => async (url: string) => {
    if (url.includes("/api/views/")) return reply(view);
    if (url.includes("count(the_geom)"))
      return reply([{ count: "3", count_distinct_treeid: "3", count_the_geom: "3" }]);
    return reply(ids.map((treeid) => ({ ...cm, treeid })));
  };
  const root = await mkdtemp(join(tmpdir(), "cambridge-"));
  try {
    await expect(acquireInventory(cambridge, root, fixture(["2", "10", "H1"]))).rejects.toThrow(
      /Unordered/u,
    );
    const ids = ["10", "2", "H1"];
    const source = await acquireInventory(cambridge, root, fixture(ids));
    const data = await loadSourceTrees("cambridge", join(root, source.file), source.sha256);
    expect(data.map((t) => t.sourceId)).toEqual(ids);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
