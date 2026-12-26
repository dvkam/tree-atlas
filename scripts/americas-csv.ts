import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { contains, positionSchema } from "../src/domain.ts";
import type { Bounds } from "../src/domain.ts";
import { records } from "./csv.ts";
import { readBody, sha256Bytes } from "./http-body.ts";
import { blankRecord } from "./socrata-inventory.ts";
import type { Metadata } from "./socrata-inventory.ts";

const decimal = z
  .string()
  .regex(/^-?\d+(?:\.\d+)?$/u)
  .transform(Number)
  .pipe(z.number());
const numberOrBlank = z.union([z.literal("").transform(() => null), decimal]);
const size = numberOrBlank.pipe(z.number().nonnegative().nullable());

const buenosAiresRow = z.object({
  nro_registro: z.string().regex(/^(?:\d+|\})$/u),
  long: numberOrBlank,
  lat: numberOrBlank,
  tipo_activ: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(["lineal", "calle"])),
  comuna: z.string().regex(/^(?:[1-9]|1[0-5])$/u),
  calle_nombre: z.string().trim(),
  estado_plantera: z.string().trim().min(1),
  nombre_cientifico: z.string().trim().min(1),
  diametro_altura_pecho: size,
  altura_arbol: size,
});

export function buenosAiresRecord(input: unknown) {
  const r = buenosAiresRow.parse(input);
  const tree = blankRecord(r.nro_registro);
  if (r.long !== null || r.lat !== null) {
    if (
      r.long === null ||
      r.lat === null ||
      !contains([-58.6, -34.8, -58.3, -34.45], [r.long, r.lat])
    )
      throw Error(`Invalid Buenos Aires coordinates for ${r.nro_registro}`);
    tree.position = [r.long, r.lat];
  }
  const notes: string[] = [];
  if (["0", "}"].includes(r.nro_registro)) notes.push("Unusual publisher ID preserved verbatim.");
  const vacant = r.estado_plantera === "Vacía";
  const generic = ["No identificado", "Arbusto", "Cactus"].includes(r.nombre_cientifico);
  // One street field contains a trailing civic number. Keep dates in street names.
  const street = r.calle_nombre.replace(/(?<! de) \d+$/u, "");
  tree.location = [
    vacant ? r.estado_plantera : "",
    generic ? r.nombre_cientifico : "",
    street,
    "Comuna " + r.comuna,
  ]
    .filter(Boolean)
    .join(" · ");
  tree.sourceStatus = r.estado_plantera;
  if (vacant) {
    notes.push(
      `The pit is marked empty. Other fields, including “${r.nombre_cientifico}”, may describe a previous tree.`,
    );
  } else {
    if (!generic) tree.scientificName = r.nombre_cientifico;
    if (r.altura_arbol) tree.height = { kind: "value", value: r.altura_arbol, unit: "m" };
    if (r.diametro_altura_pecho) tree.diameterAtBreastHeight = `${r.diametro_altura_pecho} cm`;
  }
  if (notes.length) tree.qualityNotes = notes;
  return tree;
}

const vancouverRow = z.object({
  asset_id: z.string().regex(/^[1-9]\d*$/u),
  common_name: z.string().trim(),
  genus_name: z.string().trim(),
  species_name: z.string().trim(),
  cultivar_name: z.string().trim(),
  height_m: size,
  diameter_cm: size,
  local_area: z.string().trim(),
  geom: z.string(),
  geo_point_2d: z.string(),
});
const latLon = z.tuple([decimal, decimal]);
const point = z.object({ type: z.literal("Point"), coordinates: positionSchema });
export function vancouverRecord(input: unknown) {
  const r = vancouverRow.parse(input);
  const tree = blankRecord(r.asset_id);
  const { coordinates } = point.parse(JSON.parse(r.geom));
  const [lat, lon] = latLon.parse(r.geo_point_2d.split(/,\s*/u));
  if (
    coordinates[0] !== lon ||
    coordinates[1] !== lat ||
    !contains([-123.3, 49.15, -123, 49.4], coordinates)
  )
    throw Error(`Invalid Vancouver coordinates for ${r.asset_id}`);
  tree.position = coordinates;
  const site = ["PLANTING SITE", "STUMP"].includes(r.common_name);
  const unidentified = r.genus_name === "UNIDENTIFIED";
  tree.location =
    [site || unidentified ? r.common_name : "", r.local_area].filter(Boolean).join(" · ") || null;
  if (site) {
    tree.sourceStatus = r.common_name;
    return tree;
  }
  if (!unidentified) {
    tree.commonName = r.common_name || null;
    const cultivar = r.cultivar_name && r.cultivar_name !== "NONE" ? `'${r.cultivar_name}'` : "";
    tree.scientificName =
      [r.genus_name, r.species_name, cultivar].filter(Boolean).join(" ") || null;
  }
  if (r.height_m) tree.height = { kind: "value", value: r.height_m, unit: "m" };
  // No measurement height, so even ordinary diameters cannot be called DBH.
  if (r.diameter_cm && r.diameter_cm > 300)
    tree.qualityNotes = [`Check diameter of ${r.diameter_cm} cm. Measurement height unknown.`];
  return tree;
}

