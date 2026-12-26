import { createHash } from "node:crypto";
import { mkdir, writeFile, rename } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { z } from "zod";
import { ccBy } from "./ckan.ts";
import { records } from "./csv.ts";
import { auditMunicipal } from "./download-municipal.ts";
import type { MunicipalRecord } from "./download-municipal.ts";
import {
  bratislava,
  grenoble,
  linz,
  southDublin,
  vejle,
  mulhouse,
  dunLaoghaire,
} from "./europe.ts";
import { decodeBody } from "./http-body.ts";

const sk = "c676285f8534424e86495859594f53be";
const ie = "af5db0cb62984fe8afea30e8b2389904";
const at = "f660cf3f-afa9-4816-aafb-0098a36ca57d";
const fr = "6580df0285028c86b575059e";
const alsace =
  "https://data.mulhouse-alsace.fr/api/explore/v2.1/catalog/datasets/68224_arbres_alignement";
const cc = { licence: "CC BY 4.0", licenceUrl: ccBy };
const sourceInfo = {
  mulhouse: {
    licence: "Licence Ouverte v2.0 (Etalab)",
    licenceUrl:
      "https://www.etalab.gouv.fr/wp-content/uploads/2017/04/ETALAB-Licence-Ouverte-v2.0.pdf",
    url: "https://data.mulhouse-alsace.fr/explore/assets/68224_arbres_alignement/",
    catalogue: alsace,
    distribution: alsace + "/exports/geojson",
    attribution:
      "Ville de Mulhouse, Caractéristiques des arbres d'alignements gérés par la Ville de Mulhouse. Fields adapted by Tree Atlas.",
    coverage:
      "Municipal alignment trees, including sites outside Mulhouse. Botanical labels can be abbreviated. The frequent date 1900-01-01 is treated as unconfirmed. Position method and observation dates unavailable.",
    coordinateReferenceSystem:
      "GeoJSON WGS84 longitude then latitude, checked against geo_point_2d.",
  },
  dunlaoghaire: {
    ...cc,
    url: "https://data.gov.ie/dataset/trees-dlr-2019",
    catalogue: "https://data.gov.ie/api/3/action/package_show?id=trees-dlr-2019",
    distribution:
      "https://data.smartdublin.ie/dataset/cae29cc2-9c43-4cde-871f-cd1c950d65d9/resource/00f5a03c-bb67-480a-947a-752fd2a4d507/download/trees-geojson.json",
    attribution:
      "Dún Laoghaire-Rathdown County Council, Trees DLR 2019. Contains Irish Public Sector Data licensed under a Creative Commons Attribution 4.0 International (CC BY 4.0) licence. Fields adapted by Tree Atlas.",
    coverage:
      "Partial 2019 county inventory including stumps, vacant pits and mixed plantings. Conditions may have changed. Measurement units, position method and observation dates unconfirmed.",
    coordinateReferenceSystem:
      "GeoJSON WGS84 longitude then latitude. The companion Shapefile uses EPSG:2157.",
  },
  bratislava: {
    ...cc,
    url: `https://data.bratislava.sk/datasets/${sk}_0/about`,
    catalogue: `https://data.bratislava.sk/api/search/v1/collections/dataset/items/${sk}`,
    distribution:
      "https://services8.arcgis.com/pRlN1m0su5BYaFAS/arcgis/rest/services/Zameranie_zelene_v_Bratislave_test/FeatureServer/0",
    attribution:
      "Magistrát hlavného mesta SR, Bratislava, Zameranie verejnej zelene v Bratislave. Coordinates transformed and fields adapted by Tree Atlas.",
    coverage:
      "Tree points from the public greenery survey. Search by locality, district or ID. Species, planting years and observation dates are unavailable. The catalogue links a service named ‘test’. Position method unspecified.",
    coordinateReferenceSystem: "EPSG:3857, requested WGS84 (EPSG:4326) from the service.",
  },
  southdublin: {
    ...cc,
    url: "https://data.smartdublin.ie/dataset/tree-data-survey-2026-sdcc1",
    catalogue: `https://www.arcgis.com/sharing/rest/content/items/${ie}?f=json`,
    distribution:
      "https://services1.arcgis.com/PxbTDTskGHCe4sv6/arcgis/rest/services/Tree_Data_Survey_Oct_2022_SDCC/FeatureServer/0",
    attribution:
      "South Dublin County Council, Tree Data Survey 2026 SDCC. Contains Irish Public Sector Data licensed under a Creative Commons Attribution 4.0 International (CC BY 4.0) licence. Fields adapted by Tree Atlas.",
    coverage:
      "South Dublin County Council assets only. Dublin City Council has a separate register. Includes mixed plantings and hedges. Height and spread are classes in metres. No observation dates or positioning method supplied.",
    coordinateReferenceSystem: "EPSG:4326, longitude and latitude from point geometry.",
  },
  vejle: {
    ...cc,
    url: "https://www.opendata.dk/city-of-vejle/parkdrift-traeer",
    catalogue:
      "https://admin.opendata.dk/api/3/action/package_show?id=d0289a7e-3827-478f-8ede-e7cdda3b7fb1",
    distribution: "https://kortservice.vejle.dk/gis/rest/services/OPENDATA/Vejle/MapServer/30",
    attribution:
      "Vejle Kommune, Parkdrift - træer. Coordinates transformed and fields adapted by Tree Atlas.",
    coverage:
      "Formed and free-growing trees maintained by Vejle Kommune’s Vej & Park Drift. Mixed Danish and botanical labels are kept together. No survey dates, dimensions or position method supplied.",
    coordinateReferenceSystem:
      "ETRS89 / UTM zone 32N, requested WGS84 (EPSG:4326) from the service.",
  },
  linz: {
    ...cc,
    url: `https://www.data.gv.at/datasets/${at}`,
    catalogue: `https://www.data.gv.at/api/hub/search/datasets/${at}`,
    distribution: "https://data.linz.gv.at/katalog/umwelt/baumkataster/Baumkataster.csv",
    attribution: "Stadt Linz, Baumkataster (Linz). Fields selected and adapted by Tree Atlas.",
    coverage:
      "City-maintained trees. German names and some truncated botanical labels. Area and tree number pairs can repeat. The export date is separate from survey dates, which are unavailable. Position method unspecified.",
    coordinateReferenceSystem:
      "EPSG:4326, lon and lat columns. XPos and YPos are separate EPSG:31255 fields.",
  },
  grenoble: {
    licence: "ODbL 1.0",
    licenceUrl: "https://opendatacommons.org/licenses/odbl/1-0/",
    url: "https://www.data.gouv.fr/datasets/arbres-grenoble",
    catalogue: `https://www.data.gouv.fr/api/1/datasets/${fr}/`,
    distribution:
      "https://data.metropolegrenoble.fr/sites/default/files/dataset/761/24734-6258-4184-a964-1af2e4f68ce9/arbres_grenoble_epsg4326.csv",
    attribution:
      "Ville de Grenoble, Arbres de la Ville de Grenoble. Contains information from this database made available under the Open Database License (ODbL) v1.0. Fields adapted by Tree Atlas under the same licence.",
    coverage:
      "City and metropolitan managers within Grenoble. Only large specimens in semi-natural woods. Bastille natural area excluded. Positions from topographic surveys or orthophotos. Height classes in metres. Observation dates unavailable.",
    coordinateReferenceSystem:
      "EPSG:4326, geo_point_2d latitude then longitude reversed for the atlas.",
  },
};
export type EuropeSource = keyof typeof sourceInfo;
const arc = {
  bratislava: {
    name: "pasport_stromy_all_fin",
    item: sk,
    fields: "OBJECTID,GS_ID,vyska_7,lokalita,NM4",
    parse: bratislava,
  },
  southdublin: {
    name: "TreeDataSurvey2026SDCC",
    item: ie,
    fields: "OBJECTID,ID,Species,Area,Age,Height,Spread",
    parse: southDublin,
  },
  vejle: {
    name: "Parkpleje traeer",
    item: null,
    fields: "OBJECTID,PlanteAar,FaeldetAar,BotaniskNavn,DanskNavn",
    parse: vejle,
  },
};

