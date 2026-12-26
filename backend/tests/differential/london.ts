/// <reference types="node" />
// From the repository root, against a local test instance with the matching release imported:
// node backend/tests/differential/london.ts --api http://127.0.0.1:8080 > pages.jsonl
// Add --sql to also run read-only EXPLAINs via psql (normal PG* environment).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { z } from "zod";
import { datasetSchema } from "../../../src/domain.ts";
import { loadInventory } from "../../../src/inventory.ts";

const { values } = parseArgs({ options: { api: { type: "string" }, sql: { type: "boolean" } } });
assert(values.api || values.sql, "Specify --api URL and/or --sql");
const release = "london-316fa121a19059da";
const data = new URL("../../../public/data/", import.meta.url);
const dataset = datasetSchema.parse(
  JSON.parse(await readFile(new URL(`releases/${release}/dataset.json`, data), "utf8")),
);
assert.equal(dataset.release, release);
const limit = 100;
const view = { area: null, viewport: null, zoom: 11, limit };
const terms = ["acer", "wollemia", "12345", "a", "1"];
const report = (event: object) => process.stdout.write(JSON.stringify(event) + "\n");

// Query the worker's verified full text index synchronously while geometry is still pending.
// No viewport or area is used. Neither the network nor SQL supplies the expected IDs.
const network = globalThis.fetch;
globalThis.fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : input);
  assert(url.href.startsWith(data.href));
  return new Response(await readFile(url));
};
const session = await loadInventory(data.href, dataset);
function reference(q: string) {
  const ids: string[] = [];
  let total = 0;
  do {
    const page = session.query({ ...view, q, offset: ids.length });
    total = page.total;
    assert.equal(page.items.length, Math.min(limit, total - ids.length));
    for (const item of page.items) ids.push(item.sourceId);
  } while (ids.length < total);
  assert(total > 0);
  return { q, ids, last: Math.floor((total - 1) / limit) };
}
const references = terms.map(reference);
await session.spatialReady;
session.dispose();
globalThis.fetch = network;
report({ release, limit, terms: references.map(({ q, ids }) => ({ q, total: ids.length })) });

type Page = { term: ReturnType<typeof reference>; offset: number };
const reply = z.object({
  dataset: z.literal("london"),
  release: z.literal(release),
  total: z.number(),
  locatedTotal: z.number(),
  viewportLocatedTotal: z.literal(0),
  mapAggregated: z.literal(false),
  spatialReady: z.literal(true),
  items: z.array(z.object({ sourceId: z.string() })),
  elapsedMs: z.number(),
});
async function load(url: URL, phase: string, pages: Page[]) {
  let next = 0;
  let failures = 0;
  let mismatches = 0;
  const started = performance.now();
  async function client() {
    for (let page = pages[next++]; page; page = pages[next++]) {
      const {
        term: { q, ids },
        offset,
      } = page;
      const body = JSON.stringify({
        ...view,
        dataset: "london",
        release,
        q,
        offset,
        includeMarkers: false,
      });
      const start = performance.now();
      try {
        const response = await network(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
          signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) {
          await response.arrayBuffer();
          throw new Error(`HTTP ${response.status}`);
        }
        const json: unknown = await response.json();
        const clientMs = performance.now() - start;
        const result = reply.parse(json);
        const mismatch =
          result.total !== ids.length ||
          result.locatedTotal !== ids.length ||
          result.items.length !== Math.min(limit, ids.length - offset) ||
          result.items.some((item, i) => item.sourceId !== ids[offset + i]);
        if (mismatch) mismatches++;
        report({ phase, q, offset, clientMs, serviceMs: result.elapsedMs, mismatch });
      } catch (error) {
        failures++;
        report({ phase, q, offset, clientMs: performance.now() - start, failure: String(error) });
      }
    }
  }
  const clients = 4;
  await Promise.all(Array.from({ length: clients }, client));
  report({
    phase,
    clients,
    pages: pages.length,
    failures,
    mismatches,
    durationMs: performance.now() - started,
  });
  assert.equal(failures + mismatches, 0, "Invalid or failed page, see JSON lines");
}

if (values.api) {
  const url = new URL("/api/v1/query", values.api);
  await load(
    url,
    "warmup",
    references.map((term) => ({ term, offset: 0 })),
  );
  // Give rare terms equal representation before the exhaustive, volume-weighted sweep.
  const mixed: Page[] = [];
  for (let i = 0; i < 32; i++)
    for (const term of references)
      for (const index of [0, Math.floor(term.last / 2), term.last])
        mixed.push({ term, offset: index * limit });
  await load(url, "mixed", mixed);
  const sweep: Page[] = [];
  for (let i = 0; references.some(({ last }) => i <= last); i++)
    for (const term of references) if (i <= term.last) sweep.push({ term, offset: i * limit });
  await load(url, "sweep", sweep);
}

