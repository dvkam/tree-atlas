import { createHash } from "node:crypto";
import { mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { z } from "zod";
import type { Bounds, DatasetId, Tree } from "../src/domain.ts";
import { readBody } from "./http-body.ts";

export type Metadata = {
  id: DatasetId;
  url: string;
  attribution: string;
  licence: string;
  licenceUrl: string;
  coverage: string;
  coordinateReferenceSystem: string;
};

export function blankRecord(sourceId: string): Omit<Tree, "dataset"> {
  return {
    sourceId,
    idScope: "release",
    position: null,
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
  };
}

export type SocrataInventory = {
  metadata: Metadata;
  view: string;
  key: string;
  /** Socrata sorts text IDs lexicographically, including numeric-looking strings. */
  textKey?: boolean;
  positionField?: string;
  /** A non-null placeholder in a text coordinate field that must stay unlocated. */
  positionSentinel?: string;
  allowUnlocated?: boolean;
  fields: string;
  checkTerms?: (get: (url: string) => Promise<string>) => Promise<void>;
  validateView: (view: unknown) => void;
  parse: (row: unknown, asOf: string) => Omit<Tree, "dataset">;
};

async function download(url: string) {
  const request = () => fetch(url, { signal: AbortSignal.timeout(180000) });
  let response = await request();
  // Read-only Socrata queries can receive HTTP 425 (Too Early) on a fresh connection.
  if (response.status === 425) {
    await response.body?.cancel();
    await pause(2000);
    response = await request();
  }
  if (response.status !== 200) throw Error(`HTTP ${response.status} for ${url}`);
  const body = await readBody(response);
  return { ...body, retrievedAt: new Date().toISOString() };
}

const positive = z
  .string()
  .regex(/^[1-9]\d*$/u)
  .transform(Number)
  .pipe(z.int().positive());
const revision = z.object({
  rowsUpdatedAt: z.int().positive(),
  viewLastModified: z.int().positive(),
});

/** Stream one sorted page at a time. Never publish evidence for an interrupted or moving view. */
export async function acquireInventory(
  source: SocrataInventory,
  root: string,
  fetchBody = download,
) {
  const { metadata, view, key, fields } = source;
  const { id } = metadata;
  const requests: { url: string; sha256: string; charset: string; retrievedAt: string }[] = [];
  async function get(url: string) {
    const { text, sha256, charset, retrievedAt } = await fetchBody(url);
    requests.push({ url, sha256, charset, retrievedAt });
    return text;
  }
  const timestamp = () => z.iso.datetime().parse(requests.at(-1)?.retrievedAt);
  const base = new URL(metadata.url).origin;
  const resource = base + "/resource/" + view + ".json?";
  const json = async (url: string): Promise<unknown> => JSON.parse(await get(url));
  const readRevision = async (suffix = "") => {
    const info = await json(base + "/api/views/" + view + ".json" + suffix);
    source.validateView(info);
    return revision.parse(info);
  };
  const geometryField = source.positionField ?? "location";
  let positionCount = `count(${geometryField})`;
  if (source.positionSentinel !== undefined) {
    // SoQL case() yields null for the placeholder, keeping the row in count(*).
    const value = encodeURIComponent(source.positionSentinel.replaceAll("'", "''"));
    const located = `case(${geometryField}!='${value}',${geometryField})`;
    positionCount = `count(${located})%20as%20count_${geometryField}`;
  }
  const countRows = async (suffix = "") => {
    const result = await json(
      resource + `$select=count(*),count(distinct%20${key}),${positionCount}` + suffix,
    );
    const [stats] = z.tuple([z.record(z.string(), positive)]).parse(result);
    const count = stats["count"];
    const positions = stats["count_" + geometryField];
    if (!count || count !== stats["count_distinct_" + (key === ":id" ? "id" : key)])
      throw Error("Incomplete or repeated IDs");
    if (!positions || positions > count || (!source.allowUnlocated && positions !== count))
      throw Error("Unexpected position count");
    return { count, positions };
  };
  await source.checkTerms?.(get);
  const initial = await readRevision();
  const { count: total, positions } = await countRows();
  const asOf = timestamp().slice(0, 10);
  const bbox: Bounds = [180, 90, -180, -90];
  const hash = createHash("sha256");
  // Socrata orders system :id values by an internal identifier. Their encoded strings
  // have no public sort order, so reconcile the full set with the distinct count.
  const rowIds = key === ":id" ? new Set<string>() : null;
  let previous: string | number | undefined;
  let located = 0;
  await mkdir(root, { recursive: true });
  const temp = resolve(root, `${id}-${process.pid}.tmp`);
  const fileHandle = await open(temp, "wx");
  try {
    async function append(data: string) {
      hash.update(data);
      await fileHandle.writeFile(data);
    }
    await append('{"type":"FeatureCollection","features":[');
    const limit = 25000;
    for (let offset = 0; offset < total; offset += limit) {
      const url = resource + `$select=${fields}&$order=${key}&$limit=${limit}&$offset=${offset}`;
      const rows = z.array(z.unknown()).parse(await json(url));
      if (rows.length !== Math.min(limit, total - offset)) throw Error(`Incomplete ${id} page`);
      const features = rows.map((row) => {
        const { position, ...atlas } = source.parse(row, asOf);
        if (rowIds) {
          if (!atlas.sourceId || rowIds.has(atlas.sourceId)) throw Error(`Duplicate ${id} row ID`);
          rowIds.add(atlas.sourceId);
        } else {
          const current = source.textKey ? atlas.sourceId : positive.parse(atlas.sourceId);
          if (!current || (previous !== undefined && current <= previous))
            throw Error(`Unordered or duplicate ${id} ID`);
          previous = current;
        }
        if (position) {
          const [x, y] = position;
          bbox[0] = Math.min(bbox[0], x);
          bbox[1] = Math.min(bbox[1], y);
          bbox[2] = Math.max(bbox[2], x);
          bbox[3] = Math.max(bbox[3], y);
          located++;
        }
        const geometry = position && { type: "Point", coordinates: position };
        return JSON.stringify({ type: "Feature", geometry, properties: { atlas } });
      });
      await append((offset ? "," : "") + features.join(","));
    }
    await append("]}");
    await fileHandle.close();
    const final = await countRows("&$limit=1");
    if (
      (rowIds !== null && rowIds.size !== total) ||
      positions !== located ||
      positions !== final.positions ||
      total !== final.count ||
      JSON.stringify(initial) !== JSON.stringify(await readRevision("?metadata=true"))
    )
      throw Error(`Inconsistent geometry or changed ${id} view`);
    const sha256 = hash.digest("hex");
    const file = id + "-" + sha256.slice(0, 16) + ".json";
    await rename(temp, resolve(root, file));
    const evidence = {
      ...metadata,
      scope: "full",
      file,
      sha256,
      count: total,
      bbox,
      retrievedAt: timestamp(),
      revision: initial,
      requests,
    };
    await writeFile(temp, JSON.stringify({ sources: [evidence] }, null, 2), { flag: "wx" });
    await rename(temp, resolve(root, id + "-provenance.json"));
    return evidence;
  } finally {
    await fileHandle.close();
    await rm(temp, { force: true });
  }
}