const baCatalogue =
  "https://data.buenosaires.gob.ar/api/3/action/package_show?id=arbolado-publico-lineal";
const baFile =
  "https://cdn.buenosaires.gob.ar/datosabiertos/datasets/atencion-ciudadana/arbolado-publico-lineal/arbolado-publico-lineal-2017-2018.csv";
const baLicence = "CC-BY-2.5-AR";
const baMeta: Metadata = {
  id: "buenosaires",
  url: "https://data.buenosaires.gob.ar/dataset/arbolado-publico-lineal",
  attribution:
    "Gobierno de la Ciudad Autónoma de Buenos Aires, Ministerio de Espacio Público e Higiene Urbana, Dirección General Espacios Verdes y Arbolado. Arbolado Público Lineal 2017-2018. Fields selected and adapted by Tree Atlas.",
  licence: "CC BY 2.5 Argentina",
  licenceUrl: "https://creativecommons.org/licenses/by/2.5/ar/",
  coverage:
    "Historical street census, 2017–18. Status describes the planting pit. Many records share points. Some lack coordinates. Exact stem positions, individual survey dates and present condition unknown. Parks inventory excluded.",
  coordinateReferenceSystem:
    "WGS84 longitude then latitude, verified against the 2017–18 EPSG:4326 Shapefile.",
};
const baGrant = z.object({
  success: z.literal(true),
  result: z.object({
    title: z.literal("Arbolado público lineal"),
    state: z.literal("active"),
    private: z.literal(false),
    license_id: z.literal(baLicence),
    organization: z.object({ name: z.literal("atencion-ciudadana") }),
    resources: z.array(z.object({ url: z.string() }).passthrough()),
  }),
});

const vcCatalogue = "https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/public-trees";
const vcMeta: Metadata = {
  id: "vancouver",
  url: "https://opendata.vancouver.ca/explore/dataset/public-trees/",
  attribution:
    "City of Vancouver, Vancouver Board of Parks and Recreation, Public trees. Contains information licensed under the Open Government Licence – Vancouver. Fields selected and adapted by Tree Atlas.",
  licence: "Open Government Licence – Vancouver",
  licenceUrl: "https://opendata.vancouver.ca/pages/licence/",
  coverage:
    "Public boulevard and park inventory including planting sites and stumps. Portal excludes unlocated records. Points can be shared. Attributes may be years out of date. No observation date or position accuracy supplied.",
  coordinateReferenceSystem:
    "GeoJSON longitude then latitude, checked against geo_point_2d in reverse order. Survey datum unspecified.",
};
const vcGrant = z.object({
  dataset_id: z.literal("public-trees"),
  metas: z.object({
    default: z.object({
      title: z.literal("Public trees"),
      publisher: z.literal("City of Vancouver"),
      license: z.literal("Open Government Licence - Vancouver"),
      license_url: z.literal(vcMeta.licenceUrl),
      records_count: z.int().positive(),
      modified: z.iso.datetime({ offset: true }),
    }),
  }),
});

async function download(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(300000) });
  if (response.status !== 200) throw Error(`HTTP ${response.status} for ${url}`);
  return { ...(await readBody(response)), retrievedAt: new Date().toISOString() };
}

