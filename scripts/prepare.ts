import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { z } from "zod";
import {
  boundsSchema,
  contains,
  datasetIdSchema,
  datasetSchema,
  manifestSchema,
  preparedTreeSchema,
} from "../src/domain.ts";
import { loadSourceTrees } from "./source-loader.ts";
import { locationDefinition } from "../src/datasets.ts";
import { collector } from "./quality.ts";
import { qualityCard } from "../src/quality-card.ts";
import { packInventory } from "./pack.ts";
import {
  distanceToBoundsKm,
  legacyViewBounds,
  preparationEvidence,
  sourceSettings,
} from "./source-settings.ts";

const sourceSchema = z.looseObject({
  id: datasetIdSchema,
  file: z.string().regex(/^[a-z]+-[a-f0-9]+\.json$/u),
  sha256: z.string(),
  count: z.number().int().positive(),
  bbox: boundsSchema,
  retrievedAt: z.iso.datetime(),
  url: z.url(),
  licence: z.string(),
  licenceUrl: z.url(),
  attribution: z.string(),
  coverage: z.string(),
  scope: z.enum(["study", "full"]).optional(),
  communitySha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/u)
    .optional(),
});
const { values } = parseArgs({
  options: {
    append: { type: "string" },
    "reuse-unchanged": { type: "boolean" },
    "raw-root": { type: "string" },
  },
});
// The refresh job reads the original evidence but writes only in its isolated working directory.
const rawRoot = resolve(values["raw-root"] ?? "data/raw");
const output = resolve("public/data");
const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const additions = values.append;
if (additions !== undefined && values["reuse-unchanged"])
  throw Error("Choose append or reuse, not both");
let rawProvenance = await readFile(resolve(rawRoot, additions ?? "provenance.json"), "utf8");
const provenance = z
  .object({ sources: z.array(sourceSchema).min(1) })
  .parse(JSON.parse(rawProvenance));
if (new Set(provenance.sources.map((source) => source.id)).size !== provenance.sources.length)
  throw new Error("Missing or repeated dataset");
