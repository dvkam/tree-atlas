import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { contains } from "../src/domain.ts";
import type { Bounds, DatasetId, Position, Tree } from "../src/domain.ts";
import { auditMunicipal } from "./download-municipal.ts";
import type { MunicipalRecord } from "./download-municipal.ts";
import type { MunicipalFeature } from "./municipal.ts";
import { sha256Bytes } from "./http-body.ts";

type Fields = Omit<Tree, "dataset" | "position" | "sourceId" | "idScope">;
export function point(
  area: Bounds,
  coordinates: Position,
  sourceId: string,
  fields: Partial<Fields>,
): MunicipalFeature {
  if (!contains(area, coordinates)) throw Error(`Unexpected coordinates for record ${sourceId}`);
  const atlas = atlasFields(sourceId, fields);
  return { type: "Feature", geometry: { type: "Point", coordinates }, properties: { atlas } };
}

export function atlasFields(
  sourceId: string,
  fields: Partial<Fields>,
): MunicipalFeature["properties"]["atlas"] {
  return {
    sourceId,
    idScope: "release",
    tag: null,
    scientificName: null,
    commonName: null,
    location: null,
    height: { kind: "unknown" },
    crown: { kind: "unknown" },
    circumference: { kind: "unknown" },
    plantingYear: null,
    plantingEstimated: false,
    age: null,
    observedAt: null,
    status: "unknown",
    ...fields,
  };
}

export const ccBy = "https://creativecommons.org/licenses/by/4.0/";
export type Source = {
  id: DatasetId;
  url: string;
  attribution: string;
  licence: string;
  licenceUrl: string;
  coverage: string;
  coordinateReferenceSystem: string;
  catalogue: {
    url: string;
    title: string;
    publisher: string;
    licenseId: string;
    licenseTitle: string;
    licenseUrl: string;
  };
  distribution: string;
  format: "GPKG" | "CSV";
  count?: (get: (url: string) => Promise<unknown>) => Promise<number>;
  /** Reviewed dictionary and licence files whose contents affect interpretation. */
  supportingFiles?: readonly { url: string; sha256: string }[];
  parse: (bytes: Uint8Array, date: string) => MunicipalRecord[];
};

function resource(source: Source, input: unknown) {
  const grant = source.catalogue;
  const { result } = z
    .object({
      success: z.literal(true),
      result: z.object({
        title: z.literal(grant.title),
        state: z.literal("active"),
        private: z.literal(false),
        isopen: z.literal(true),
        organization: z.object({ title: z.literal(grant.publisher) }),
        license_id: z.literal(grant.licenseId),
        license_title: z.literal(grant.licenseTitle),
        license_url: z.literal(grant.licenseUrl),
        resources: z.array(z.object({ url: z.string() }).passthrough()),
      }),
    })
    .parse(input);
  return z
    .object({
      format: z.literal(source.format),
      state: z.literal("active"),
      size: z.int().positive(),
      hash: source.format === "CSV" ? z.string().regex(/^[a-f0-9]{32}$/u) : z.string(),
      last_modified: z.string().min(1),
    })
    .parse(result.resources.find((item) => item.url === source.distribution));
}

export async function acquire(
  source: Source,
  root: string,
  request = (url: string) => fetch(url, { signal: AbortSignal.timeout(180000) }),
) {
  const requests: { url: string; sha256: string; retrievedAt: string; bytes: number }[] = [];
  async function get(url: string) {
    const response = await request(url);
    if (response.status !== 200) throw Error(`HTTP ${response.status} for ${url}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const retrievedAt = new Date().toISOString();
    requests.push({ url, sha256: sha256Bytes(bytes), retrievedAt, bytes: bytes.length });
    return bytes;
  }
  async function json(url: string): Promise<unknown> {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await get(url)));
  }
  const { catalogue, parse, count, ...info } = source;
  const asset = resource(source, await json(catalogue.url));
  for (const reference of source.supportingFiles ?? []) {
    if (sha256Bytes(await get(reference.url)) !== reference.sha256)
      throw Error(`Recheck supporting file for ${source.id}: ${reference.url}`);
  }
  const before = await count?.(json);
  const bytes = await get(source.distribution);
  const retrievedAt = z.iso.datetime().parse(requests.at(-1)?.retrievedAt);
  // CKAN advertises MD5 for these CSVs. Boston's catalogue size differs from the payload.
  // SHA-256 of every actual response is retained separately in the evidence.
  if (
    source.format === "CSV"
      ? createHash("md5").update(bytes).digest("hex") !== asset.hash
      : bytes.length !== asset.size
  )
    throw Error(`Distribution differs from catalogue for ${source.id}`);
  const features = parse(bytes, retrievedAt.slice(0, 10));
  if (count && (before !== features.length || (await count(json)) !== features.length))
    throw Error(`Inconsistent count for ${source.id}`);
  const bbox = auditMunicipal(features);
  const payload = JSON.stringify({ type: "FeatureCollection", features });
  const sha256 = createHash("sha256").update(payload).digest("hex");
  const file = `${source.id}-${sha256.slice(0, 16)}.json`;
  await mkdir(root, { recursive: true });
  await writeFile(resolve(root, file), payload);
  return {
    ...info,
    file,
    sha256,
    scope: "full",
    count: features.length,
    bbox,
    retrievedAt,
    resourceModified: asset.last_modified,
    requests,
  };
}
