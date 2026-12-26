import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import {
  acquisition,
  catalogue,
  changeReport,
  requireComplete,
} from "../scripts/refresh-report.ts";
import { locations } from "../src/datasets.ts";
import { publishedShards } from "../scripts/quality.ts";

const run = promisify(execFile);
const prepare = resolve(import.meta.dirname, "../scripts/prepare.ts");
const refresh = resolve(import.meta.dirname, "../scripts/refresh.ts");

function feature(properties: Record<string, unknown>, located = true) {
  return {
    type: "Feature",
    properties,
    geometry: located ? { type: "Point", coordinates: [1, 1] } : null,
  };
}
function rows(updated: boolean) {
  // 520 additional unchanged Geneva IDs force a comparison across detail-shard boundaries.
  const ids = [
    ...(updated ? [1, 2, 4, 4, 5, 6] : [1, 2, 3, 4, 5, 5]),
    ...Array.from({ length: 520 }, (_, i) => i + 1000),
  ];
  return {
    geneva: {
      spatialReference: { wkid: 4326 },
      features: ids.map((id, index) => ({
        attributes: {
          OBJECTID: index + 1,
          ID_ARBRE: id,
          SOUCHE: updated && id === 1 ? "Oui" : "Non",
        },
        geometry: { x: 1, y: 1 },
      })),
    },
    porto: {
      type: "FeatureCollection",
      features: updated
        ? [feature({ objectid: 1, esp_nomecientifico: "Tilia" }), feature({ objectid: 2 })]
        : [feature({ objectid: 1 })],
    },
    camden: {
      type: "FeatureCollection",
      features: [feature({ ":id": "group", number_of_trees: 5 }, !updated)],
    },
    london: {
      type: "FeatureCollection",
      features: [feature({ uniqueid: "1", maintainer: "LB Brent", borough: "Camden" })],
    },
  };
}

async function evidence(cwd: string, updated = false) {
  const root = resolve(cwd, "data/raw");
  await mkdir(root, { recursive: true });
  const sources = await Promise.all(
    Object.entries(rows(updated)).map(async ([id, data]) => {
      const bytes = JSON.stringify(data);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const file = `${id}-${sha256}.json`;
      await writeFile(resolve(root, file), bytes);
      return {
        id,
        file,
        sha256,
        scope: "full",
        count: data.features.length,
        bbox: [0, 0, 2, 2],
        retrievedAt: updated ? "2026-02-01T00:00:00Z" : "2026-01-01T00:00:00Z",
        url: "https://example.org/source",
        licence: "Test only",
        licenceUrl: "https://example.org/licence",
        attribution: "Synthetic fixture",
        coverage: id === "camden" ? "Includes grouped records." : "Test extent.",
        ...(id === "london"
          ? { upstreamCount: 2, excludedCamden: 1, contributors: { "LB Camden": 1, "LB Brent": 1 } }
          : {}),
      };
    }),
  );
  const blocked = [{ id: "warsaw", reason: "Unavailable", url: "https://example.org/blocked" }];
  const save = async () =>
    writeFile(resolve(root, "provenance.json"), JSON.stringify({ sources, blocked }));
  await save();
  return { sources, blocked, save, root };
}

async function fixture(cleanup: (callback: () => Promise<void>) => void) {
  const cwd = await mkdtemp(resolve(tmpdir(), "tree-atlas-refresh-"));
  cleanup(() => rm(cwd, { recursive: true, force: true }));
  const input = await evidence(cwd);
  await run(process.execPath, [prepare], { cwd });
  const publicData = resolve(cwd, "public/data");
  const baseline = await catalogue(publicData);
  const stage = async () =>
    resolve(cwd, (await run(process.execPath, [refresh, "--stage"], { cwd })).stdout.trim());
  return { cwd, input, publicData, baseline, stage };
}

