// Generates the backend test fixture: a tiny synthetic catalogue in every published format,
// written with the repository's own packers, plus the static engine's answers to a query set.
//
//   node backend/tests/fixtures/generate.ts
//
// Output: backend/tests/fixtures/data/{manifest.json, releases/...} and expected.json. JSON files
// are formatted with oxfmt before their hashes are taken, so `pnpm format:check` passes.
// Regenerate after changing the formats, the packers or the static engine; commit the result.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { packInventory } from "../../../scripts/pack.ts";
import { encodeIndexColumns } from "../../../src/index-codec.ts";
import { loadInventory } from "../../../src/inventory.ts";
import type {
  Bounds,
  Dataset,
  DatasetId,
  Measurement,
  Position,
  Tree,
} from "../../../src/domain.ts";
import type { CompactIndex, IndexDescriptor } from "../../../src/index-format.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const out = path.join(here, "data");

// Deterministic pseudo-random numbers (no dates, no Math.random): same output on every run.
let seed = 20261215;
function random(): number {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
}
function pick<T>(items: readonly T[]): T {
  const item = items[Math.floor(random() * items.length)];
  if (item === undefined) throw new Error("Empty choice.");
  return item;
}

const scientificNames = [
  "Tilia cordata",
  "Tilia × europaea",
  "Acer platanoides",
  "Acer campestre",
  "Quercus robur",
  "Quercus cerris",
  "Platanus × hispanica",
  "Aesculus hippocastanum",
  "Betula pendula",
  "Ulmus 'Lobel'",
  "Prunus avium",
  null,
];
const commonNames = [
  "Winter-Linde",
  "Spitz-Ahorn",
  "Stiel-Eiche",
  "Ahornblättrige Platane",
  "Straßenbaum",
  "ΠΛΑΤΑΝΟΣ",
  "Kırmızı meşe",
  "İğde",
  "Dąb szypułkowy",
  "Erable � sycomore",
  "50% Rabatt_baum\\",
  'O’Brien\'s "oak"',
  "Æble",
  null,
  null,
];
const locations = [
  "Hauptstraße",
  "Hauptstrasse",
  "Linde",
  "Rue de l'Église",
  "Ulica Łódzka",
  "İstiklal Caddesi",
  "ΟΔΟΣ ΑΘΗΝΑΣ",
  "Zürichbergstrasse",
  "Praça da Liberdade",
  "  Spaced   Lane ",
  "Tab\tLane",
  null,
];
const tags = [null, null, "T-12", "t-12", "Tag_7", "baum%1", "ID\\9"];

function measurement(): Measurement {
  const unit = pick(["m", "cm"] as const);
  switch (pick(["unknown", "value", "range", "over"] as const)) {
    case "unknown":
      return { kind: "unknown" };
    case "value":
      return { kind: "value", value: Math.round(random() * 300 + 1) / 10, unit };
    case "range":
      return { kind: "range", min: 0, max: Math.round(random() * 30 + 1), unit };
    case "over":
      return { kind: "over", value: Math.round(random() * 20 + 1), unit };
  }
}

function makeTree(dataset: DatasetId, sourceId: string, at: Position | null): Tree {
  const value: Tree = {
    dataset,
    sourceId,
    idScope: pick(["stable", "release"] as const),
    position: at,
    tag: pick(tags),
    scientificName: pick(scientificNames),
    commonName: pick(commonNames),
    location: pick(locations),
    height: measurement(),
    crown: measurement(),
    circumference: measurement(),
    plantingYear: random() < 0.5 ? null : 1900 + Math.floor(random() * 120),
    plantingEstimated: random() < 0.3,
    age: random() < 0.7 ? null : "21-30",
    observedAt: random() < 0.6 ? null : "2026-05-01",
    status: pick(["existing", "removed", "unknown"] as const),
  };
  // A record that repeats a value in two fields counts once for suggestions (src/suggest.ts).
  if (random() < 0.1 && value.commonName !== null) value.location = value.commonName;
  // Publisher status words, as Bordeaux's MORT (optional field, kept in schema order).
  if (random() < 0.05) value.sourceStatus = pick(["MORT", "Abattu", "à surveiller"]);
  if (random() < 0.05) value.qualityNotes = ["Synthetic quality note."];
  return value;
}

// Positions with 15–17 significant digits, the precision that exposed the float bug.
function randomPosition([w, s, e, n]: Bounds): Position {
  return [w + (e - w) * random(), s + (n - s) * random()];
}

function makeTrees(
  dataset: DatasetId,
  bounds: Bounds,
  count: number,
  options: { unlocated?: number; ids?: (i: number) => string } = {},
): Tree[] {
  const ids = options.ids ?? ((i: number) => String(1000 + i));
  const list: Tree[] = [];
  for (let i = 0; i < count; i++)
    list.push(
      makeTree(dataset, ids(i), i < (options.unlocated ?? 0) ? null : randomPosition(bounds)),
    );
  return list;
}

