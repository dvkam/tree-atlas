import { createHash } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { z } from "zod";
import { contains } from "../src/domain.ts";
import type { Position } from "../src/domain.ts";
import { readBody } from "./http-body.ts";
import { auditMunicipal } from "./download-municipal.ts";
import type { MunicipalFeature } from "./municipal.ts";

const item = "90ca65f15f8242cb9467d1dd85afb327";
const rights = "799d631faeae4703949b0061cef7a611";
const items = "https://www.arcgis.com/sharing/rest/content/items/";
const terms = "https://egis-lacounty.hub.arcgis.com/pages/terms-of-use";
const service =
  "https://services.arcgis.com/RmCCgQtiZLDCtblq/arcgis/rest/services/Public_Works_Road_Maintenance_Division_Tree_Inventory_(Public_View)/FeatureServer";
const layer = service + "/0";
const metadata = {
  id: "lacounty",
  scope: "full",
  url: "https://www.arcgis.com/home/item.html?id=" + item,
  licence: "County of Los Angeles Enterprise GIS Terms of Use",
  licenceUrl: terms,
  attribution:
    "County of Los Angeles, Department of Public Works. Road Maintenance Division Tree Inventory (Public View), Enterprise GIS Repository. Fields selected and adapted by Tree Atlas.",
  coverage:
    "Unincorporated Los Angeles County only. Excludes the City of Los Angeles. Roadside and median records include vacant planting sites. Active is an inventory status. Survey accuracy, inspection dates and measurement units are unspecified.",
  coordinateReferenceSystem:
    "NAD83 (EPSG:4269) returned by the service as WGS84 longitude then latitude (outSR=4326).",
};
const natural = z.int().positive();
const label = z.string().trim().nullable();
const rowSchema = z.object({
  attributes: z.object({
    OBJECTID: natural,
    CW_ASSETID: z.string().trim().min(1),
    Status: z.enum(["Active", "Vacant"]),
    COMMON_editable: label,
    SCIENTIFIC_NAME: label,
    PROPSTREET: label,
    COMMUNITY: label,
  }),
  geometry: z.object({ x: z.number(), y: z.number() }),
});
const site = /^(?:Vacant(?: Planting Site)?|Stump(?: with no planting plan)?)$/iu;
const placeholder = /^(?:Other Tree|Unidentifiable Tree|Unknown Species)$/iu;

export function parkway(row: unknown, expectedId: number): MunicipalFeature {
  const { attributes: r, geometry: g } = rowSchema.parse(row);
  const coordinates: Position = [g.x, g.y];
  if (r.OBJECTID !== expectedId || !contains([-119, 33.65, -117.6, 34.9], coordinates))
    throw Error(`Invalid Los Angeles County point or ID: ${expectedId}`);
  const common = r.COMMON_editable || null;
  const scientific = r.SCIENTIFIC_NAME || null;
  const siteLabel = site.test(common ?? "") || site.test(scientific ?? "");
  const vacant = r.Status === "Vacant";
  const notes: string[] = [];
  // The inventory can have planned or historical names on vacancies and an active asset on a stump.
  if (
    (siteLabel && !vacant) ||
    (vacant && [common, scientific].some((name) => name && !site.test(name)))
  ) {
    notes.push(
      `Species unconfirmed. Publisher status “${r.Status}”, common label “${common ?? "—"}”, scientific label “${scientific ?? "—"}”.`,
    );
  }
  function speciesLabel(value: string | null) {
    return vacant || siteLabel || placeholder.test(value ?? "") ? null : value;
  }
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates },
    properties: {
      atlas: {
        sourceId: String(r.OBJECTID),
        idScope: "release",
        tag: r.CW_ASSETID,
        commonName: speciesLabel(common),
        scientificName: speciesLabel(scientific),
        location: [r.PROPSTREET, r.COMMUNITY].filter(Boolean).join(" · ") || null,
        height: { kind: "unknown" },
        crown: { kind: "unknown" },
        circumference: { kind: "unknown" },
        plantingYear: null,
        plantingEstimated: false,
        age: null,
        observedAt: null,
        status: "unknown",
        sourceStatus: r.Status,
        ...(notes.length ? { qualityNotes: notes } : {}),
      },
    },
  };
}

const infoSchema = z.object({
  serviceItemId: z.literal(item),
  id: z.literal(0),
  objectIdField: z.literal("OBJECTID"),
  geometryType: z.literal("esriGeometryPoint"),
  capabilities: z.string().includes("Query").includes("Extract"),
  extent: z.object({ spatialReference: z.object({ wkid: z.literal(4269) }) }),
  maxRecordCount: natural,
  editingInfo: z.object({
    lastEditDate: natural,
    dataLastEditDate: natural,
    schemaLastEditDate: natural,
  }),
});
const pageSchema = z.object({
  objectIdFieldName: z.literal("OBJECTID"),
  spatialReference: z.object({ wkid: z.literal(4326) }),
  geometryType: z.literal("esriGeometryPoint"),
  features: z.array(z.unknown()),
});