function checkLicence(id: EuropeSource, input: unknown) {
  const { distribution } = sourceInfo[id];
  switch (id) {
    case "mulhouse":
      return z
        .object({
          dataset_id: z.literal("68224_arbres_alignement"),
          data_visible: z.literal(true),
          metas: z.object({
            default: z.object({
              publisher: z.literal("Ville de Mulhouse"),
              title: z.literal(
                "Caractéristiques des arbres d'alignements gérés par la Ville de Mulhouse",
              ),
              license: z.literal(sourceInfo.mulhouse.licence),
              license_url: z.literal(sourceInfo.mulhouse.licenceUrl),
              modified: z.iso.datetime({ offset: true }),
              data_processed: z.iso.datetime({ offset: true }),
              records_count: z.int().positive(),
            }),
          }),
        })
        .parse(input).metas.default;
    case "dunlaoghaire": {
      const { result } = z
        .object({
          success: z.literal(true),
          result: z.object({
            title: z.literal("Trees DLR 2019"),
            state: z.literal("active"),
            private: z.literal(false),
            organization: z.object({ title: z.literal("Dún Laoghaire-Rathdown County Council") }),
            license_id: z.literal("CC-BY-4.0"),
            license_url: z.literal(ccBy),
            resources: z.array(z.looseObject({ url: z.string() })),
          }),
        })
        .parse(input);
      return z
        .object({
          state: z.literal("active"),
          format: z.literal("GeoJSON"),
          size: z.int().positive(),
        })
        .parse(result.resources.find((r) => r.url === distribution));
    }
    case "bratislava":
      z.object({
        id: z.literal(sk),
        properties: z.object({
          title: z.string().trim().pipe(z.literal("Zameranie verejnej zelene v Bratislave")),
          source: z.literal("Magistrát hlavného mesta SR, Bratislava"),
          access: z.literal("public"),
          license: z.literal("CC-BY-4.0"),
          url: z.literal(distribution.slice(0, -2)),
        }),
      }).parse(input);
      return;
    case "southdublin":
      z.object({
        id: z.literal(ie),
        orgId: z.literal("PxbTDTskGHCe4sv6"),
        title: z.literal("Tree Data Survey 2026 SDCC"),
        access: z.literal("public"),
        licenseInfo: z
          .string()
          .includes(
            "Contains Irish Public Sector Data licensed under a Creative Commons Attribution 4.0 International (CC BY 4.0) licence.",
          ),
        url: z.literal(distribution.slice(0, -2)),
      }).parse(input);
      return;
    case "vejle":
      z.object({
        success: z.literal(true),
        result: z.object({
          title: z.literal("Parkdrift - træer"),
          state: z.literal("active"),
          private: z.literal(false),
          organization: z.object({ title: z.literal("Vejle Kommune") }),
          license_id: z.literal("CC-BY-4.0"),
          license_url: z.literal(ccBy),
          resources: z
            .array(z.object({ url: z.string(), format: z.string() }))
            .refine((rows) =>
              rows.some(
                (r) => r.format === "GeoJSON" && r.url.startsWith(distribution + "/query?"),
              ),
            ),
        }),
      }).parse(input);
      return;
    case "linz": {
      const { result } = z
        .object({
          result: z.object({
            id: z.literal(at),
            title: z.object({ de: z.literal("Baumkataster (Linz)") }),
            catalog: z.object({ title: z.object({ de: z.literal("Stadt Linz") }) }),
            catalog_record: z.object({
              access_level: z.literal("public"),
              publication_status: z.literal("published"),
            }),
            distributions: z.array(z.looseObject({ access_url: z.array(z.string()) })),
          }),
        })
        .parse(input);
      z.object({
        title: z.object({ de: z.literal("Baumkataster aktuell") }),
        license: z.object({ resource: z.literal(ccBy) }),
        description: z.object({
          de: z
            .string()
            .includes("Höhe (Meter)")
            .includes("Schirmdurchmesser (Meter)")
            .includes("Stammumfang (Zentimeter)")
            .includes("EPSG:4326"),
        }),
      }).parse(result.distributions.find((d) => d.access_url.includes(distribution)));
      return;
    }
    case "grenoble": {
      const { resources } = z
        .object({
          id: z.literal(fr),
          title: z.literal("Arbres de la Ville de Grenoble"),
          archived: z.null(),
          deleted: z.null(),
          private: z.literal(false),
          license: z.literal("odc-odbl"),
          organization: z.object({ name: z.literal("Ville de Grenoble") }),
          resources: z.array(z.looseObject({ url: z.string() })),
        })
        .parse(input);
      return z
        .object({
          format: z.literal("csv"),
          title: z.literal("arbres_grenoble_epsg4326.csv"),
          extras: z.object({
            "analysis:checksum": z.string().regex(/^[0-9a-f]{40}$/u),
            "analysis:content-length": z.int().positive(),
          }),
        })
        .parse(resources.find((r) => r.url === distribution)).extras;
    }
  }
}