const byId = (a: Tree, b: Tree) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0);
const sha256 = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function provenanceOf(id: DatasetId, bounds: Bounds, count: number) {
  return {
    id,
    file: `${id}-0000000000000000.json`,
    sha256: "0".repeat(64),
    count,
    bbox: bounds,
    retrievedAt: "2026-10-26T00:00:00.000Z",
    url: `https://example.test/${id}`,
    licence: "CC0 1.0",
    licenceUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    attribution: `Synthetic ${id} fixture`,
    coverage: "Synthetic test records, not a real inventory.",
    scope: "full",
  };
}

// The release ID scheme of scripts/prepare.ts.
function releaseIdOf(id: DatasetId, storageVersion: number, source: unknown, list: Tree[]): string {
  const identity = createHash("sha256").update(
    JSON.stringify({ normalizationVersion: 2, storageVersion, source }),
  );
  for (const item of list) identity.update(JSON.stringify(item));
  return `${id}-${identity.digest("hex").slice(0, 16)}`;
}

const unformatted: string[] = [];
async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value));
  unformatted.push(file);
}
function formatPending(): void {
  execFileSync(path.join(repo, "node_modules/.bin/oxfmt"), unformatted.splice(0), {
    stdio: "ignore",
  });
}

type Kind = "v1" | "v2-json" | "v2-columns" | "v3";

/** Writes one release in the given format and returns its catalogue entry. */
async function writeRelease(
  kind: Kind,
  id: DatasetId,
  city: string,
  bounds: Bounds,
  list: Tree[],
): Promise<Dataset> {
  list.sort(byId);
  const source = provenanceOf(id, bounds, list.length);
  const name =
    kind === "v1"
      ? `${id}-${sha256(JSON.stringify(list)).slice(0, 16)}`
      : releaseIdOf(id, kind === "v3" ? 6 : 4, source, list);
  const dir = path.join(out, "releases", name);
  await mkdir(dir, { recursive: true });
  await writeJson(path.join(dir, "provenance.json"), source);
  let map: Dataset["map"] = undefined;
  if (kind === "v1") {
    await writeJson(path.join(dir, `${id}.json`), {
      version: 1,
      dataset: id,
      release: name,
      trees: list,
    });
  } else {
    const packed = packInventory(id, name, list);
    for (const file of packed.files)
      if (kind === "v3" || file.name.startsWith("detail-"))
        await writeFile(path.join(dir, file.name), file.bytes);
    let descriptor: IndexDescriptor = packed.descriptor;
    if (kind === "v3") map = packed.map;
    else {
      const strings: string[] = [];
      const lookup = new Map<string, number>();
      const code = (text: string | null): number => {
        if (text === null) return -1;
        const known = lookup.get(text);
        if (known !== undefined) return known;
        lookup.set(text, strings.length);
        strings.push(text);
        return strings.length - 1;
      };
      const compact: CompactIndex = {
        version: 2,
        dataset: id,
        release: name,
        strings,
        rows: list.map((t, i) => [
          t.sourceId,
          t.position?.[0] ?? null,
          t.position?.[1] ?? null,
          code(t.tag),
          code(t.scientificName),
          code(t.commonName),
          code(t.location),
          Math.floor(i / 512),
        ]),
      };
      const bytes =
        kind === "v2-columns"
          ? gzipSync(encodeIndexColumns(compact), { level: 9 })
          : gzipSync(JSON.stringify(compact), { level: 9 });
      await writeFile(path.join(dir, "index.bin"), bytes);
      descriptor = {
        version: 2,
        dataset: id,
        release: name,
        index: {
          file: `releases/${name}/index.bin`,
          sha256: sha256(bytes),
          count: list.length,
          ...(kind === "v2-columns" ? { encoding: "columns-v1" as const } : {}),
        },
        details: descriptor.details,
      };
    }
    await writeJson(path.join(dir, `${id}.json`), descriptor);
  }
  return {
    id,
    city,
    country: "Testland",
    center: [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2],
    bounds,
    ...(map === undefined ? {} : { map }),
    release: name,
    file: `releases/${name}/${id}.json`,
    sha256: "",
    count: list.length,
    locatedCount: list.filter((t) => t.position !== null).length,
    fetchedAt: "2026-10-26T00:00:00.000Z",
    sourceUrl: `https://example.test/${id}`,
    attribution: `Synthetic ${id} fixture`,
    license: "CC0 1.0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    coverage: "Synthetic test records, not a real inventory.",
    scope: "full",
  };
}

await rm(out, { recursive: true, force: true });

