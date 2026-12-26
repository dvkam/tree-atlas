import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { observedAtSchema, releaseSchema } from "../src/domain.ts";
import type { Dataset, Tree } from "../src/domain.ts";
import { indexDescriptorSchema } from "../src/index-format.ts";
import { mapCatalogSchema } from "../src/progressive-map.ts";
import { dimensions, measurementQuality } from "../src/measurement-quality.ts";
import { qualityCard } from "../src/quality-card.ts";
import type { QualityCard } from "../src/quality-card.ts";

function emptyBucket() {
  return { usable: 0, unknown: 0, suspect: 0 };
}
export function collector(dataset: Dataset) {
  const card: QualityCard = {
    release: dataset.release,
    sha256: dataset.sha256,
    records: 0,
    located: 0,
    species: 0,
    tag: 0,
    location: 0,
    observed: 0,
    invalidDates: 0,
    first: null,
    last: null,
    existing: 0,
    removed: 0,
    publisherOnly: 0,
    unknown: 0,
    height: emptyBucket(),
    crown: emptyBucket(),
    circumference: emptyBucket(),
  };
  const day = dataset.fetchedAt.slice(0, 10);
  return {
    add(trees: readonly Tree[]) {
      for (const tree of trees) {
        if (tree.dataset !== dataset.id) throw new Error("Unexpected inventory.");
        card.records++;
        if (tree.position !== null) card.located++;
        if (tree.scientificName !== null || tree.commonName !== null) card.species++;
        if (tree.location !== null) card.location++;
        if (tree.tag !== null) card.tag++;
        const date = tree.observedAt;
        if (date !== null) {
          if (date <= day && observedAtSchema.safeParse(date).success) {
            card.observed++;
            if (card.first === null || date < card.first) card.first = date;
            if (card.last === null || date > card.last) card.last = date;
          } else card.invalidDates++;
        }
        if (tree.status === "unknown" && tree.sourceStatus !== undefined) card.publisherOnly++;
        else card[tree.status]++;
        for (const key of dimensions) card[key][measurementQuality(key, tree[key])]++;
      }
    },
    finish: () => qualityCard(card, dataset),
  };
}
type Asset = { file: string; sha256: string };
async function verified(root: string, asset: Asset, compressed: boolean): Promise<unknown> {
  const bytes = await readFile(resolve(root, asset.file));
  if (createHash("sha256").update(bytes).digest("hex") !== asset.sha256)
    throw new Error("Checksum mismatch for " + asset.file);
  return JSON.parse((compressed ? gunzipSync(bytes) : bytes).toString("utf8"));
}

/**
 * Read one verified detail shard at a time, including single-file historical releases.
 * Check the associated search and map files too before accepting a release.
 */
export async function* publishedShards(root: string, dataset: Dataset) {
  const directory = `releases/${dataset.release}/`;
  async function checkAsset(asset: Asset) {
    if (!asset.file.startsWith(directory)) throw new Error("Unexpected asset path.");
    const hash = createHash("sha256");
    const file: AsyncIterable<Buffer> = createReadStream(resolve(root, asset.file));
    for await (const bytes of file) hash.update(bytes);
    if (hash.digest("hex") !== asset.sha256) throw new Error("Checksum mismatch for " + asset.file);
  }
  if (dataset.map) {
    if (dataset.map.file !== directory + "map.bin") throw new Error("Unexpected map path.");
    const map = mapCatalogSchema.parse(await verified(root, dataset.map, true));
    if (
      map.dataset !== dataset.id ||
      map.release !== dataset.release ||
      map.locatedCount !== dataset.locatedCount
    )
      throw new Error("Unexpected map catalogue.");
    for (const node of map.nodes) if (node.asset) await checkAsset(node.asset);
  }

  function rows(input: unknown, count: number) {
    const shard = releaseSchema.parse(input);
    if (
      shard.release !== dataset.release ||
      shard.dataset !== dataset.id ||
      shard.trees.length !== count
    )
      throw new Error("Unexpected detail shard.");
    return shard.trees;
  }
  const raw = await verified(root, dataset, false);
  const descriptor = indexDescriptorSchema.safeParse(raw);
  if (!descriptor.success) yield rows(raw, dataset.count);
  else {
    if (descriptor.data.release !== dataset.release || descriptor.data.dataset !== dataset.id)
      throw new Error("Unexpected descriptor.");
    for (const asset of [descriptor.data.index, descriptor.data.geometry]) {
      if (asset === undefined) continue;
      if (asset.count !== dataset.count) throw new Error("Unexpected inventory length.");
      await checkAsset(asset);
    }
    for (const detail of descriptor.data.details) {
      if (!detail.file.startsWith(directory)) throw new Error("Unexpected detail path.");
      yield rows(await verified(root, detail, true), detail.count);
    }
  }
}

export async function collectPublished(root: string, dataset: Dataset) {
  const card = collector(dataset);
  for await (const shard of publishedShards(root, dataset)) card.add(shard);
  return card.finish();
}