// Reproduce the server's predicates using the frozen release (digit-only IDs and
// lower-case ASCII terms). Bind values as constants for EXPLAIN, never time psql.
function sql(statement: string) {
  return execFileSync("psql", ["-XqAt", "-v", "ON_ERROR_STOP=1"], {
    input: `BEGIN READ ONLY; SET LOCAL statement_timeout = '30s';
      SET LOCAL max_parallel_workers_per_gather = 1; ${statement}; COMMIT;`,
    encoding: "utf8",
  }).trim();
}
function measure(q: string, method: string, query: string, scan = false) {
  const settings = scan
    ? "SET LOCAL enable_bitmapscan=off; SET LOCAL enable_indexscan=off; SET LOCAL enable_indexonlyscan=off;"
    : "";
  for (let i = 0; i < 5; i++) {
    const raw = sql(`${settings} EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) ${query}`);
    const [plan] = z
      .tuple([
        z.object({
          "Planning Time": z.number(),
          "Execution Time": z.number(),
        }),
      ])
      .parse(JSON.parse(raw));
    const nodes = [...raw.matchAll(/"(?:Index Name|Node Type)": "([^"]+)"/gu)].map((m) => m[1]);
    report({ q, method, nodes, planMs: plan["Planning Time"], sqlMs: plan["Execution Time"] });
  }
}
if (values.sql) {
  const key = Number(
    sql(`SELECT key FROM atlas.releases WHERE release='${release}'
    AND expected_count=${dataset.count} AND id_alphabet='0123456789' AND status='validated'`),
  );
  assert(Number.isSafeInteger(key) && key > 0, "Import the frozen London release before running");
  const table = `atlas.records_${key}`;
  report({
    postgresql: sql("SHOW server_version"),
    recordsBytes: Number(sql(`SELECT pg_total_relation_size('${table}')`)),
    detailsBytes: Number(sql(`SELECT pg_total_relation_size('atlas.details_${key}')`)),
    indexBytes: sql(`SELECT indexrelid::regclass, pg_relation_size(indexrelid)
      FROM pg_index WHERE indrelid='${table}'::regclass ORDER BY 1`).split("\n"),
  });
  const columns = "ordinal, source_id, lon, lat, tag_ref, scientific_ref, common_ref, location_ref";
  for (const { q, ids, last } of references) {
    assert(/^[a-z0-9]+$/u.test(q));
    const refs = sql(`SELECT array_agg(ordinal ORDER BY ordinal) FROM atlas.dictionary
      WHERE release_key=${key} AND normalized LIKE '%${q}%'`);
    const conditions = [];
    if (refs) {
      assert(/^\{[0-9,]+\}$/u.test(refs));
      for (const field of ["tag", "scientific", "common", "location"])
        conditions.push(`${field}_ref = ANY('${refs}'::int[])`);
    }
    if (/^\d+$/u.test(q)) conditions.push(`search_id LIKE '%${q}%'`);
    const matched = `FROM ${table} WHERE ${conditions.join(" OR ")}`;
    const select = `SELECT array_agg(ordinal ORDER BY ordinal) ${matched}`;
    measure(q, "selection", select);
    if (last === 0) measure(q, "forced scan", select, true);
    // Use the last full page to keep the size comparable to the first.
    for (const offset of new Set([0, Math.max(0, last - 1) * limit])) {
      const page = `${matched} ORDER BY ordinal LIMIT ${limit} OFFSET ${offset}`;
      const rows = sql(`SELECT ordinal, source_id ${page}`)
        .split("\n")
        .map((row) => row.split("|"));
      assert.deepEqual(
        rows.map((row) => row[1]),
        ids.slice(offset, offset + limit),
      );
      const ordinals = rows.map((row) => Number(row[0]));
      assert(ordinals.every(Number.isSafeInteger));
      measure(q, `offset ${offset}`, `SELECT ${columns} ${page}`);
      // Same page of ordinals the service slices from its cached ordered selection.
      measure(
        q,
        `cached ordinals ${offset}`,
        `SELECT ${columns} FROM ${table} WHERE ordinal = ANY(ARRAY[${ordinals.join(",")}])`,
      );
    }
  }
}