async function download(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(180000) });
  if (!res.ok) throw Error(`HTTP ${res.status} for ${url}`);
  const body = await readBody(res);
  return { ...body, retrievedAt: new Date().toISOString() };
}

export async function acquireCounty(root: string, fetchBody = download, delay = 220) {
  const requests: { url: string; sha256: string; charset: string; retrievedAt: string }[] = [];
  async function get(url: string) {
    const { sha256, charset, text, retrievedAt } = await fetchBody(url);
    requests.push({ url, sha256, charset, retrievedAt });
    return text;
  }
  const json = async (url: string): Promise<unknown> => JSON.parse(await get(url));
  z.object({
    id: z.literal(item),
    orgId: z.literal("RmCCgQtiZLDCtblq"),
    access: z.literal("public"),
    url: z.literal(service),
    licenseInfo: z.string().includes(terms),
    description: z.string().includes("UNINCORPORATED areas of Los Angeles County"),
  }).parse(await json(items + item + "?f=json"));
  if (
    !decodeURIComponent(await get(terms)).includes(
      `"id":"${rights}","title":"Terms of Use","slug":"terms-of-use"`,
    )
  )
    throw Error("Review County terms page");
  const licence = await get(items + rights + "/data?f=json");
  if (
    !licence.includes("you are granted a license to copy, publish, distribute") ||
    !licence.includes(
      "to adapt the Data and to exploit the Data for commercial and/or personal use",
    )
  )
    throw Error("Review County reuse terms");
  z.object({ serviceItemId: z.literal(item) }).parse(await json(service + "?f=json"));
  const info = async (fmt: string) => infoSchema.parse(await json(layer + "?f=" + fmt));
  const query = (args: string, fmt: string) =>
    json(layer + "/query?where=1%3D1&" + args + "&f=" + fmt);
  const count = async (fmt: string) =>
    z.object({ count: natural }).parse(await query("returnCountOnly=true", fmt)).count;
  const ids = async (fmt: string) =>
    z
      .object({
        objectIdFieldName: z.literal("OBJECTID"),
        objectIds: z.array(natural),
      })
      .parse(await query("returnIdsOnly=true", fmt))
      .objectIds.sort((a, b) => a - b);
  const first = await info("json"),
    total = await count("json"),
    keys = await ids("json");
  if (keys.length !== total || new Set(keys).size !== total)
    throw Error("County count or ID mismatch");
  const features: MunicipalFeature[] = [];
  const step = Math.min(2000, first.maxRecordCount);
  for (let offset = 0; offset < total; offset += step) {
    if (delay) await pause(delay);
    const page = pageSchema.parse(
      await query(
        "outFields=OBJECTID,Status,COMMON_editable,SCIENTIFIC_NAME,COMMUNITY,PROPSTREET,CW_ASSETID" +
          `&returnGeometry=true&outSR=4326&orderByFields=OBJECTID+ASC&resultOffset=${offset}&resultRecordCount=${step}`,
        "json",
      ),
    );
    if (page.features.length !== Math.min(total - offset, step))
      throw Error("Incomplete County page");
    for (const row of page.features) {
      const key = keys[features.length];
      if (key === undefined) throw Error("Unexpected County row");
      features.push(parkway(row, key));
    }
  }
  if (
    JSON.stringify(keys) !== JSON.stringify(await ids("pjson")) ||
    total !== (await count("pjson")) ||
    JSON.stringify(first.editingInfo) !== JSON.stringify((await info("pjson")).editingInfo)
  )
    throw Error("County view changed during acquisition");
  const bbox = auditMunicipal(features);
  const payload = JSON.stringify({ type: "FeatureCollection", features });
  const sha256 = createHash("sha256").update(payload).digest("hex");
  const file = "lacounty-" + sha256.slice(0, 16) + ".json";
  const evidence = {
    ...metadata,
    file,
    sha256,
    count: features.length,
    bbox,
    retrievedAt: z.iso.datetime().parse(requests.at(-1)?.retrievedAt),
    editingInfo: first.editingInfo,
    requests,
  };
  await mkdir(root, { recursive: true });
  await writeFile(resolve(root, file), payload);
  const temp = resolve(root, `lacounty-${process.pid}.tmp`);
  await writeFile(temp, JSON.stringify({ sources: [evidence] }, null, 2), { flag: "wx" });
  await rename(temp, resolve(root, "lacounty-provenance.json"));
  return evidence;
}
if (import.meta.main) {
  const evidence = await acquireCounty("data/raw");
  console.log(`Retrieved Los Angeles County: ${evidence.count} records`);
}