const positive = z.int().positive();
const edit = z.object({
  lastEditDate: positive,
  dataLastEditDate: positive,
  schemaLastEditDate: positive,
});
const keys = z.object({
  objectIdFieldName: z.literal("OBJECTID"),
  objectIds: z.array(positive).min(1),
});
const page = z.object({
  geometryType: z.literal("esriGeometryPoint"),
  spatialReference: z.object({ wkid: z.literal(4326) }),
  features: z.array(
    z.object({
      attributes: z.looseObject({ OBJECTID: positive }),
      geometry: z.object({ x: z.number(), y: z.number() }).nullish(),
    }),
  ),
  exceededTransferLimit: z.boolean().optional(),
});

async function fetchLayer(
  id: keyof typeof arc,
  json: (url: string) => Promise<unknown>,
  year: number,
  delay: number,
) {
  const { distribution } = sourceInfo[id];
  const { name, item, fields, parse } = arc[id];
  const layer = z.object({
    id: z.literal(id === "vejle" ? 30 : 0),
    name: z.literal(name),
    geometryType: z.literal("esriGeometryPoint"),
    capabilities: z.string().includes("Query"),
    maxRecordCount: positive,
    advancedQueryCapabilities: z.object({
      supportsOrderBy: z.literal(true),
      supportsPagination: z.literal(true),
    }),
    ...(item
      ? { serviceItemId: z.literal(item), objectIdField: z.literal("OBJECTID"), editingInfo: edit }
      : {}),
    fields: z.array(z.object({ name: z.string(), alias: z.string() })),
  });
  const metadata = async () => layer.parse(await json(distribution + "?f=json"));
  const initial = await metadata();
  if (
    id === "bratislava" &&
    !initial.fields.some((f) => f.name === "vyska_7" && f.alias === "Výška stromu (m)")
  )
    throw Error("Check Bratislava height units");
  const query = (params: string) => json(distribution + "/query?where=1%3D1&" + params + "&f=json");
  const count = async () =>
    z.object({ count: positive }).parse(await query("returnCountOnly=true")).count;
  const ids = async () =>
    keys.parse(await query("returnIdsOnly=true")).objectIds.sort((a, b) => a - b);
  const total = await count(),
    ordered = await ids();
  if (ordered.length !== total || new Set(ordered).size !== total)
    throw Error(`Inconsistent ${id} ID set`);
  const step = Math.min(initial.maxRecordCount, id === "vejle" ? 20000 : 2000);
  const features: MunicipalRecord[] = [];
  const missing: number[] = [];
  for (let offset = 0; offset < total; offset += step) {
    if (delay) await pause(delay);
    const response = page.parse(
      await query(
        `outFields=${fields}&returnGeometry=true&outSR=4326&orderByFields=OBJECTID+ASC&resultOffset=${offset}&resultRecordCount=${step}`,
      ),
    );
    const expected = Math.min(total - offset, step);
    if (
      response.features.length !== expected ||
      (offset + expected === total && response.exceededTransferLimit)
    )
      throw Error(`Incomplete ${id} page at ${offset}`);
    for (const { attributes, geometry } of response.features) {
      if (attributes.OBJECTID !== ordered[features.length])
        throw Error(`Unexpected ${id} page ID at ${features.length}`);
      if (!geometry) missing.push(attributes.OBJECTID);
      features.push(
        parse(
          String(attributes.OBJECTID),
          geometry ? [geometry.x, geometry.y] : null,
          attributes,
          year,
        ),
      );
    }
  }
  // ArcGIS omits geometry for records with NULL shapes. Only accept IDs the layer independently confirms.
  const unlocated =
    keys
      .extend({ objectIds: z.array(positive).nullable() })
      .parse(await json(distribution + "/query?where=Shape%20IS%20NULL&returnIdsOnly=true&f=json"))
      .objectIds?.sort((a, b) => a - b) ?? [];
  if (JSON.stringify(missing) !== JSON.stringify(unlocated))
    throw Error(`Unexpected ${id} missing geometry`);
  if (
    JSON.stringify(ordered) !== JSON.stringify(await ids()) ||
    (await count()) !== total ||
    JSON.stringify(initial) !== JSON.stringify(await metadata())
  )
    throw Error(`${id} changed during acquisition`);
  return features;
}

