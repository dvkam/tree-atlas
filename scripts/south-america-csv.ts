import { z } from "zod";
import { normalizeText } from "../src/normalize-text.ts";
import type { Measurement } from "../src/domain.ts";
import { atlasFields, point } from "./ckan.ts";
import type { Source } from "./ckan.ts";
import { records } from "./csv.ts";
import type { MunicipalRecord } from "./download-municipal.ts";
import { sha256Bytes } from "./http-body.ts";

const positiveId = z.string().regex(/^[1-9]\d*$/u);
const decimal = z
  .string()
  .regex(/^-?\d+(?:\.\d+)?$/u)
  .transform(Number)
  .pipe(z.number());
const numberOrBlank = z.union([z.literal("").transform(() => null), decimal]);
const text = z.string().trim().min(1);

const rosarioRow = z.object({
  fid: positiveId,
  DISTRITO: z.enum(["CENTRO", "NORTE", "SUR", "NOROESTE", "OESTE", "SUDOESTE"]),
  calle: text,
  LugarDispoble: z.literal("ARBOL"),
  Especie: text,
  Altura: z.enum(["menos de 6 mts.", "6 a 12 mts.", "12 a 18 mts", "mas de 18 mts."]),
  long: decimal,
  lat: decimal,
});
const heights: Record<z.infer<typeof rosarioRow>["Altura"], Measurement> = {
  "menos de 6 mts.": { kind: "range", min: 0, max: 6, unit: "m" },
  "6 a 12 mts.": { kind: "range", min: 6, max: 12, unit: "m" },
  "12 a 18 mts": { kind: "range", min: 12, max: 18, unit: "m" },
  "mas de 18 mts.": { kind: "over", value: 18, unit: "m" },
};
export function rosarioRecord(input: unknown) {
  const r = rosarioRow.parse(input);
  const generic = ["SIN DETERMINAR", "OTRO", "ARBUSTO", "FRUTAL", "CONIFERA", "PALMERA"].includes(
    r.Especie,
  );
  const damaged = r.Especie === "CASTA?æO";
  const notes: string[] = [];
  if (damaged) notes.push("The source label “CASTA?æO” is damaged. Identification unconfirmed.");
  if (r.Altura === "menos de 6 mts.") notes.push("The census specifies less than 6 m.");
  return point([-60.82, -33.06, -60.58, -32.84], [r.long, r.lat], r.fid, {
    location: [generic ? r.Especie : "", r.calle, r.DISTRITO].filter(Boolean).join(" · "),
    commonName: generic || damaged ? null : r.Especie,
    height: heights[r.Altura],
    ...(notes.length ? { qualityNotes: notes } : {}),
  });
}

const rosarioBase = "https://datosabiertos.rosario.gob.ar";
const census = "02b0f1e2-eea6-5495-abcc-8dcd36689acf";
export const rosario: Source = {
  id: "rosario",
  url: rosarioBase + "/dataset/censo-arbolado-2015",
  attribution:
    "Municipalidad de Rosario, Secretaría de Ambiente y Espacio Público, Dirección General de Parques y Paseos. Censo Arbolado 2015. Tree Atlas selected and adapted fields under ODbL 1.0.",
  licence: "ODbL 1.0",
  licenceUrl: "https://opendatacommons.org/licenses/odbl/1-0/",
  coverage:
    "2015 street census, including shrubs. The separate planting-site file is excluded. Many records share points, up to 388 at one location. Exact stem positions, individual survey dates and present condition are unknown.",
  coordinateReferenceSystem: "CSV long and lat in geographic degrees. Datum unspecified.",
  catalogue: {
    url: rosarioBase + "/api/3/action/package_show?id=censo-arbolado-2015",
    title: "Censo Arbolado 2015",
    publisher: "Secretaría de Ambiente y Espacio Público - Dirección General de Parques y Paseos",
    licenseId: "odc-odbl",
    licenseTitle: "Open Data Commons Open Database License (ODbL)",
    licenseUrl: "http://www.opendefinition.org/licenses/odc-odbl",
  },
  distribution: `${rosarioBase}/dataset/d0e52b4a-4f78-4980-9efe-1a40523c614f/resource/${census}/download/censo_a_publicar_0.csv`,
  format: "CSV",
  async count(get) {
    const url = `${rosarioBase}/api/3/action/datastore_search?resource_id=${census}&limit=1`;
    return z
      .object({
        success: z.literal(true),
        result: z.object({ resource_id: z.literal(census), total: z.int().positive() }),
      })
      .parse(await get(url)).result.total;
  },
  parse(bytes) {
    if (sha256Bytes(bytes) !== "adfb8c7488eae18d6a1497649160b6fb4d72d803c503df5d44462f766b2c392c")
      throw Error("Review changed Rosario census and shared positions");
    const csv = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return Array.from(records(csv, ";"), rosarioRecord);
  },
};