test(
  "stages independently, counts records and compares only stable identities",
  { timeout: 45_000 },
  async ({ onTestFinished }) => {
    const { cwd, stage, baseline, publicData } = await fixture(onTestFinished);
    await evidence(cwd, true);
    const candidate = await stage();
    const report = await readFile(resolve(candidate, "changes.json"), "utf8");
    const manifest = resolve(publicData, "manifest.json");
    const repeat = await run(
      process.execPath,
      [refresh, "--compare", candidate, "--baseline", manifest],
      { cwd },
    );
    expect(repeat.stdout).toBe(report);
    const staged = await catalogue(resolve(candidate, "public/data"));
    const changes = await changeReport(baseline, staged);
    expect(JSON.parse(report)).toEqual(changes);
    expect(changes.inventories).toMatchObject([
      {
        id: "geneva",
        delta: { records: 0 },
        comparison: {
          before: { stable: 524, releaseScoped: 2 },
          after: { stable: 524, releaseScoped: 2 },
          stableIds: {
            added: { count: 1, examples: ["6"] },
            changed: { count: 1, examples: ["1"] },
            disappeared: { count: 1, examples: ["3"] },
            ambiguous: { count: 2, examples: ["4", "5"] },
          },
        },
      },
      {
        id: "porto",
        sourceChanged: true,
        delta: { records: 1, located: 1, species: 1 },
        comparison: { contentChanged: true, stableIds: null },
      },
      {
        id: "camden",
        after: { card: { records: 1, located: 0 } },
        delta: { records: 0, located: -1, unlocated: 1 },
        comparison: { stableIds: null },
      },
      {
        id: "london",
        sourceChanged: false,
        reused: false,
        after: { excludedCamden: 1, upstreamCount: 2 },
        comparison: { contentChanged: false, stableIds: null },
      },
    ]);
    expect((await catalogue(publicData)).sha256).toBe(baseline.sha256);
    const updated = staged.datasets.get("geneva");
    if (!updated) throw new Error("Missing Geneva.");
    for (const name of ["text.bin", "geometry.bin", "map.bin", "detail-1.bin"]) {
      const file = resolve(staged.root, "releases", updated.release, name);
      const original = await readFile(file);
      await writeFile(file, "damaged");
      await expect(changeReport(baseline, staged)).rejects.toThrow(
        "Checksum mismatch for releases/" + updated.release + "/" + name,
      );
      await writeFile(file, original);
    }
    const original = baseline.datasets.get("geneva");
    if (!original) throw new Error("Missing original release.");
    const firstPage = await publishedShards(publicData, original).next();
    expect(firstPage.value).toHaveLength(512);
  },
);

test(
  "reuses unchanged snapshots and keeps the last good publication and stage after a failed acquisition",
  { timeout: 45_000 },
  async ({ onTestFinished }) => {
    const { cwd, stage, input, publicData, baseline } = await fixture(onTestFinished);
    const originalEvidence = await readFile(resolve(input.root, "provenance.json"));
    const standalone = acquisition(originalEvidence);
    const portoEvidence = standalone.sources.get("porto");
    if (!portoEvidence) throw new Error("Missing Porto.");
    portoEvidence.scope = "study";
    expect(() => requireComplete(baseline, standalone)).toThrow("Scope changed");
    portoEvidence.scope = "full";
    portoEvidence.retrievedAt = "2024-12-01T00:00:00Z";
    expect(() => requireComplete(baseline, standalone)).toThrow("retrieval moved backwards");
    const first = await stage();
    const reportFile = resolve(first, "changes.json");
    const report = await readFile(reportFile, "utf8");
    const before = await catalogue(resolve(first, "public/data"));
    expect(before.datasets).toEqual(baseline.datasets);
    const result = await changeReport(baseline, before);
    expect(
      result.inventories.every(
        (row) => row.reused && row.comparison === null && row.delta.records === 0,
      ),
    ).toBe(true);
    const porto = input.sources.findIndex((row) => row.id === "porto");
    expect(porto).toBeGreaterThanOrEqual(0);
    input.sources.splice(porto, 1);
    input.blocked.push({
      id: "porto",
      reason: "HTTP 503 from upstream",
      url: "https://example.org/source",
    });
    await input.save();
    await expect(stage()).rejects.toThrow("HTTP 503 from upstream");
    input.blocked.pop();
    await input.save();
    await expect(stage()).rejects.toThrow("Missing monthly inventory porto");

    // A later failure after other releases have already been prepared must also leave both intact.
    const changed = await evidence(cwd, true);
    const camden = changed.sources.find((row) => row.id === "camden");
    if (!camden) throw new Error("Missing Camden.");
    await writeFile(resolve(changed.root, camden.file), "truncated");
    await expect(stage()).rejects.toThrow("Raw checksum mismatch: camden");
    expect(await readdir(resolve(cwd, ".tmp"))).toHaveLength(1);
    expect(await readFile(reportFile, "utf8")).toBe(report);
    expect((await catalogue(before.root)).sha256).toBe(before.sha256);
    expect((await catalogue(publicData)).sha256).toBe(baseline.sha256);
    const original = baseline.datasets.get("porto");
    if (!original) throw new Error("Missing Porto.");
    const firstPage = await publishedShards(publicData, original).next();
    expect(firstPage.value).toMatchObject([{ sourceId: "1" }]);
  },
);