export async function acquireCsv(
  id: "buenosaires" | "vancouver",
  root: string,
  fetchBody = download,
) {
  const requests: { url: string; sha256: string; charset: string; retrievedAt: string }[] = [];
  async function get(url: string) {
    const { text, sha256, charset, retrievedAt } = await fetchBody(url);
    requests.push({ url, sha256, charset, retrievedAt });
    return text;
  }
  const isBA = id === "buenosaires";
  const metadata = isBA ? baMeta : vcMeta;
  const info = async (suffix: string) =>
    vcGrant.parse(JSON.parse(await get(vcCatalogue + suffix))).metas.default;
  let csv: string, total: number, positions: number;
  if (isBA) {
    const { result } = baGrant.parse(JSON.parse(await get(baCatalogue)));
    z.object({
      state: z.literal("active"),
      id: z.literal("ecf38a47-563f-42c1-9bd4-7cedf35d536b"),
      name: z.literal("Arbolado Público Lineal 2017-2018 (CSV)"),
      license_id: z.literal(baLicence),
      format: z.literal("CSV"),
    }).parse(result.resources.find((item) => item.url === baFile));
    // CKAN's generic isopen flag is false. Check the explicit grant on the city page too.
    if (!(await get(baMeta.url)).includes(baLicence)) throw Error("Review Buenos Aires licence");
    csv = await get(baFile);
    // Frozen census. Every ID and coordinate was independently checked against the Shapefile.
    if (
      requests.at(-1)?.sha256 !== "cff8e079f5a09402251a919f43bd5c21e125e8d3b105ef6f57499d4cf6ad4a37"
    )
      throw Error("Recheck Buenos Aires CSV and Shapefile before updating");
    total = 370180;
    positions = 354838;
  } else {
    const initial = await info("");
    const terms = await get(vcMeta.licenceUrl);
    if (
      !terms.includes("adapt, distribute") ||
      !terms.includes("Contains information licensed under the Open Government Licence")
    )
      throw Error("Review Vancouver terms");
    total = initial.records_count;
    csv = await get(vcCatalogue + "/exports/csv");
    const final = await info("?timezone=UTC");
    if (final.records_count !== total || final.modified !== initial.modified)
      throw Error("Vancouver changed during acquisition");
    const count = z.literal(total);
    z.object({
      total_count: count,
      results: z.tuple([
        z.object({ "count(*)": count, "count(asset_id)": count, "count(geom)": count }),
      ]),
    }).parse(
      JSON.parse(
        await get(vcCatalogue + "/records?select=count(*),count(asset_id),count(geom)&limit=1"),
      ),
    );
    positions = total;
  }
  const bbox: Bounds = [180, 90, -180, -90];
  const ids = new Set<string>();
  let located = 0;
  const features = Array.from(records(csv, isBA ? "," : ";"), (row) => {
    const { position, ...atlas } = isBA ? buenosAiresRecord(row) : vancouverRecord(row);
    if (ids.has(atlas.sourceId)) throw Error(`Duplicate ${id} identity`);
    ids.add(atlas.sourceId);
    if (position) {
      const [x, y] = position;
      bbox[0] = Math.min(bbox[0], x);
      bbox[1] = Math.min(bbox[1], y);
      bbox[2] = Math.max(bbox[2], x);
      bbox[3] = Math.max(bbox[3], y);
      located++;
    }
    const geometry = position && { type: "Point", coordinates: position };
    return { type: "Feature", geometry, properties: { atlas } };
  });
  if (features.length !== total || located !== positions) throw Error(`Incomplete ${id} CSV`);
  const payload = Buffer.from(JSON.stringify({ type: "FeatureCollection", features }));
  const sha256 = sha256Bytes(payload);
  const file = id + "-" + sha256.slice(0, 16) + ".json";
  await mkdir(root, { recursive: true });
  await writeFile(resolve(root, file), payload);
  return {
    ...metadata,
    scope: "full",
    file,
    sha256,
    count: total,
    bbox,
    retrievedAt: z.iso.datetime().parse(requests.at(-1)?.retrievedAt),
    requests,
  };
}
