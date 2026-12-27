import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { acquireBogota, bogotaRecord, verifyBogotaGrant } from "../scripts/bogota.ts";
import { acquire } from "../scripts/ckan.ts";
import { decodeBody } from "../scripts/http-body.ts";
import { acquireInventory } from "../scripts/socrata-inventory.ts";
import { rosario, rosarioRecord, sanJose, sanJoseRecord } from "../scripts/south-america-csv.ts";
import { laDoradaTree, pereira, pereiraTree } from "../scripts/south-america-socrata.ts";
import { cityDirectory, cityShortcuts } from "../src/city-directory.ts";
import { locations } from "../src/datasets.ts";

const street = {
  fid: "1",
  DISTRITO: "CENTRO",
  calle: "ALEM LEANDRO N",
  LugarDispoble: "ARBOL",
  Especie: "JACARANDA",
  Altura: "6 a 12 mts.",
  long: "-60.628573971256",
  lat: "-32.9497472430855",
  NroUbicacion: "DO NOT EXPORT",
};
test("Rosario keeps height classes and district labels separate from exact street numbers", () => {
  const row = rosarioRecord(street);
  expect(row.geometry.coordinates).toEqual([-60.628573971256, -32.9497472430855]);
  expect(row.properties.atlas).toMatchObject({
    sourceId: "1",
    location: "ALEM LEANDRO N · CENTRO",
    commonName: "JACARANDA",
    scientificName: null,
    height: { kind: "range", min: 6, max: 12, unit: "m" },
    observedAt: null,
    status: "unknown",
  });
  expect(JSON.stringify(row)).not.toContain("DO NOT EXPORT");
  const over = rosarioRecord({ ...street, Especie: "ARBUSTO", Altura: "mas de 18 mts." }).properties
    .atlas;
  expect(over).toMatchObject({ commonName: null, height: { kind: "over", value: 18, unit: "m" } });
  expect(over.location).toContain("ARBUSTO");
  const damaged = rosarioRecord({ ...street, Especie: "CASTA?æO", Altura: "menos de 6 mts." })
    .properties.atlas;
  expect(damaged.commonName).toBeNull();
  expect(damaged.qualityNotes?.join(" ")).toContain("CASTA?æO");
  expect(damaged.qualityNotes?.join(" ")).toContain("less than 6 m");
  expect(() => rosarioRecord({ ...street, LugarDispoble: "LUGAR DISPONIBLE" })).toThrow(
    /LugarDispoble/u,
  );
  expect(() => rosarioRecord({ ...street, long: street.lat, lat: street.long })).toThrow(
    /coordinates/u,
  );
});

const sidewalk = {
  ObjectID: "21",
  GlobalID: "5e1e8d8e-d995-46cd-8258-2c3b2f775e25",
  "Localidad:": "San José de Mayo",
  "Longitud:": "-56.7156361793052",
  "Latitud:": "-34.3435468201185",
  "Árbol Seco:": "",
  "Alcorque vacío:": "no",
  "Estado vegetativo:": "2",
  "Especie:": "Fresno_americano_hembra",
  "DAP (cms):": "97",
  Creator: "DO NOT EXPORT",
  Dirección: "DO NOT EXPORT",
  Comentarios: "DO NOT EXPORT",
};
test("San José selects the publisher locality even when coordinates are blank", () => {
  const row = sanJoseRecord(sidewalk);
  expect(row?.geometry?.coordinates).toEqual([-56.7156361793052, -34.3435468201185]);
  expect(row?.properties.atlas).toMatchObject({
    sourceId: "21",
    commonName: "Fresno americano hembra",
    diameterAtBreastHeight: "97 cm",
    sourceStatus: "2",
    observedAt: null,
  });
  expect(JSON.stringify(row)).not.toContain("DO NOT EXPORT");
  const unlocated = sanJoseRecord({
    ...sidewalk,
    "Localidad:": " San Jose de  Mayo ",
    "Latitud:": "",
    "Longitud:": "",
  });
  expect(unlocated?.geometry).toBeNull();
  const ids = new Set<string>();
  expect(sanJoseRecord({ ...sidewalk, "Localidad:": "Libertad" }, ids)).toBeNull();
  expect(() => sanJoseRecord(sidewalk, ids)).toThrow(/Duplicate San José GlobalID/u);
  expect(() => sanJoseRecord({ ...sidewalk, "Localidad:": "San José" })).toThrow(/locality/u);
  expect(() => sanJoseRecord({ ...sidewalk, "Latitud:": "" })).toThrow(/Incomplete/u);
  expect(() => sanJoseRecord({ ...sidewalk, "Latitud:": "-34.63" })).toThrow(/coordinates/u);
});

