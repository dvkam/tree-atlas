import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { datasetIdSchema, manifestSchema } from "../src/domain.ts";
import type { DatasetId } from "../src/domain.ts";
import { qualityCard } from "../src/quality-card.ts";
import { collector, publishedShards } from "./quality.ts";
import { dataBudget } from "./data-budget.ts";

const acquisitionSchema = z.object({
  sources: z.array(
    z.object({
      id: datasetIdSchema,
      sha256: z.string().regex(/^[a-f0-9]{64}$/u),
      count: z.int().positive(),
      retrievedAt: z.iso.datetime(),
      sourceUpdatedAt: z.string().nullish(),
      identity: z.string().optional(),
      scope: z.enum(["study", "full"]).default("study"),
      upstreamCount: z.int().nonnegative().optional(),
      excludedCamden: z.int().positive().optional(),
      contributors: z.record(z.string(), z.int().nonnegative()).optional(),
    }),
  ),
  blocked: z
    .array(
      z.object({
        id: datasetIdSchema,
        reason: z.string().trim().min(1),
        url: z.url({ protocol: /^https$/u }),
      }),
    )
    .default([]),
});

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

export function acquisition(bytes: Buffer) {
  const { sources, blocked } = acquisitionSchema.parse(JSON.parse(bytes.toString("utf8")));
  const ids = [...sources, ...blocked].map((row) => row.id);
  if (new Set(ids).size !== ids.length) throw new Error("Duplicate source or blocker.");
  const byId = new Map(sources.map((source) => [source.id, source]));
  const london = byId.get("london");
  if (
    london &&
    (!byId.has("camden") ||
      london.excludedCamden === undefined ||
      london.contributors?.["LB Camden"] !== london.excludedCamden ||
      Object.values(london.contributors).reduce((total, count) => total + count, 0) !==
        london.upstreamCount ||
      london.count + london.excludedCamden !== london.upstreamCount)
  )
    throw new Error("London must exclude the LB Camden contributor and keep Camden separate.");
  return { sources: byId, blocked, provenance: `provenance/${digest(bytes)}.json` };
}

export async function catalogue(root: string, manifestPath = resolve(root, "manifest.json")) {
  const bytes = await readFile(manifestPath);
  const manifest = manifestSchema.parse(JSON.parse(bytes.toString("utf8")));
  const evidence = acquisition(await readFile(resolve(root, manifest.provenance)));
  if (manifest.provenance !== evidence.provenance) throw new Error("Provenance checksum mismatch.");
  const datasets = new Map(manifest.datasets.map((dataset) => [dataset.id, dataset]));
  if (datasets.size !== manifest.datasets.length || datasets.size !== evidence.sources.size)
    throw new Error("Manifest and acquisition inventory sets disagree.");
  for (const dataset of datasets.values()) {
    const source = evidence.sources.get(dataset.id);
    if (
      !source ||
      source.retrievedAt !== dataset.fetchedAt ||
      source.scope !== (dataset.scope ?? "study") ||
      (dataset.scope === "full" && source.count !== dataset.count) ||
      dataset.file !== `releases/${dataset.release}/${dataset.id}.json`
    )
      throw new Error(`Evidence does not match ${dataset.id}.`);
  }
  return { root, sha256: digest(bytes), datasets, evidence };
}

type Catalogue = Awaited<ReturnType<typeof catalogue>>;

/** Monthly refreshes keep the same roster. A newly blocked source cannot silently vanish. */
export function requireComplete(previous: Catalogue, next: ReturnType<typeof acquisition>) {
  for (const [id, dataset] of previous.datasets) {
    const source = next.sources.get(id);
    if (!source) {
      const problem = next.blocked.find((item) => item.id === id);
      throw new Error(
        `Missing monthly inventory ${id}: ${problem?.reason ?? "no acquisition evidence"}`,
      );
    }
    if (
      source.scope !== (dataset.scope ?? "study") ||
      Date.parse(source.retrievedAt) < Date.parse(dataset.fetchedAt)
    )
      throw new Error(`Scope changed or retrieval moved backwards for ${id}.`);
  }
  const blocked = new Set(next.blocked.map((entry) => entry.id));
  if (
    next.sources.size !== previous.datasets.size ||
    blocked.size !== previous.evidence.blocked.length ||
    previous.evidence.blocked.some((entry) => !blocked.has(entry.id))
  )
    throw new Error("Review catalogue additions or blocker changes separately.");
}

async function snapshot(catalog: Catalogue, id: DatasetId) {
  const source = catalog.evidence.sources.get(id);
  const dataset = catalog.datasets.get(id);
  if (!source || !dataset) throw new Error("Missing source " + id);
  const card = qualityCard(
    JSON.parse(
      await readFile(resolve(catalog.root, "quality-v1", dataset.release + ".json"), "utf8"),
    ),
    dataset,
  );
  const summary = {
    release: dataset.release,
    rawSha256: source.sha256,
    retrievedAt: dataset.fetchedAt,
    sourceUpdatedAt: source.sourceUpdatedAt ?? null,
    identity: source.identity ?? null,
    scope: source.scope,
    acquired: source.count,
    coverage: dataset.coverage,
    unlocated: card.records - card.located,
    bounds: dataset.bounds,
    upstreamCount: source.upstreamCount ?? null,
    excludedCamden: source.excludedCamden,
    card,
  };
  return { root: catalog.root, dataset, summary };
}

