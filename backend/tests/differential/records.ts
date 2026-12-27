// Full comparison of an imported release with its published files: every record's position, ID
// and canonical JSON in PostgreSQL, and the coordinate array the server aggregates, against the
// static engine's index and detail shards. Needs psql on PATH.
//
//   node backend/tests/differential/records.ts --database-url postgres://... porto frankfurt
//
// Options: --data <dir> (default public/data). A city may name a release: porto:<release>.
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { z } from "zod";
import { datasetSchema, manifestSchema } from "../../../src/domain.ts";
import type { Bounds, Dataset } from "../../../src/domain.ts";
import { loadInventory } from "../../../src/inventory.ts";

const { values, positionals } = parseArgs({
  options: {
    "database-url": { type: "string" },
    data: { type: "string", default: "public/data" },
  },
  allowPositionals: true,
});
const databaseUrl = values["database-url"];
if (databaseUrl === undefined || positionals.length === 0) {
  process.stderr.write(
    "usage: records.ts --database-url <url> [--data <dir>] city[:release] ...\n",
  );
  process.exit(2);
}
const data = path.resolve(values.data);
const BASE = "https://records.test/data/";
globalThis.fetch = async (input: string | URL | Request): Promise<Response> => {
  const url = input instanceof Request ? input.url : String(input);
  try {
    return new Response(await readFile(path.join(data, url.slice(BASE.length))));
  } catch {
    return new Response(null, { status: 404 });
  }
};
const manifest = manifestSchema.parse(
  JSON.parse(await readFile(path.join(data, "manifest.json"), "utf8")),
);
async function datasetFor(spec: string): Promise<Dataset> {
  const [id, release] = spec.split(":");
  const active = manifest.datasets.find((d) => d.id === id);
  if (release === undefined || release === active?.release) {
    if (active === undefined) throw new Error(`Unknown dataset ${spec}`);
    return active;
  }
  return datasetSchema.parse(
    JSON.parse(await readFile(path.join(data, "releases", release, "dataset.json"), "utf8")),
  );
}

/** Rows of a single-column query, one line each, streamed from psql. */
async function* rows(sql: string): AsyncGenerator<string> {
  const child = spawn(
    "psql",
    [databaseUrl ?? "", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql],
    {
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  // Listen before reading: psql may exit before the last line is consumed.
  const exit = new Promise<number | null>((resolve) => child.on("close", resolve));
  for await (const line of createInterface({ input: child.stdout })) yield line;
  const code = await exit;
  if (code !== 0) throw new Error(`psql exited with ${String(code)}`);
}

const rowSchema = z.object({
  o: z.number(),
  s: z.string(),
  lon: z.number().nullable(),
  lat: z.number().nullable(),
  c: z.unknown(),
});
const WORLD: Bounds = [-180, -90, 180, 90];
// The static engine pages at most 100 results.
const PAGE = 100;
let problems = 0;
let checked = 0;
for (const spec of positionals) {
  const dataset = await datasetFor(spec);
  if (!/^[a-z0-9-]+$/u.test(dataset.release)) throw new Error("Unexpected release ID.");
  const session = await loadInventory(BASE, dataset);
  if (session.spatialReady) await session.spatialReady;
  const report = (detail: Record<string, unknown>) => {
    problems++;
    if (problems <= 20) process.stdout.write(`${JSON.stringify({ spec, ...detail })}\n`);
  };
  // Bind the immutable key before planning the big join. A join through
  // releases can scan and sort every historical partition for a single city.
  let key: string | undefined;
  for await (const line of rows(
    `SELECT key FROM atlas.releases WHERE release = '${dataset.release}'`,
  )) {
    if (key !== undefined || !/^[1-9][0-9]*$/u.test(line)) throw Error("Invalid release key");
    key = line;
  }
  if (key === undefined) throw Error(`Missing database release: ${dataset.release}`);
  // PostgreSQL writes float8 as the shortest text that round-trips, so JSON.parse is exact.
  const sql = `SELECT json_build_object('o', r.ordinal, 's', r.source_id, 'lon', r.lon, 'lat', r.lat, 'c', d.canonical)
    FROM atlas.records r JOIN atlas.details d USING (release_key, ordinal)
    WHERE r.release_key = ${key} ORDER BY r.ordinal`;
  let ordinal = 0;
  let page: { sourceId: string; position: [number, number] | null }[] = [];
  for await (const line of rows(sql)) {
    const row = rowSchema.parse(JSON.parse(line));
    if (ordinal % PAGE === 0)
      page = session.query({
        q: "",
        area: null,
        viewport: WORLD,
        zoom: 0,
        offset: ordinal,
        limit: PAGE,
      }).items;
    const expected = page[ordinal % PAGE];
    if (row.o !== ordinal || expected === undefined) {
      report({ kind: "ordinal", ordinal, row: row.o });
      break;
    }
    if (row.s !== expected.sourceId)
      report({ kind: "id", ordinal, db: row.s, release: expected.sourceId });
    const position = row.lon === null || row.lat === null ? null : [row.lon, row.lat];
    // Exact equality, not a tolerance: a one-ULP difference is a failure.
    if (!isDeepStrictEqual(position, expected.position))
      report({ kind: "position", id: row.s, db: position, release: expected.position });
    const tree = await session.detail(row.s);
    if (!isDeepStrictEqual(row.c, tree)) report({ kind: "canonical", id: row.s });
    ordinal++;
    checked++;
  }
  if (ordinal !== dataset.count) report({ kind: "count", db: ordinal, release: dataset.count });

  // The coordinate array the server keeps in memory for markers and area filters.
  for await (const line of rows(
    `SELECT encode(g.coordinates, 'hex') FROM atlas.release_geometry g
     JOIN atlas.releases x ON x.key = g.release_key WHERE x.release = '${dataset.release}'`,
  )) {
    const bytes = Buffer.from(line, "hex");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let offset = 0; offset < dataset.count; offset += PAGE) {
      const items = session.query({
        q: "",
        area: null,
        viewport: WORLD,
        zoom: 0,
        offset,
        limit: PAGE,
      }).items;
      items.forEach((item, i) => {
        const lon = view.getFloat64((offset + i) * 16, true);
        const lat = view.getFloat64((offset + i) * 16 + 8, true);
        const stored = Number.isNaN(lon) ? null : [lon, lat];
        if (!isDeepStrictEqual(stored, item.position))
          report({ kind: "geometry", id: item.sourceId, db: stored, release: item.position });
      });
    }
  }
  session.dispose();
  process.stderr.write(`[${spec}] ${dataset.count} records compared\n`);
}
process.stdout.write(`${JSON.stringify({ summary: true, records: checked, problems })}\n`);
process.exit(problems === 0 ? 0 : 1);