test(
  "a failed adapter stops the acquisition job before combined evidence or publication changes",
  { timeout: 45_000 },
  async ({ onTestFinished }) => {
    const { cwd, input, baseline, publicData } = await fixture(onTestFinished);
    const provenance = resolve(input.root, "provenance.json");
    const previous = await readFile(provenance);
    // Run the real coordinator with local stand-ins for the first two network adapters.
    const scripts = resolve(cwd, "scripts");
    await mkdir(scripts);
    await mkdir(resolve(cwd, "src"));
    await writeFile(
      resolve(cwd, "src/datasets.ts"),
      "export const locations = " + JSON.stringify(locations),
    );
    const job = "download-all-sources.mjs";
    await copyFile(resolve(import.meta.dirname, "../scripts", job), resolve(scripts, job));
    await writeFile(
      resolve(scripts, "download-sources.mjs"),
      `
      import { writeFile } from "node:fs/promises";
      await writeFile("data/raw/original-provenance.json", "partial");
    `,
    );
    await writeFile(
      resolve(scripts, "download-new-sources.mjs"),
      'throw new Error("HTTP 503 from fixture");',
    );
    await expect(run(process.execPath, [resolve(scripts, job)], { cwd })).rejects.toThrow(
      "Source acquisition failed: download-new-sources.mjs",
    );
    expect(await readFile(resolve(input.root, "original-provenance.json"), "utf8")).toBe("partial");
    expect(await readFile(provenance)).toEqual(previous);
    expect((await catalogue(publicData)).sha256).toBe(baseline.sha256);
  },
);

test(
  "rejects inconsistent London exclusions and residual LB Camden maintainer rows",
  { timeout: 45_000 },
  async ({ onTestFinished }) => {
    const { stage, input } = await fixture(onTestFinished);
    const london = input.sources.find((row) => row.id === "london");
    if (!london) throw new Error("Missing London.");
    london.excludedCamden = 2;
    expect(() =>
      acquisition(Buffer.from(JSON.stringify({ sources: input.sources, blocked: input.blocked }))),
    ).toThrow("LB Camden");
    london.excludedCamden = 1;
    const bytes = JSON.stringify({
      type: "FeatureCollection",
      features: [feature({ uniqueid: "1", maintainer: "LB Camden" })],
    });
    london.sha256 = createHash("sha256").update(bytes).digest("hex");
    london.file = `london-${london.sha256}.json`;
    await writeFile(resolve(input.root, london.file), bytes);
    await input.save();
    await expect(stage()).rejects.toThrow("London includes an LB Camden row");
  },
);

test(
  "an over-budget candidate still has a report and fails the Pages gate",
  { timeout: 45_000 },
  async ({ onTestFinished }) => {
    const { stage, cwd, publicData, baseline } = await fixture(onTestFinished);
    const candidate = await stage();
    // A sparse file simulates a full host without materialising a gigabyte of test data.
    const file = resolve(candidate, "public", "future-release.bin");
    await writeFile(file, "");
    await truncate(file, 995_000_001);
    const report = await changeReport(baseline, await catalogue(resolve(candidate, "public/data")));
    expect(report.budget.exceeded).toBe(true);
    const api = await run(process.execPath, [refresh, "--target", "api", "--compare", candidate], {
      cwd,
    });
    expect(api.stdout).toBe(JSON.stringify(report, null, 2) + "\n");
    expect(api.stderr).toContain("Stage only on the API host");
    await expect(
      run(process.execPath, [refresh, "--target", "other", "--compare", candidate], { cwd }),
    ).rejects.toThrow("Use --target");
    const comparison = run(process.execPath, [refresh, "--compare", candidate], { cwd });
    await expect(comparison).rejects.toThrow("exceeds the GitHub Pages budget");
    await expect(comparison).rejects.toMatchObject({
      code: 1,
      stdout: JSON.stringify(report, null, 2) + "\n",
    });
    expect((await catalogue(publicData)).sha256).toBe(baseline.sha256);
  },
);
