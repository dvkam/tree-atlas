import { createHash } from "node:crypto";
import { mkdir, writeFile, rename } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import type { Position } from "../src/domain.ts";
import { ccBy } from "./ckan.ts";
import { records } from "./csv.ts";
import { auditMunicipal } from "./download-municipal.ts";
import type { MunicipalRecord } from "./download-municipal.ts";
import { dortmund, namur, neuss, prague, pragueContains, reykjavik } from "./europe-cities.ts";
import { decodeBody } from "./http-body.ts";

const item = "3b32e7f72cee4250906593558a1034a3";
const lukr = `https://www.arcgis.com/sharing/rest/content/items/${item}?f=json`;
const cadastral =
  "https://cuzk.gov.cz/Predpisy/Podminky-poskytovani-prostor-dat-a-sitovych-sluzeb/Podminky-poskytovani-";
const aopk = "https://gis.nature.cz/arcgis/rest/services/PamatneStromy/PamatneStromy/MapServer";
const cityBoundary = "https://ags.cuzk.gov.cz/arcgis/rest/services/RUIAN/MapServer/12";
const cc = { licence: "CC BY 4.0", licenceUrl: ccBy };
const germany = "https://www.govdata.de/dl-de/zero-2-0";
const capitals = {
  prague: {
    ...cc,
    url: "https://data.nature.cz/ds/56",
    distribution: aopk + "/1",
    boundary: cityBoundary,
    boundaryTerms: cadastral + "prostorovych-dat-CUZK.aspx",
    serviceTerms: cadastral + "sitovych-sluzeb-CUZK.aspx",
    coverage:
      "National protected-tree register, individual points inside Prague only. Includes members of groups and avenues. Search by listing name, Czech tree name or listing code. Excludes unlocated, multipoint parent, line and polygon features. No survey dates, dimensions or position method supplied.",
    coordinateReferenceSystem: "EPSG:5514, requested WGS84 (EPSG:4326) from both ArcGIS services.",
  },
  reykjavik: {
    url: lukr,
    distribution:
      "https://lukrgatt.reykjavik.is/server/rest/services/OpinGognNatturufar/Merk_Tre_i_Reykjavik/MapServer/0",
    licence: "LUKR open data terms (respect moral rights)",
    licenceUrl: lukr,
    attribution:
      "©Reykjavíkurborg - LUKR, Merk tré í Reykjavík. Sources include Skógræktarfélag Reykjavíkur and Borgarskógar. Tree Atlas selected factual fields and converted coordinates. Respect moral rights and check for updates.",
    coverage:
      "Selected notable trees, including neighbourhood and award selections and a grove. Publisher status gives the selection category. Year codes do not establish planting or survey dates. No dimensions, street labels or positioning method supplied.",
    coordinateReferenceSystem: "EPSG:3057, requested WGS84 (EPSG:4326) from ArcGIS.",
  },
};
function portal(host: string, id: string, fields: string) {
  const catalogue = `https://${host}/api/explore/v2.1/catalog/datasets/${id}`;
  return {
    dataset: id,
    url: `https://${host}/explore/dataset/${id}/`,
    catalogue,
    distribution: catalogue + "/exports/csv?select=" + fields,
  };
}
const inventories = {
  namur: {
    ...cc,
    ...portal(
      "data.namur.be",
      "namur-arbres",
      "identifiant,acom_nom_m,rue_nom,genre,nom_vernaculaire,nom_latin,date_plantation,annee_plantation,stade_dev,mesur1_date,mesur2_date,abattu,abattu_date,geo_point_2d,geo_shape",
    ),
    publisher: "Ville de Namur",
    title: "Namur - Inventaire des arbres sur le domaine public",
    attribution:
      "Ville de Namur, Inventaire des arbres sur le domaine public. Fields selected and adapted by Tree Atlas.",
    coverage:
      "Ongoing inventory of trees on public land. The city may also include remarkable trees on private land. Observation is the latest dated measurement. Age is a developmental stage. Measurement units and position method unconfirmed.",
    coordinateReferenceSystem:
      "WGS84 CSV geo_point_2d, latitude then longitude, checked against GeoJSON geo_shape.",
  },
  neuss: {
    ...portal(
      "opendata.rhein-kreis-neuss.de",
      "stadt-neuss-baumbestand",
      "column_1,column_3,column_4,column_7,column_8,column_9,berechnung2",
    ),
    licence: "CC0 1.0",
    licenceUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    publisher: "Stadt Neuss",
    title: "Stadt Neuss: Baumbestand",
    attribution:
      "Stadt Neuss, Stadtgrün Neuss, Baumbestand via Rhein-Kreis Neuss. Fields selected and adapted by Tree Atlas.",
    coverage:
      "Partial Stadtgrün Neuss inventory including shrubs. Repeated tree numbers and unlocated rows retained. Many planting years are round decades and may be estimates. No observation dates. Measurement units and position method unconfirmed.",
    coordinateReferenceSystem: "WGS84 CSV berechnung2 (Geopunkt), latitude then longitude.",
  },
  dortmund: {
    ...portal(
      "open-data.dortmund.de",
      "baumkataster",
      "geo_point_2d,art_botani,art_deutsc,pflanzjahr,stadtbezbe,statbezibe,ubz,id,ostwert,hochwert,kommune",
    ),
    licence: "Datenlizenz Deutschland — Zero 2.0",
    licenceUrl: germany,
    publisher: "Stadt Dortmund",
    title: "Baumkataster",
    attribution:
      "Stadt Dortmund, Baumkataster, Vermessungs- und Katasteramt and Grünflächenamt. Fields selected and adapted by Tree Atlas.",
    coverage:
      "Municipal trees. Locations are district names. The city combines existing records and aerial imagery, with some older planting years carried forward. No observation dates. Measurement units unconfirmed.",
    coordinateReferenceSystem:
      "WGS84 CSV geo_point_2d, latitude then longitude, checked against Ostwert and Hochwert as ETRS89 / UTM zone 32N.",
  },
};