test("San José suppresses unverifiable species and diameters at stumps and flagged pits", () => {
  for (const flags of [
    { "Alcorque vacío:": "si" },
    { "Estado vegetativo:": "6" },
    { "Estado vegetativo:": "7" },
  ]) {
    const tree = sanJoseRecord({ ...sidewalk, ...flags })?.properties.atlas;
    expect(tree?.commonName).toBeNull();
    expect(tree?.diameterAtBreastHeight).toBeUndefined();
    expect(tree?.qualityNotes?.join(" ")).toContain("former tree");
  }
  expect(
    sanJoseRecord({ ...sidewalk, "DAP (cms):": "443" })?.properties.atlas.qualityNotes?.[0],
  ).toContain("443 cm");
  expect(() => sanJoseRecord({ ...sidewalk, "Estado vegetativo:": "8" })).toThrow(
    /Estado vegetativo/u,
  );
  for (const source of [sanJose, rosario])
    expect(() => source.parse(new Uint8Array(), "2026-12-27")).toThrow(/Review changed/u);
});

const attributes = {
  OBJECTID: 1,
  Codigo_Arbol: "02010202000106",
  Nombre_Esp: "Palma de cera",
  NombreCientifico: "Ceroxylon quindiuense",
  Altura_Total: 24.96943454,
  Latitud: 4.64195559,
  Longitud: -74.06484393,
  CodLocalidad: "02",
  Exaltacion: "Árbol patrimonial",
  Existencia: "SI",
  Biotipo: "Palma",
  Direccion: "DO NOT EXPORT",
};
const geometry = { x: -74.06484393199997, y: 4.641955584847641 };
const districts = new Map([["02", "Chapinero"]]);
test("Bogotá requires agreement between service coordinates, field values and ID list", () => {
  const row = bogotaRecord({ attributes, geometry }, 1, districts);
  expect(row.properties.atlas).toMatchObject({
    sourceId: "02010202000106",
    commonName: "Palma de cera",
    scientificName: "Ceroxylon quindiuense",
    status: "existing",
    height: { kind: "value", unit: "m", value: 24.96943454 },
    location: "Árbol patrimonial · Palma · Chapinero",
  });
  expect(JSON.stringify(row)).not.toContain("DO NOT EXPORT");
  const absent = bogotaRecord(
    { attributes: { ...attributes, Existencia: "NO" }, geometry },
    1,
    districts,
  );
  expect(absent.properties.atlas).toMatchObject({
    sourceStatus: "NO",
    status: "unknown",
    height: { kind: "unknown" },
  });
  expect(() => bogotaRecord({ attributes, geometry }, 2, districts)).toThrow(/object ID/u);
  expect(() => bogotaRecord({ attributes, geometry }, 1, new Map())).toThrow(/district/u);
  expect(() =>
    bogotaRecord({ attributes, geometry: { ...geometry, x: -74.06 } }, 1, districts),
  ).toThrow(/coordinates/u);
  expect(() =>
    bogotaRecord(
      { attributes: { ...attributes, Codigo_Arbol: "2010202000106" }, geometry },
      1,
      districts,
    ),
  ).toThrow(/Codigo_Arbol/u);
});