const sanJoseRow = z.object({
  ObjectID: positiveId,
  GlobalID: z.uuid(),
  "Localidad:": text,
  "Longitud:": numberOrBlank,
  "Latitud:": numberOrBlank,
  "Árbol Seco:": z.enum(["", "si"]),
  "Alcorque vacío:": z.enum(["", "si", "no"]),
  "Estado vegetativo:": z.enum(["", "1", "2", "3", "4", "5", "6", "7"]),
  "Especie:": z.string().trim(),
  "DAP (cms):": numberOrBlank.pipe(z.number().nonnegative().nullable()),
});
const conditions = {
  1: "Muy bueno",
  2: "Bueno",
  3: "Regular",
  4: "Malo",
  5: "Seco",
  6: "Tocón",
  7: "Sepa",
};
export function sanJoseRecord(input: unknown, seen?: Set<string>): MunicipalRecord | null {
  const r = sanJoseRow.parse(input);
  // Check the whole departmental resource before selecting the municipal rows.
  if (seen?.has(r.GlobalID)) throw Error("Duplicate San José GlobalID");
  seen?.add(r.GlobalID);
  const city = normalizeText(r["Localidad:"]);
  if (["libertad", "rodriguez", "kiyu"].includes(city)) return null;
  if (city !== "san jose de mayo") throw Error("Review San José locality");
  const x = r["Longitud:"],
    y = r["Latitud:"];
  const code = r["Estado vegetativo:"];
  const pit = r["Alcorque vacío:"] === "si";
  const stump = code === "6" || code === "7";
  const species = r["Especie:"];
  const generic = ["", "Otro", "sin_identificar", "Palmera", "Conifera"].includes(species);
  const diameter = r["DAP (cms):"];
  const notes: string[] = [];
  const labels = [
    pit ? "Alcorque vacío" : "",
    code ? conditions[code] : "",
    r["Árbol Seco:"] === "si" ? "Árbol seco" : "",
  ];
  if (pit || stump) {
    notes.push(
      pit
        ? "The pit is flagged as empty. Occupancy is uncertain."
        : "This record describes a stump or trunk base.",
    );
    if (species) notes.push(`The source label “${species}” may refer to a former tree.`);
  } else if (generic) labels.push(species.replaceAll("_", " "));
  if (!pit && !stump && diameter && diameter > 300)
    notes.push(`Check the reported diameter at breast height of ${diameter} cm.`);
  const fields = {
    commonName: pit || stump || generic ? null : species.replaceAll("_", " "),
    location: [...labels, "San José de Mayo"].filter(Boolean).join(" · "),
    ...(code ? { sourceStatus: code } : {}),
    ...(!pit && !stump && diameter && diameter <= 300
      ? { diameterAtBreastHeight: `${diameter} cm` }
      : {}),
    ...(notes.length ? { qualityNotes: notes } : {}),
  };
  if (x === null && y === null)
    return {
      type: "Feature",
      geometry: null,
      properties: { atlas: atlasFields(r.ObjectID, fields) },
    };
  if (x === null || y === null) throw Error(`Incomplete San José position for ${r.ObjectID}`);
  return point([-56.76, -34.38, -56.67, -34.3], [x, y], r.ObjectID, fields);
}

const uruguay = "https://catalogodatos.gub.uy";
const dataset = uruguay + "/dataset/9c398873-c4bf-4c80-9eb8-3e450733d92d/resource/";
const terms =
  "https://www.gub.uy/agencia-gobierno-electronico-sociedad-informacion-conocimiento/sites/agencia-gobierno-electronico-sociedad-informacion-conocimiento/files/documentos/publicaciones/licencia_de_datos_abiertos_0.pdf";

export const sanJose: Source = {
  id: "sanjosedemayo",
  url: uruguay + "/dataset/intendencia-san-jose-arbolado-san-jose",
  attribution:
    "Intendencia de San José, Arbolado San José, Censo de arbolado de veredas. Licencia de Datos Abiertos – Uruguay. Tree Atlas selected San José de Mayo, omitted fields and formatted names, measurements and condition codes.",
  licence: "Licencia de Datos Abiertos – Uruguay v0.1",
  licenceUrl: terms,
  coverage:
    "Sidewalk census, all records labelled San José de Mayo. The catalogue gives 2024–25. Pit, stump and dry-tree records are included. Some lack coordinates. Status codes describe the census, with no individual observation date or current condition confirmed.",
  coordinateReferenceSystem:
    "The dictionary and CSV give geographic longitude and latitude. The catalogue lists WGS 1984 UTM 21S, but the columns are signed degrees. No grid conversion applied.",
  catalogue: {
    url: uruguay + "/api/3/action/package_show?id=intendencia-san-jose-arbolado-san-jose",
    title: "Arbolado San José",
    publisher: "Intendencia de San José",
    licenseId: "odc-uy",
    licenseTitle: "Licencia de DAG de Uruguay",
    licenseUrl: terms,
  },
  distribution:
    dataset +
    "b1b12c60-62e7-4339-be9c-c8ebe33be350/download/datoscenso_arbolado_veredas-sanjose.csv",
  format: "CSV",
  supportingFiles: [
    { url: terms, sha256: "ee78c585910e1222af58f2c1ccb0a21a1492e01b84cecfaf09b03c4059e54497" },
    {
      url:
        dataset +
        "5ca0f27d-ddb4-4ca9-83ac-77fa610309b0/download/metadatos-censo_arbolado_veredas-sanjose.xlsx-metadatos.csv",
      sha256: "304c55a680752505a1063f6cc8ffc4cad85484b82eb1aff66a97f214176507f1",
    },
  ],
  parse(bytes) {
    // The catalogue's DataStore explicitly does not certify complete coverage.
    if (sha256Bytes(bytes) !== "1518b79fbacb1087d96af5bc4f46d21e0d1317fd8f3df4f6e87f890231640e59")
      throw Error("Review changed San José localities, codebook and survey period");
    const csv = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const features: MunicipalRecord[] = [];
    const globalIds = new Set<string>();
    for (const row of records(csv)) {
      const feature = sanJoseRecord(row, globalIds);
      if (feature) features.push(feature);
    }
    if (
      globalIds.size !== 13354 ||
      features.length !== 10882 ||
      features.filter((f) => f.geometry).length !== 10201
    )
      throw Error("Unexpected San José coverage");
    return features;
  },
};