type Get = (url: string) => Promise<string>;
type Json = (url: string) => Promise<unknown>;
type Portal = keyof typeof inventories;
type Capital = keyof typeof capitals;
const positive = z.int().positive();
function validateGrant(id: Portal, input: unknown) {
  const info = inventories[id];
  const [name, url] = (
    {
      namur: ["CC BY", ccBy],
      neuss: [
        "Creative Commons CC Zero License (cc-zero)",
        "http://dcat-ap.de/def/licenses/cc-zero",
      ],
      dortmund: ["Datenlizenz Deutschland - Zero- Version 2.0", germany],
    } as const satisfies Record<Portal, readonly [string, string]>
  )[id];
  return z
    .object({
      dataset_id: z.literal(info.dataset),
      data_visible: z.literal(true),
      fields: z
        .array(z.object({ name: z.string(), type: z.string() }))
        .refine((fields) =>
          fields.some(
            (f) =>
              f.type === "geo_point_2d" &&
              f.name === (id === "neuss" ? "berechnung2" : "geo_point_2d"),
          ),
        ),
      metas: z.object({
        default: z.object({
          title: z.literal(info.title),
          publisher: z.literal(info.publisher),
          license: z.literal(name),
          license_url: z.literal(url),
          attributions:
            id === "dortmund"
              ? z.tuple([z.literal("Vermessungs- und Katasteramt"), z.literal("Grünflächenamt")])
              : z.null(),
          modified: z.iso.datetime({ offset: true }),
          data_processed: z.iso.datetime({ offset: true }),
          records_count: positive,
        }),
      }),
    })
    .parse(input).metas.default;
}
async function municipal(id: Portal, get: Get, json: Json, day: string) {
  const info = inventories[id];
  const metadata = async () => validateGrant(id, await json(info.catalogue));
  const count = async () =>
    z.object({ total_count: positive }).parse(await json(info.catalogue + "/records?limit=0"))
      .total_count;
  const first = await metadata();
  const total = await count();
  const csv = await get(info.distribution);
  const year = Number(day.slice(0, 4));
  const features =
    id === "neuss"
      ? neuss(csv, year)
      : Array.from(records(csv, ";"), (row) =>
          id === "namur" ? namur(row, day) : dortmund(row, year),
        );
  if (
    total !== first.records_count ||
    features.length !== total ||
    total !== (await count()) ||
    JSON.stringify(first) !== JSON.stringify(await metadata())
  )
    throw Error(`Inconsistent ${id} export`);
  return {
    features,
    info: { ...info, modified: first.modified, dataProcessed: first.data_processed },
  };
}