const grant = {
  id: "6f24d2f4-7468-42b8-af66-da2a09ff6551",
  name: "arboles-patrimoniales",
  title: "Árbol patrimonial o de interés público. Bogotá D.C.",
  organization: { name: "jardin-botanico-de-bogota" },
  state: "active",
  private: false,
  isopen: true,
  license_id: "CC-BY-4.0",
  license_url: "https://creativecommons.org/licenses/by/4.0/",
  resources: [
    {
      state: "active",
      id: "4b835932-7fed-4ae4-8ae6-35a60235621a",
      format: "Esri REST",
      url: "https://geoportal.jbb.gov.co/agc/rest/services/IDECA/arbolpatrimonial/MapServer/0",
    },
  ],
};
const catalogue = (entry: unknown) => ({ success: true, result: { results: [entry] } });
function reply(value: unknown) {
  return { ...decodeBody(Buffer.from(JSON.stringify(value))), retrievedAt: "2026-12-27T00:00:00Z" };
}
test("Bogotá binds the licence to this layer and rejects changed IDs at equal counts", async () => {
  for (const change of [{ license_id: "CC-BY-ND-4.0" }, { resources: [] }, { state: "deleted" }])
    expect(() => verifyBogotaGrant(catalogue({ ...grant, ...change }))).toThrow(/Invalid/u);
  const root = await mkdtemp(join(tmpdir(), "bogota-"));
  let calls = 0;
  try {
    await expect(
      acquireBogota(root, async (url) => {
        if (url.includes("package_search")) return reply(catalogue(grant));
        if (url.includes("returnCountOnly")) return reply({ count: 1 });
        if (url.includes("returnIdsOnly"))
          return reply({ objectIdFieldName: "OBJECTID", objectIds: [++calls] });
        if (url.includes("outFields"))
          return reply({
            geometryType: "esriGeometryPoint",
            spatialReference: { wkid: 4326 },
            fieldAliases: { Altura_Total: "Altura Total (metros)" },
            features: [{ attributes, geometry }],
          });
        return reply({
          name: "Árbol patrimonial o de interés público",
          copyrightText: "Jardín Botánico de Bogotá - José Celestino Mutis",
          sourceSpatialReference: { wkid: 4686 },
          geometryType: "esriGeometryPoint",
          maxRecordCount: 10,
          fields: [
            { name: "CodLocalidad", domain: { codedValues: [{ code: "02", name: "Chapinero" }] } },
          ],
        });
      }),
    ).rejects.toThrow(/changed during/u);
    expect(await readdir(root)).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("La Dorada uses OBJECTID_1 and GeoJSON independently of repeated IDs and undocumented grid fields", () => {
  const row = {
    objectid_1: "1",
    objectid: "0",
    id: "0",
    nombre: "Tatamaco",
    cientifico: "Bursera graveolens",
    nom_via: "Calle 53",
    ubicacion: "Zona Verde",
    barrio: "Los Andes",
    the_geom: { type: "Point", coordinates: [-74.67314400014436, 5.485320000093969] },
    x: "933992.243",
    y: "1098348.2195",
    h_aprox: "3",
  };
  expect(laDoradaTree(row)).toMatchObject({
    sourceId: "1",
    commonName: "Tatamaco",
    scientificName: "Bursera graveolens",
    position: row.the_geom.coordinates,
    location: "Calle 53 · Zona Verde · Los Andes",
    height: { kind: "unknown" },
  });
  expect(laDoradaTree({ ...row, nombre: "SP", cientifico: undefined }).commonName).toBeNull();
  expect(() =>
    laDoradaTree({ ...row, the_geom: { type: "Point", coordinates: [933992.243, 1098348.2195] } }),
  ).toThrow(/coordinates/u);
});

const capture = {
  n_del_individuo_en_el: "1",
  fecha_de_captura_de_la: "25/12/2025",
  coordenadas_del_arbol: "4.81597588,-75.689739607",
  nombre_comun_del_arbol: "Acacia amarilla",
  foto_del_arbol_http: "DO NOT EXPORT",
};
test("Pereira checks dates, decimal order, missing points and non-species labels", () => {
  expect(pereiraTree(capture)).toMatchObject({
    sourceId: "1",
    observedAt: "2025-12-25",
    position: [-75.689739607, 4.81597588],
    commonName: "Acacia amarilla",
  });
  expect(JSON.stringify(pereiraTree(capture))).not.toContain("DO NOT EXPORT");
  for (const name of ["Muerto en pie", "Fantasma"])
    expect(pereiraTree({ ...capture, nombre_comun_del_arbol: name })).toMatchObject({
      commonName: null,
      location: name,
      status: "unknown",
    });
  expect(
    pereiraTree({ ...capture, coordenadas_del_arbol: "0.000000, 0.000000" }).position,
  ).toBeNull();
  expect(() =>
    pereiraTree({ ...capture, coordenadas_del_arbol: "-75.689739607,4.81597588" }),
  ).toThrow(/position/u);
  expect(() => pereiraTree({ ...capture, fecha_de_captura_de_la: "29/02/2025" })).toThrow(
    /fecha_de_captura_de_la/u,
  );
});
test("Pereira checks the service count of real points before and after paging", async () => {
  const root = await mkdtemp(join(tmpdir(), "pereira-"));
  const counts: string[] = [];
  try {
    const source = await acquireInventory(pereira, root, async (url) => {
      if (url.includes("/api/views/"))
        return reply({
          id: "re2w-tnph",
          name: "Inventario de Arboles Georeferenciado Pereira",
          attribution: "Alcaldía de Pereira, Risaralda",
          provenance: "official",
          publicationStage: "published",
          licenseId: "CC_40_BY_SA",
          license: { termsLink: "http://creativecommons.org/licenses/by-sa/4.0/legalcode" },
          rowsUpdatedAt: 123,
          viewLastModified: 123,
          columns: [
            { fieldName: "fecha_de_captura_de_la", name: "Fecha de Captura de la informacion" },
          ],
        });
      if (url.includes("count(*)")) {
        counts.push(decodeURIComponent(url));
        return reply([
          {
            count: "2",
            count_distinct_n_del_individuo_en_el: "2",
            count_coordenadas_del_arbol: "1",
          },
        ]);
      }
      return reply([
        capture,
        { ...capture, n_del_individuo_en_el: "2", coordenadas_del_arbol: "0.000000, 0.000000" },
      ]);
    });
    expect(source.count).toBe(2);
    expect(counts).toHaveLength(2);
    for (const url of counts)
      expect(url).toContain(
        "case(coordenadas_del_arbol!='0.000000, 0.000000',coordenadas_del_arbol)",
      );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("local city names and the Spanish register name find the same inventories", () => {
  const directory = cityDirectory(locations);
  for (const [term, id] of [
    ["Bogota D.C.", "bogota"],
    ["Árbol patrimonial", "bogota"],
    ["San Jose de Mayo", "sanjosedemayo"],
  ] as const)
    expect(cityShortcuts(directory, term).matches[0]?.dataset.id).toBe(id);
});

test("San José rejects a changed licence document before reading the census", async () => {
  const { catalogue: info } = sanJose;
  const responses = [
    Response.json({
      success: true,
      result: {
        title: info.title,
        state: "active",
        private: false,
        isopen: true,
        organization: { title: info.publisher },
        license_id: info.licenseId,
        license_title: info.licenseTitle,
        license_url: info.licenseUrl,
        resources: [
          {
            url: sanJose.distribution,
            state: "active",
            size: 3886911,
            format: "CSV",
            hash: "31178e03bff542b44e0e3712a6f13a84",
            last_modified: "2026-04-06",
          },
        ],
      },
    }),
    new Response("changed licence"),
  ];
  const requests: string[] = [];
  await expect(
    acquire(sanJose, ".", async (url) => {
      requests.push(url);
      return responses.shift() ?? Response.error();
    }),
  ).rejects.toThrow(/Recheck supporting file/u);
  expect(requests).toEqual([info.url, info.licenseUrl]);
});