async function request(url: string) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(180000) });
    if (![502, 503, 504].includes(response.status) || attempt >= 2) return response;
    await response.body?.cancel();
    await pause((attempt + 1) * 2000);
  }
}

export async function acquireEurope(
  id: EuropeSource,
  root: string,
  fetchBody = request,
  delay = 350,
) {
  const info = sourceInfo[id];
  const requests: {
    url: string;
    sha256: string;
    retrievedAt: string;
    bytes: number;
    charset: string;
  }[] = [];
  async function get(url: string) {
    const response = await fetchBody(url);
    if (response.status !== 200) throw Error(`HTTP ${response.status} for ${url}`);
    const bytes = await response.bytes();
    const { sha256, charset, text } = decodeBody(bytes, {
      contentType: response.headers.get("content-type"),
    });
    if (charset !== "utf-8") throw Error(`Expected UTF-8 for ${id}`);
    requests.push({
      url,
      sha256,
      retrievedAt: new Date().toISOString(),
      bytes: bytes.length,
      charset,
    });
    return { text, bytes, sha256 };
  }
  const json = async (url: string): Promise<unknown> => JSON.parse((await get(url)).text);
  const grant = checkLicence(id, await json(info.catalogue));
  const timestamp = () => z.iso.datetime().parse(requests.at(-1)?.retrievedAt);
  const year = Number(timestamp().slice(0, 4));
  let features: MunicipalRecord[], exportDate: string | undefined;
  let { coverage, attribution } = info;
  if (id === "mulhouse") {
    const count = async () =>
      z.object({ total_count: positive }).parse(await json(info.catalogue + "/records?limit=0"))
        .total_count;
    const before = await count();
    features = mulhouse(await json(info.distribution), year);
    if (
      !grant ||
      !("records_count" in grant) ||
      grant.records_count !== before ||
      before !== features.length ||
      (await count()) !== before ||
      JSON.stringify(grant) !== JSON.stringify(checkLicence(id, await json(info.catalogue)))
    )
      throw Error("Inconsistent Mulhouse catalogue");
    attribution += " Source updated " + grant.modified.slice(0, 10) + ".";
  } else if (id === "dunlaoghaire") {
    const body = await get(info.distribution);
    if (!grant || !("size" in grant) || grant.size !== body.bytes.length)
      throw Error("DLR file differs from the catalogue");
    features = dunLaoghaire(JSON.parse(body.text));
  } else if (id === "linz") {
    const body = await get(info.distribution);
    ({ features, exportDate } = linz(body.text));
    if (
      !body.text.endsWith("\n") ||
      exportDate > timestamp().slice(0, 10) ||
      (await get(info.distribution)).sha256 !== body.sha256
    )
      throw Error("Check Linz export date, completeness and consistency");
  } else if (id === "grenoble") {
    const { text, bytes } = await get(info.distribution);
    // Compare the publisher's fingerprint in addition to recording our own SHA-256.
    if (
      !grant ||
      !("analysis:content-length" in grant) ||
      bytes.length !== grant["analysis:content-length"] ||
      createHash("sha1").update(bytes).digest("hex") !== grant["analysis:checksum"]
    )
      throw Error("Grenoble file differs from the catalogue");
    features = Array.from(records(text), (row) => grenoble(row, year));
  } else features = await fetchLayer(id, json, year, delay);
  if (id === "southdublin") {
    const count = (n: number) => n.toLocaleString("en-US");
    const missing = features.filter((feature) => feature.geometry === null).length;
    if (missing > 0)
      coverage =
        `Only ${count(features.length - missing)} of ${count(features.length)} records are mapped. Search includes the other ${count(missing)}. ` +
        coverage;
  }
  const bbox = auditMunicipal(features);
  const payload = JSON.stringify({ type: "FeatureCollection", features });
  const sha256 = createHash("sha256").update(payload).digest("hex");
  const file = `${id}-${sha256.slice(0, 16)}.json`;
  await mkdir(root, { recursive: true });
  await writeFile(resolve(root, file), payload);
  return {
    id,
    ...info,
    coverage,
    attribution,
    scope: "full",
    file,
    sha256,
    count: features.length,
    bbox,
    retrievedAt: timestamp(),
    exportDate,
    requests,
  };
}

if (import.meta.main) {
  const root = resolve("data/raw");
  const sources = [];
  for (const id of [
    "bratislava",
    "southdublin",
    "linz",
    "grenoble",
    "vejle",
    "mulhouse",
    "dunlaoghaire",
  ] as const) {
    const source = await acquireEurope(id, root);
    sources.push(source);
    console.log(`Retrieved ${id}: ${source.count} records`);
  }
  const temp = resolve(root, `europe-${process.pid}.tmp`);
  await writeFile(temp, JSON.stringify({ sources }, null, 2), { flag: "wx" });
  await rename(temp, resolve(root, "europe-provenance.json"));
}