const arc = {
  prague: {
    name: "Památné stromy - jedinci",
    layer: 1,
    sr: 5514,
    // Use the native grid. A transformed envelope gave different count and ID totals.
    // This contains all accepted boundary vertices. Membership uses the polygon.
    filter:
      "&geometry=-770000,-1075000,-710000,-1020000&geometryType=esriGeometryEnvelope&inSR=5514",
    fields: "OBJECTID,KOD,NAZEV,TYP,ID_ISOP,DRUH",
  },
  reykjavik: {
    name: "Merk_Tre_i_Reykjavik",
    layer: 0,
    sr: 3057,
    filter: "",
    fields: "OBJECTID,TEG,FLOKKUR,HEIMILD",
  },
};

async function selection(id: Capital, get: Get, json: Json, year: string) {
  if (id === "reykjavik") {
    z.object({
      id: z.literal(item),
      orgId: z.literal("QHgqMkUgzuUR38xT"),
      access: z.literal("public"),
      title: z.literal("Merk_tre_i_Reykjavik"),
      url: z.literal(capitals.reykjavik.distribution.slice(0, -2)),
      licenseInfo: z.literal(
        "<div>©Reykjavíkurborg - LUKR</div><div>Engar takmarkanir á notkun þegar tekið hefur verið tillit til sæmdarréttar. Notendur bera sjálfir ábyrgð á því að fylgjast með breytingum á gögnum.</div>",
      ),
    }).parse(await json(lukr));
    return { info: capitals.reykjavik, contains: () => true };
  }
  const info = capitals.prague;
  const source = z
    .string()
    .includes(aopk)
    .includes('rel="license" href="' + ccBy + 'deed.cs"')
    .includes("(c) AOPK ČR")
    .parse(await get(info.url));
  const edition = z
    .string()
    .regex(/^20\d\d$/u)
    .parse(/© AOPK ČR, (\d{4})/u.exec(source)?.[1]);
  z.string()
    .includes("Creative Commons CC-BY 4.0")
    .includes("(RÚIAN)")
    .includes("ČÚZK, [rok]")
    .parse(await get(info.boundaryTerms));
  z.string()
    .includes("ČÚZK &ndash; on-line")
    .includes("komerčně i&nbsp;nekomerčně")
    .parse(await get(info.serviceTerms));
  const polygon = await json(
    cityBoundary +
      "/query?where=KOD%3D554782&outFields=KOD,NAZEV&outSR=4326&returnGeometry=true&f=json",
  );
  return {
    info: {
      ...info,
      attribution: `(c) AOPK ČR, ${edition}, Památné stromy, Ústřední seznam ochrany přírody. Tree Atlas selected individual points within Praha using the RÚIAN boundary (ČÚZK, ${year}, ČÚZK – on-line), transformed coordinates and adapted fields.`,
    },
    contains: pragueContains(polygon),
  };
}

