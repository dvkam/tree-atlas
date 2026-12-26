import { createHash } from "node:crypto";
import { mkdir, writeFile, rename } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { z } from "zod";
import { records } from "./csv.ts";
import { readBody } from "./http-body.ts";
import { copenhagen, helsinki, nottingham } from "./municipal.ts";
import type { MunicipalFeature } from "./municipal.ts";
import type { Bounds } from "../src/domain.ts";

const item = "854f59402043403eabce650cc7ab1150";
const service =
  "https://services.arcgis.com/yvqphKcf9bBSnjX1/arcgis/rest/services/Trees__NCC_Maintained_/FeatureServer";
const layer = service + "/63";
const credit =
  "Nottingham City Council. Contains OS data © Crown copyright [and database right] [year].";
const cc = "https://creativecommons.org/licenses/by/4.0/";
const hel =
  "https://kartta.hel.fi/ws/geoserver/avoindata/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=avoindata:Puurekisteri_piste";
const cph = "https://wfs-kbhkort.kk.dk/k101/ows?service=WFS&version=";
const metadata = {
  nottingham: {
    url: `https://www.arcgis.com/sharing/rest/content/items/${item}?f=json`,
    licence: "Open Government Licence v3.0",
    licenceUrl: "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
    coverage:
      "Council-maintained inventory including stumps, groups, planting pits and replacement sites. Height and spread are approximate (nearest 2 m per publisher), breast-height diameter estimated to 10 cm. Positions transformed from British National Grid, approximate to several metres. No inspection dates supplied.",
    coordinateReferenceSystem:
      "EPSG:27700 to WGS84 via OSGB36 Helmert (EPSG:1314). Use point geometry, ignore reversed Lat/Long attributes.",
  },
  copenhagen: {
    url: "https://www.opendata.dk/city-of-copenhagen/gadetraeer",
    licence: "CC BY 4.0",
    licenceUrl: cc,
    coverage:
      "Municipal street trees only. Danish names and district labels retained. No observation dates or dimensions supplied. Position method unspecified.",
    coordinateReferenceSystem: "EPSG:4326, WFS 1.0 longitude then latitude.",
  },
  helsinki: {
    url: "https://avoindata.suomi.fi/data/en_GB/dataset/helsingin-kaupungin-puurekisteri",
    licence: "CC BY 4.0",
    licenceUrl: cc,
    coverage:
      "Street trees and partial public park records. Forest excluded. Updates are irregular. Finnish names retained. Diameter classes are measured at breast height. No observation date or position method supplied.",
    coordinateReferenceSystem:
      "EPSG:3879, CSV northing then easting, converted to WGS84 with ETRS89 / GK25FIN.",
  },
};
export type Municipality = keyof typeof metadata;
type Download = { text: string; sha256: string; charset: string; retrievedAt: string };
async function download(url: string): Promise<Download> {
  const response = await fetch(url, { signal: AbortSignal.timeout(180000) });
  if (!response.ok) throw Error(`HTTP ${response.status} for ${url}`);
  const body = await readBody(response);
  return { ...body, retrievedAt: new Date().toISOString() };
}
const natural = z.int().positive();
const edit = z.object({
  lastEditDate: natural,
  dataLastEditDate: natural,
  schemaLastEditDate: natural,
});
const layerSchema = z.object({
  serviceItemId: z.literal(item),
  geometryType: z.literal("esriGeometryPoint"),
  capabilities: z.string().includes("Query").includes("Extract"),
  extent: z.object({ spatialReference: z.object({ wkid: z.literal(27700) }) }),
  maxRecordCount: natural,
  editingInfo: edit,
});
const objectIds = z.object({
  objectIdFieldName: z.literal("OBJECTID"),
  objectIds: z.array(natural).min(1),
});
const page = z.object({
  spatialReference: z.object({ wkid: z.literal(27700) }),
  features: z.array(z.unknown()),
});
async function council(get: (url: string) => Promise<string>, delay: number) {
  const json = async (url: string): Promise<unknown> => JSON.parse(await get(url));
  z.object({
    id: z.literal(item),
    access: z.literal("public"),
    url: z.literal(service),
    accessInformation: z.literal(credit),
    licenseInfo: z
      .string()
      .includes("Data is released under the terms of the Open Government Licence")
      .includes("/doc/open-government-licence/version/3/")
      .includes(credit),
  }).parse(await json(metadata.nottingham.url));
  z.object({ serviceItemId: z.literal(item) }).parse(await json(service + "?f=json"));
  const info = async () => layerSchema.parse(await json(layer + "?f=json"));
  const first = await info();
  const query = (args: string) => json(layer + "/query?where=1%3D1&" + args + "&f=json");
  const count = async () =>
    z.object({ count: natural }).parse(await query("returnCountOnly=true")).count;
  const ids = async () =>
    objectIds.parse(await query("returnIdsOnly=true")).objectIds.sort((a, b) => a - b);
  const total = await count(),
    keys = await ids();
  if (keys.length !== total || new Set(keys).size !== total)
    throw Error("Nottingham count disagrees with ID set");
  const features: MunicipalFeature[] = [];
  const step = Math.min(2000, first.maxRecordCount);
  for (let offset = 0; offset < total; offset += step) {
    if (delay) await pause(delay);
    const rows = page.parse(
      await query(
        `outFields=%2A&returnGeometry=true&orderByFields=OBJECTID+ASC&resultOffset=${offset}&resultRecordCount=${step}`,
      ),
    ).features;
    if (rows.length !== Math.min(total - offset, step)) throw Error("Incomplete Nottingham page");
    for (const row of rows) {
      const key = keys[features.length];
      if (key === undefined) throw Error("Unexpected Nottingham record");
      features.push(nottingham(row, key));
    }
  }
  if (
    JSON.stringify(keys) !== JSON.stringify(await ids()) ||
    total !== (await count()) ||
    JSON.stringify(first.editingInfo) !== JSON.stringify((await info()).editingInfo)
  )
    throw Error("Nottingham changed during acquisition");
  return features;
}