type Source = z.infer<typeof sourceSchema>;
/** Acquisition evidence plus any prepare-time settings that shaped this release. */
const evidenceFor = (source: Source) => ({ ...source, ...preparationEvidence(source.id) });
async function prepareSource(source: Source) {
  const evidence = evidenceFor(source);
  const imported = await loadSourceTrees(source.id, resolve(rawRoot, source.file), source.sha256);
  if (imported.length !== source.count) throw new Error(`Count mismatch: ${source.id}`);
  const retained = imported
    .filter((tree) => tree.position === null || contains(source.bbox, tree.position))
    .sort((a, b) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0));
  if (source.scope === "full" && retained.length !== imported.length)
    throw new Error("Full inventory must not discard records outside its declared bounds");
  // The opening view is a camera hint; `bounds` keeps every published position. Positions far
  // outside the view stay published and searchable, with a note and a report row.
  const settings = sourceSettings[source.id];
  const view = settings?.view;
  const viewBounds = view?.bounds ?? legacyViewBounds[source.id];
  if (
    viewBounds !== undefined &&
    (viewBounds[0] >= source.bbox[2] ||
      viewBounds[2] <= source.bbox[0] ||
      viewBounds[1] >= source.bbox[3] ||
      viewBounds[3] <= source.bbox[1])
  )
    throw new Error(`Opening view does not overlap the source extent: ${source.id}`);
  const limit = settings?.outlierDistanceKm;
  const viewOutliers: { sourceId: string; position: [number, number]; distanceKm: number }[] = [];
  const retrievedDate = source.retrievedAt.slice(0, 10);
  const trees = retained.map((tree) => {
    if (tree.observedAt !== null && tree.observedAt > retrievedDate)
      throw new Error(
        `Observation after retrieval: ${source.id}:${tree.sourceId} (${tree.observedAt} > ${retrievedDate})`,
      );
    if (view === undefined || limit === undefined || tree.position === null) return tree;
    const distanceKm = Math.round(distanceToBoundsKm(view.bounds, tree.position) * 10) / 10;
    if (distanceKm <= limit) return tree;
    viewOutliers.push({ sourceId: tree.sourceId, position: tree.position, distanceKm });
    return preparedTreeSchema.parse({
      ...tree,
      qualityNotes: [
        ...(tree.qualityNotes ?? []),
        `Source position lies ${distanceKm} km outside the opening view of this inventory (more than ${limit} km). It is published unchanged and included in the full extent; the location may be wrong in the source.`,
      ],
    });
  });
  // Immutable identity includes the evidence and metadata, not only tree rows.
  const identity = createHash("sha256").update(
    JSON.stringify({ normalizationVersion: 2, storageVersion: 6, source: evidence }),
  );
  for (const tree of trees) identity.update(JSON.stringify(tree));
  const release = `${source.id}-${identity.digest("hex").slice(0, 16)}`;
  const { bytes, files, descriptor, map } = packInventory(source.id, release, trees);
  const { city, country } = locationDefinition(source.id);
  const [w, s, e, n] = source.bbox;
  const dataset = datasetSchema.parse({
    id: source.id,
    city,
    country,
    center: [(w + e) / 2, (s + n) / 2],
    bounds: source.bbox,
    ...(viewBounds === undefined ? {} : { viewBounds }),
    release,
    file: `releases/${release}/${source.id}.json`,
    sha256: hash(bytes),
    map,
    count: trees.length,
    locatedCount: trees.filter((tree) => tree.position !== null).length,
    fetchedAt: source.retrievedAt,
    sourceUrl: source.url,
    ...(source.communitySha256 ? { communitySha256: source.communitySha256 } : {}),
    license: source.licence,
    licenseUrl: source.licenceUrl,
    attribution: source.attribution,
    coverage: source.coverage,
    scope: source.scope ?? "study",
  });
  const quality = collector(dataset);
  quality.add(trees);
  return {
    dataset,
    card: quality.finish(),
    bytes,
    files,
    sourceProvenance: JSON.stringify(evidence),
    report: {
      dataset: source.id,
      release,
      downloaded: imported.length,
      published: trees.length,
      excludedByCoverage: imported.length - trees.length,
      rejected: 0,
      unlocated: trees.filter((tree) => tree.position === null).length,
      status: Object.fromEntries(
        ["existing", "removed", "unknown"].map((status) => [
          status,
          trees.filter((tree) => tree.status === status).length,
        ]),
      ),
      ...(trees.some((tree) => tree.sourceStatus !== undefined)
        ? {
            sourceStatus: trees.reduce<Record<string, Record<string, number>>>((counts, tree) => {
              const key = tree.sourceStatus ?? "(none)";
              const byStatus = (counts[key] ??= {});
              byStatus[tree.status] = (byStatus[tree.status] ?? 0) + 1;
              return counts;
            }, {}),
          }
        : {}),
      unknownObservationDates: trees.filter(
        (tree) =>
          tree.observedAt === null &&
          tree.qualityNotes?.some((note) => note.startsWith("Source observation date")) === true,
      ).length,
      ...(view === undefined
        ? {}
        : {
            view: {
              ...view,
              located: trees.filter((tree) => tree.position !== null).length,
              locatedInside: trees.filter(
                (tree) => tree.position !== null && contains(view.bounds, tree.position),
              ).length,
            },
            viewOutliers,
          }),
      rawSha256: source.sha256,
      indexBytes: files.find((f) => f.name === "text.bin" || f.name === "index.bin")?.bytes.length,
      geometryBytes: files.find((f) => f.name === "geometry.bin")?.bytes.length,
      detailShardCount: descriptor.details.length,
      compressedBytes: files.reduce((sum, f) => sum + f.bytes.length, 0),
      qualityWarningCount: trees.filter((tree) => tree.qualityNotes !== undefined).length,
      qualityWarnings: trees
        .filter((tree) => tree.qualityNotes !== undefined)
        .slice(0, 1000)
        .map((tree) => ({ sourceId: tree.sourceId, notes: tree.qualityNotes })),
      identityConflicts: imported
        .filter((tree) => tree.dataset === "geneva" && tree.sourceId.includes(":object:"))
        .map((tree) => ({
          sourceId: tree.sourceId,
          reason:
            "Repeated ID_ARBRE in the source; this row uses a release-scoped object-qualified identity.",
        })),
    },
  };
}
const qualityDirectory = resolve(output, "quality-v1");
await mkdir(qualityDirectory, { recursive: true });
async function writeImmutable(path: string, content: string | Buffer) {
  try {
    await writeFile(path, content, { flag: "wx" });
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "EEXIST") throw error;
    if (!(await readFile(path)).equals(Buffer.from(content)))
      throw new Error("Immutable release collision", { cause: error });
  }
}
// Immutable files are written before the small manifest pointer is replaced.
// Retain only dataset metadata between sources, not compressed inventories.
const datasets = [];
let previous = null;
if (values["reuse-unchanged"] || additions !== undefined) {
  try {
    previous = manifestSchema.parse(
      JSON.parse(await readFile(resolve(output, "manifest.json"), "utf8")),
    );
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") throw error;
  }
}
// Append verifies the active catalogue against its published evidence. No unpublished
// source file is trusted for an existing release. Normal refresh still hashes every raw file.
if (additions !== undefined) {
  if (previous === null) throw Error("Append needs a published catalogue");
  const raw = await readFile(resolve(output, previous.provenance), "utf8");
  if (previous.provenance !== `provenance/${hash(raw)}.json`)
    throw Error("Published provenance checksum mismatch");
  const base = z
    .looseObject({
      sources: z.array(sourceSchema),
      blocked: z.array(z.looseObject({ id: datasetIdSchema })).optional(),
    })
    .parse(JSON.parse(raw));
  const ids = new Set(previous.datasets.map((d) => d.id));
  if (
    ids.size !== previous.datasets.length ||
    base.sources.length !== ids.size ||
    base.sources.some((source, index) => source.id !== previous.datasets[index]?.id)
  )
    throw Error("Published sources disagree with manifest");
  for (const entry of base.blocked ?? []) ids.add(entry.id);
  if (provenance.sources.some((source) => ids.has(source.id)))
    throw Error("Append cannot replace a published or blocked inventory");
  // Large historical request lists already live in immutable per-release evidence. Point
  // directly there and verify the full file on every subsequent append (no pointer chains).
  const archived = [];
  for (const [index, entry] of base.sources.entries()) {
    const dataset = previous.datasets[index];
    if (!dataset) throw Error("Missing published dataset");
    const path = `releases/${dataset.release}/provenance.json`;
    const bytes = await readFile(resolve(output, path));
    const { requests, requestsFile, ...fields } = entry;
    const link = { file: path, sha256: hash(bytes) };
    if (requestsFile !== undefined) {
      if (requests !== undefined || !isDeepStrictEqual(requestsFile, link))
        throw Error("Published request reference mismatch");
      const original = sourceSchema.parse(JSON.parse(bytes.toString("utf8")));
      if (!Array.isArray(original["requests"])) throw Error("Missing archived request list");
      entry["requests"] = original["requests"];
      delete entry["requestsFile"];
    }
    const list = entry["requests"];
    archived.push(
      Array.isArray(list) && JSON.stringify(list).length > 4096
        ? { ...fields, requestsFile: link }
        : entry,
    );
  }
  const combined = [...archived, ...provenance.sources];
  provenance.sources.unshift(...base.sources);
  rawProvenance = JSON.stringify(
    { ...base, acquiredAt: new Date().toISOString(), sources: combined },
    null,
    2,
  );
}
for (const source of provenance.sources) {
  const existing = previous?.datasets.find((dataset) => dataset.id === source.id);
  if (existing !== undefined) {
    const directory = resolve(output, "releases", existing.release);
    const evidence: unknown = JSON.parse(
      await readFile(resolve(directory, "provenance.json"), "utf8"),
    );
    if (isDeepStrictEqual(evidence, evidenceFor(source))) {
      if (
        source.communitySha256 &&
        (existing.communitySha256 !== source.communitySha256 ||
          hash(await readFile(resolve(directory, "community.json"))) !== source.communitySha256)
      )
        throw Error("Missing or damaged community database");
      const descriptorBytes = await readFile(resolve(output, existing.file));
      if (
        hash(descriptorBytes) !== existing.sha256 ||
        (await readFile(resolve(directory, "dataset.json"), "utf8")) !== JSON.stringify(existing)
      )
        throw new Error("Immutable release collision");
      const descriptor = z
        .object({
          version: z.number().int(),
          index: z.object({ encoding: z.string().optional() }).optional(),
        })
        .parse(JSON.parse(descriptorBytes.toString("utf8")));
      if (source.id !== "london" || descriptor.index?.encoding === "text-columns-v1") {
        if (additions === undefined) {
          const digest = createHash("sha256");
          const raw: AsyncIterable<Buffer> = createReadStream(resolve(rawRoot, source.file));
          for await (const bytes of raw) digest.update(bytes);
          if (digest.digest("hex") !== source.sha256)
            throw new Error(`Raw checksum mismatch: ${source.id}`);
        }
        qualityCard(
          JSON.parse(await readFile(resolve(qualityDirectory, existing.release + ".json"), "utf8")),
          existing,
        );
        datasets.push(existing);
        continue;
      }
    }
  }
  if (additions !== undefined && existing !== undefined)
    throw Error(`Append cannot re-prepare ${source.id}`);
  const { dataset, bytes, report, sourceProvenance, files, card } = await prepareSource(source);
  const dir = resolve(output, "releases", dataset.release);
  await mkdir(dir, { recursive: true });
  if (source.communitySha256) {
    const database = await readFile(resolve(rawRoot, source.id + "-community.json"));
    if (hash(database) !== source.communitySha256)
      throw Error("Community database checksum mismatch");
    await writeImmutable(resolve(dir, "community.json"), database);
  }
  for (const file of files) await writeImmutable(resolve(dir, file.name), file.bytes);
  for (const [name, content] of [
    [`${dataset.id}.json`, bytes],
    ["dataset.json", JSON.stringify(dataset)],
    ["report.json", JSON.stringify(report)],
    ["provenance.json", sourceProvenance],
  ]) {
    if (name === undefined || content === undefined) throw new Error("Missing release asset");
    const path = resolve(dir, name);
    await writeImmutable(path, content);
  }
  await writeImmutable(
    resolve(qualityDirectory, dataset.release + ".json"),
    JSON.stringify(card) + "\n",
  );
  datasets.push(dataset);
  process.stdout.write(`Prepared ${dataset.city}: ${dataset.count} records\n`);
}
const provenancePath = `provenance/${hash(rawProvenance)}.json`;
const manifest = manifestSchema.parse({
  version: 1,
  publishedAt: new Date().toISOString(),
  provenance: provenancePath,
  datasets,
});
await mkdir(resolve(output, "provenance"), { recursive: true });
await writeImmutable(resolve(output, provenancePath), rawProvenance);
const staging = resolve(output, "manifest-staging");
await mkdir(staging, { recursive: true });
const nextManifest = resolve(staging, `${process.pid}.json`);
try {
  await writeFile(nextManifest, JSON.stringify(manifest, null, 2), { flag: "wx" });
  // Windows file watchers can briefly hold a reader without delete sharing.
  // Retry the atomic replacement; never delete the live pointer as a workaround.
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(nextManifest, resolve(output, "manifest.json"));
      break;
    } catch (error) {
      if (
        attempt >= 5 ||
        !(error instanceof Error) ||
        !("code" in error) ||
        !["EPERM", "EBUSY", "EACCES"].includes(String(error.code))
      )
        throw error;
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 100 * 2 ** attempt));
    }
  }
} finally {
  await rm(nextManifest, { force: true });
}
process.stdout.write(
  `Published ${datasets.map((dataset) => `${dataset.city}: ${dataset.count}`).join(", ")}\n`,
);