async function protectedPoints(id: Capital, get: Get, json: Json, year: string) {
  const { info, contains } = await selection(id, get, json, year);
  const { layer, name, sr, filter, fields } = arc[id];
  const metadata = async () =>
    z
      .object({
        id: z.literal(layer),
        name: z.literal(name),
        geometryType: z.literal("esriGeometryPoint"),
        extent: z.object({ spatialReference: z.object({ latestWkid: z.literal(sr) }) }),
        maxRecordCount: positive,
      })
      .parse(await json(info.distribution + "?f=json"));
  const initial = await metadata();
  const query = (args: string) =>
    json(`${info.distribution}/query?where=1%3D1${filter}&${args}&f=json`);
  const count = async () =>
    z.object({ count: positive }).parse(await query("returnCountOnly=true")).count;
  const ids = async () =>
    z
      .object({ objectIdFieldName: z.literal("OBJECTID"), objectIds: z.array(positive) })
      .parse(await query("returnIdsOnly=true"))
      .objectIds.sort((a, b) => a - b);
  const total = await count(),
    before = await ids();
  if (total > initial.maxRecordCount || total !== before.length || total !== new Set(before).size)
    throw Error(`Review ${id} page size and IDs`);
  const page = z
    .object({
      geometryType: z.literal("esriGeometryPoint"),
      spatialReference: z.object({ wkid: z.literal(4326) }),
      exceededTransferLimit: z.literal(false).optional(),
      features: z
        .array(
          z.object({
            attributes: z.looseObject({ OBJECTID: positive }),
            geometry: z.object({ x: z.number(), y: z.number() }),
          }),
        )
        .length(total),
    })
    .parse(
      await query(
        "outFields=" + fields + "&outSR=4326&returnGeometry=true&orderByFields=OBJECTID+ASC",
      ),
    );
  const features: MunicipalRecord[] = [];
  for (const [index, { attributes, geometry }] of page.features.entries()) {
    if (attributes.OBJECTID !== before[index]) throw Error(`Unexpected ${id} point ID`);
    const xy: Position = [geometry.x, geometry.y];
    if (contains(xy))
      features.push(id === "prague" ? prague(attributes, xy) : reykjavik(attributes, xy));
  }
  if (
    JSON.stringify(before) !== JSON.stringify(await ids()) ||
    total !== (await count()) ||
    JSON.stringify(initial) !== JSON.stringify(await metadata())
  )
    throw Error(`${id} changed during acquisition`);
  return { features, info: { ...info, candidatePoints: total } };
}

export async function acquireCity(
  id: Portal | Capital,
  root: string,
  request = (url: string) => fetch(url, { signal: AbortSignal.timeout(180000) }),
) {
  const requests: {
    url: string;
    retrievedAt: string;
    bytes: number;
    sha256: string;
    charset: string;
  }[] = [];
  const get = async (url: string) => {
    const response = await request(url);
    if (response.status !== 200) throw Error(`HTTP ${response.status} for ${url}`);
    const bytes = await response.bytes();
    const { sha256, charset, text } = decodeBody(bytes, {
      contentType: response.headers.get("content-type"),
    });
    if (charset !== "utf-8") throw Error(`Expected UTF-8 for ${url}`);
    requests.push({
      url,
      retrievedAt: new Date().toISOString(),
      bytes: bytes.length,
      sha256,
      charset,
    });
    return text;
  };
  const json = async (url: string): Promise<unknown> => JSON.parse(await get(url));
  const day = new Date().toISOString().slice(0, 10);
  const { features, info } =
    id === "prague" || id === "reykjavik"
      ? await protectedPoints(id, get, json, day.slice(0, 4))
      : await municipal(id, get, json, day);
  const bbox = auditMunicipal(features);
  const payload = JSON.stringify({ type: "FeatureCollection", features });
  const sha256 = createHash("sha256").update(payload).digest("hex");
  const file = `${id}-${sha256.slice(0, 16)}.json`;
  await mkdir(root, { recursive: true });
  await writeFile(resolve(root, file), payload);
  return {
    id,
    ...info,
    scope: "full",
    file,
    sha256,
    count: features.length,
    bbox,
    retrievedAt: z.iso.datetime().parse(requests.at(-1)?.retrievedAt),
    requests,
  };
}
if (import.meta.main) {
  const root = resolve("data/raw");
  const sources = [];
  for (const id of ["prague", "reykjavik", "namur", "neuss", "dortmund"] as const) {
    const source = await acquireCity(id, root);
    sources.push(source);
    console.log(`Retrieved ${id}: ${source.count} records`);
  }
  const temp = resolve(root, `europe-cities-${process.pid}.tmp`);
  await writeFile(temp, JSON.stringify({ sources }, null, 2), { flag: "wx" });
  await rename(temp, resolve(root, "europe-cities-provenance.json"));
}