type Snapshot = Awaited<ReturnType<typeof snapshot>>;

/** A temporary SQLite file bounds heap use even when every record has a stable ID. */
async function compareRows(previous: Snapshot, next: Snapshot) {
  const db = new DatabaseSync("");
  try {
    db.exec(`PRAGMA cache_size = -4096;
      CREATE TABLE ids (id TEXT PRIMARY KEY, oldHash BLOB, newHash BLOB, scoped INTEGER DEFAULT 0) WITHOUT ROWID;
      BEGIN`);
    const exclude = db.prepare(
      "INSERT INTO ids(id, scoped) VALUES (?,1) ON CONFLICT(id) DO UPDATE SET scoped=1",
    );
    async function scan({ root, dataset, summary }: Snapshot, column: "oldHash" | "newHash") {
      const save = db.prepare(
        `INSERT INTO ids(id, ${column}) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET ${column}=excluded.${column}`,
      );
      const check = collector(dataset);
      const content = createHash("sha256");
      let stable = 0;
      let last = "";
      for await (const rows of publishedShards(root, dataset)) {
        check.add(rows);
        for (const row of rows) {
          if (row.sourceId <= last)
            throw new Error("Duplicate or unordered source ID in " + dataset.release);
          last = row.sourceId;
          const text = JSON.stringify(row);
          content.update(text).update("\n");
          if (row.idScope === "stable") {
            stable++;
            save.run(row.sourceId, createHash("sha256").update(text).digest());
          } else {
            // Geneva qualifies conflicting ID_ARBRE values as <id>:object:<OBJECTID>.
            // A stable value becoming ambiguous is not evidence that the old record vanished.
            const id =
              dataset.id === "geneva" ? row.sourceId.replace(/:object:.*$/u, "") : row.sourceId;
            exclude.run(id);
          }
        }
      }
      if (!isDeepStrictEqual(check.finish(), summary.card))
        throw new Error("Stale coverage card for " + dataset.release);
      return {
        stable,
        releaseScoped: dataset.count - stable,
        contentSha256: content.digest("hex"),
      };
    }

    const left = await scan(previous, "oldHash");
    const right = await scan(next, "newHash");
    db.exec("COMMIT");
    const result = {
      before: left,
      after: right,
      contentChanged: left.contentSha256 !== right.contentSha256,
    };
    if (left.stable === 0 || right.stable === 0) return { ...result, stableIds: null };
    const bucket = () => ({ count: 0, examples: [] as string[] });
    const stableIds = {
      added: bucket(),
      changed: bucket(),
      disappeared: bucket(),
      ambiguous: bucket(),
    };
    const changes = db.prepare(
      "SELECT id, scoped, oldHash IS NULL AS added, newHash IS NULL AS disappeared FROM ids WHERE oldHash IS NOT newHash ORDER BY id",
    );
    for (const row of changes.iterate()) {
      const target =
        row["scoped"] === 1
          ? stableIds.ambiguous
          : row["added"] === 1
            ? stableIds.added
            : row["disappeared"] === 1
              ? stableIds.disappeared
              : stableIds.changed;
      target.count++;
      if (target.examples.length < 10) target.examples.push(String(row["id"]));
    }
    return { ...result, stableIds };
  } finally {
    db.close();
  }
}

export async function changeReport(previous: Catalogue, next: Catalogue) {
  requireComplete(previous, next.evidence);
  const inventories = [];
  for (const id of previous.datasets.keys()) {
    const old = await snapshot(previous, id);
    const current = await snapshot(next, id);
    const before = old.summary;
    const after = current.summary;
    const reused = before.release === after.release;
    if (
      reused &&
      (!isDeepStrictEqual(old.dataset, current.dataset) || !isDeepStrictEqual(before, after))
    )
      throw new Error("Immutable release changed: " + before.release);
    const records = after.card.records - before.card.records;
    const located = after.card.located - before.card.located;
    inventories.push({
      id,
      reused,
      sourceChanged: before.rawSha256 !== after.rawSha256,
      before,
      after,
      delta: {
        records,
        located,
        unlocated: records - located,
        species: after.card.species - before.card.species,
        observed: after.card.observed - before.card.observed,
      },
      comparison: reused ? null : await compareRows(old, current),
    });
  }
  return {
    version: 1,
    unit: "published source records",
    previousManifest: previous.sha256,
    candidateManifest: next.sha256,
    budget: await dataBudget(resolve(next.root, "..")),
    blocked: next.evidence.blocked,
    inventories,
  };
}