const portoBounds: Bounds = [-8.7, 41.14, -8.55, 41.19];
const portoTrees = makeTrees("porto", portoBounds, 260);
// The coordinate whose last digit PR #23 lost (record 10012 of the real Porto release).
portoTrees[12] = makeTree("porto", "10012", [-8.642120796209921, 41.171260593805364]);
const viennaBounds: Bounds = [16.18, 48.11, 16.58, 48.33];
const genevaBounds: Bounds = [5.95, 46.12, 6.31, 46.37];
const brusselsBounds: Bounds = [4.24, 50.76, 4.48, 50.92];
const entries = [
  await writeRelease(
    "v2-json",
    "vienna",
    "Vienna",
    viennaBounds,
    makeTrees("vienna", viennaBounds, 180, { ids: (i) => `W-${i % 7}_${i}` }),
  ),
  await writeRelease(
    "v3",
    "geneva",
    "Geneva",
    genevaBounds,
    makeTrees("geneva", genevaBounds, 150, { ids: (i) => `ge:${i}` }),
  ),
  await writeRelease("v2-columns", "porto", "Porto", portoBounds, portoTrees),
  await writeRelease(
    "v3",
    "brussels",
    "Brussels",
    brusselsBounds,
    // Three detail shards, some unlocated records and IDs with letters, digits and symbols.
    makeTrees("brussels", brusselsBounds, 1100, {
      unlocated: 25,
      ids: (i) => (i % 5 === 0 ? `BXL-${i}` : i % 11 === 0 ? `b%${i}_x` : String(i * 7)),
    }),
  ),
];
const archived = await writeRelease(
  "v1",
  "geneva",
  "Geneva",
  genevaBounds,
  makeTrees("geneva", genevaBounds, 60, { ids: (i) => `old-${i}` }),
);

// Descriptor hashes are taken after formatting; dataset.json and the manifest are not hashed.
formatPending();
const all = [...entries, archived];
for (const entry of all) entry.sha256 = sha256(await readFile(path.join(out, entry.file)));
for (const entry of all)
  await writeJson(path.join(out, "releases", entry.release, "dataset.json"), entry);
await writeJson(path.join(out, "manifest.json"), {
  version: 1,
  publishedAt: "2026-10-27T00:00:00.000Z",
  provenance: `provenance/${"a".repeat(64)}.json`,
  datasets: entries,
});

// What the static engine answers, for the Rust integration tests.
const BASE = "https://fixture.test/data/";
globalThis.fetch = async (input: string | URL | Request): Promise<Response> => {
  const url = input instanceof Request ? input.url : String(input);
  try {
    return new Response(await readFile(path.join(out, url.slice(BASE.length))));
  } catch {
    return new Response(null, { status: 404 });
  }
};
const WORLD: Bounds = [-180, -90, 180, 90];
const terms = [
  "",
  "tilia",
  "TILIA",
  "acer",
  "a",
  "ti",
  "1",
  "12",
  "%",
  "_",
  "\\",
  "%%%",
  "'",
  '"',
  "ß",
  "straße",
  "×",
  "platanus × hispanica",
  "platanus x hispanica",
  "strasse",
  "aeble",
  "πλατανοσ",
  "linde",
  "oak",
  "ı",
  "İ",
  "i̇",
  "οδος",
  "ΟΔΟΣ",
  "σ",
  "�",
  "lodz",
  "łodz",
  "zurich",
  "  spaced   lane ",
  "x".repeat(170),
  "ge:1",
  "bxl-",
  "10012",
  "t-12",
  "torreya",
];
const expected = [];
for (const entry of all) {
  const session = await loadInventory(BASE, entry);
  if (session.spatialReady) await session.spatialReady;
  const [w, s, e, n] = entry.bounds;
  const areas: (Bounds | null)[] = [null, entry.bounds, [w, s, (w + e) / 2, (s + n) / 2]];
  const queries = [];
  for (const q of terms)
    for (const area of areas) {
      const first = session.query({ q, area, viewport: WORLD, zoom: 0, offset: 0, limit: 10 });
      const lastOffset = Math.max(0, first.total - 5);
      const last = session.query({
        q,
        area,
        viewport: WORLD,
        zoom: 0,
        offset: lastOffset,
        limit: 5,
      });
      queries.push({
        q,
        area,
        total: first.total,
        first: first.items.map((i) => i.sourceId),
        lastOffset,
        last: last.items.map((i) => i.sourceId),
      });
    }
  const suggestions = terms.map((q) => ({ q, values: session.suggest(q) }));
  const sample = session.query({
    q: "",
    area: null,
    viewport: WORLD,
    zoom: 0,
    offset: 0,
    limit: 3,
  });
  const details = [];
  for (const id of [...sample.items.map((i) => i.sourceId), "10012", "missing", "0"])
    details.push({ sourceId: id, tree: await session.detail(id) });
  expected.push({ dataset: entry.id, release: entry.release, queries, suggestions, details });
  session.dispose();
}
await writeJson(path.join(here, "expected.json"), expected);
formatPending();
process.stdout.write(`Wrote ${all.length} releases to ${path.relative(repo, out)}\n`);