function hits(text: string) {
  const n = Number(/\b(?:numberOfFeatures|numberMatched)="(\d+)"/u.exec(text)?.[1]);
  if (!Number.isSafeInteger(n) || n < 1) throw Error("Missing WFS count");
  return n;
}
export type MunicipalRecord = Omit<MunicipalFeature, "geometry"> & {
  geometry: MunicipalFeature["geometry"] | null;
};
export function auditMunicipal(features: MunicipalRecord[]) {
  if (!features.length) throw Error("Empty inventory");
  const tags = new Map<string, number>(),
    ids = new Set<string>();
  const bbox: Bounds = [180, 90, -180, -90];
  for (const {
    properties: {
      atlas: { sourceId, tag },
    },
    geometry,
  } of features) {
    if (ids.has(sourceId)) throw Error("Duplicate source identity");
    ids.add(sourceId);
    if (tag !== null) tags.set(tag, (tags.get(tag) ?? 0) + 1);
    if (geometry === null) continue;
    const [x, y] = geometry.coordinates;
    bbox[0] = Math.min(bbox[0], x);
    bbox[1] = Math.min(bbox[1], y);
    bbox[2] = Math.max(bbox[2], x);
    bbox[3] = Math.max(bbox[3], y);
  }
  for (const {
    properties: { atlas },
  } of features) {
    if (atlas.tag !== null && (tags.get(atlas.tag) ?? 0) > 1)
      (atlas.qualityNotes ??= []).push(
        "Other records share this tag. Use the source ID within this release.",
      );
  }
  if (bbox[0] > bbox[2]) throw Error("No mapped positions");
  return bbox;
}

export async function acquire(id: Municipality, root: string, fetchBody = download, delay = 450) {
  const requests: (Omit<Download, "text"> & { url: string })[] = [];
  async function get(url: string) {
    const { text, sha256, charset, retrievedAt } = await fetchBody(url);
    requests.push({ url, sha256, charset, retrievedAt });
    return text;
  }
  const timestamp = () => z.iso.datetime().parse(requests.at(-1)?.retrievedAt);
  const year = () => Number(timestamp().slice(0, 4));
  let features: MunicipalFeature[], attribution: string;
  if (id === "nottingham") {
    features = await council(get, delay);
    attribution = `Nottingham City Council. Contains OS data © Crown copyright and database right ${year()}. Coordinates transformed and fields adapted by Tree Atlas.`;
  } else {
    const fi = id === "helsinki";
    if (fi) {
      const html = await get(metadata.helsinki.url);
      if (!html.includes(cc) || !html.includes("PuuAtlas of City of Helsinki"))
        throw Error("Check Helsinki attribution");
      attribution =
        "PuuAtlas of City of Helsinki. Coordinates transformed and fields adapted by Tree Atlas.";
    } else {
      z.object({
        success: z.literal(true),
        result: z.object({
          license_id: z.literal("CC-BY-4.0"),
          license_url: z.literal(cc),
          title: z.literal("Gadetræer"),
          organization: z.object({ title: z.literal("Københavns Kommune") }),
        }),
      }).parse(
        JSON.parse(await get("https://admin.opendata.dk/api/3/action/package_show?id=gadetraeer")),
      );
      attribution = "Københavns Kommune, Gadetræer. Fields selected and adapted by Tree Atlas.";
    }
    const countUrl =
      (fi ? hel : cph + "1.1.0&request=GetFeature&typeName=k101:gadetraer") + "&resultType=hits";
    const count = hits(await get(countUrl));
    const csv = await get(
      fi
        ? hel + "&outputFormat=csv&sortBy=id"
        : cph +
            "1.0.0&request=GetFeature&typeName=k101:gadetraer&outputFormat=csv&SRSNAME=EPSG:4326",
    );
    const retrievedYear = year();
    features = Array.from(records(csv), (row) =>
      fi ? helsinki(row, retrievedYear) : copenhagen(row, retrievedYear),
    );
    if (features.length !== count || hits(await get(countUrl)) !== count)
      throw Error("Inconsistent WFS count");
  }
  const bbox = auditMunicipal(features);
  const payload = JSON.stringify({ type: "FeatureCollection", features });
  const sha256 = createHash("sha256").update(payload).digest("hex");
  const file = `${id}-${sha256.slice(0, 16)}.json`;
  await mkdir(root, { recursive: true });
  await writeFile(resolve(root, file), payload);
  return {
    id,
    scope: "full",
    file,
    sha256,
    count: features.length,
    bbox,
    retrievedAt: timestamp(),
    ...metadata[id],
    attribution,
    requests,
  };
}
if (import.meta.main) {
  const root = resolve("data/raw");
  const sources = [];
  for (const id of ["nottingham", "copenhagen", "helsinki"] as const) {
    const source = await acquire(id, root);
    sources.push(source);
    console.log(`Retrieved ${id}: ${source.count} records`);
  }
  const temp = resolve(root, `municipal-${process.pid}.tmp`);
  await writeFile(temp, JSON.stringify({ sources }, null, 2), { flag: "wx" });
  await rename(temp, resolve(root, "municipal-provenance.json"));
}
