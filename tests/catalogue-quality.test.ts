import { readdir, readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { datasetSchema, manifestSchema, observedAtSchema } from "../src/domain.ts";
import type { DatasetId } from "../src/domain.ts";
import { loadInventory } from "../src/inventory.ts";
import type { InventoryQuery } from "../src/index-format.ts";
import { sourceSettings } from "../scripts/source-settings.ts";

// Scans the published bytes of every release, current and archived, for text and date defects
// that schema validation cannot see. Detail JSON is scanned as text, not parsed, to stay fast.
type Findings = { replacement: number; utf8AsLatin1: string[]; badDates: string[] };

/**
 * Archived releases keep their published bytes so saved links reopen the same records. These
 * are the only releases allowed to fail the scan, with their exact findings:
 * - rotterdam-c7e7373fa32c6b81: names decoded as UTF-8 from a windows-1252 WFS (issue #6).
 * - geneva-*: DATE_OBSERVATION years 0202 and 0224 published before qualification (issue #7).
 * A current release must never appear here.
 */
const archivedDefects: Record<string, Partial<Findings>> = {
  "rotterdam-c7e7373fa32c6b81": { replacement: 42455 },
  "geneva-a3456b2d943dc57d": { badDates: ["0202-11-08", "0224-04-11"] },
  "geneva-2fa84782d851f6e7": { badDates: ["0202-11-08", "0224-04-11"] },
  "geneva-0e78b7755592354c": { badDates: ["0202-11-08", "0224-04-11"] },
  "geneva-d4250459b8e3aba6": { badDates: ["0224-04-11"] },
};
/**
 * Publisher-side double encoding found in the raw response itself (valid UTF-8 whose text is
 * "Ã\u0081rbol de fuego"); kept verbatim rather than repaired by guesswork. See the Valencia
 * section of docs/source-apis/valencia.md.
 */
const publisherMojibake: Record<string, string[]> = {
  "valencia-03ff89a4e5877bc5": ["4844209"],
};

const detailFileSchema = z.object({ details: z.array(z.object({ file: z.string() })) });
async function scan(release: string): Promise<Findings & { fetchedAt: string }> {
  const dataset = datasetSchema.parse(
    JSON.parse(await readFile(`public/data/releases/${release}/dataset.json`, "utf8")),
  );
  const top = await readFile(`public/data/${dataset.file}`, "utf8");
  const parsed: unknown = JSON.parse(top);
  const findings: Findings = { replacement: 0, utf8AsLatin1: [], badDates: [] };
  const limit = dataset.fetchedAt.slice(0, 10);
  function inspect(text: string) {
    // Count records (not characters) that contain U+FFFD anywhere.
    if (text.includes("�"))
      for (const record of text.split('{"dataset":'))
        if (record.includes("�")) findings.replacement++;
    if (text.includes("Ã") || text.includes("Â"))
      for (const match of text.matchAll(/"sourceId":"((?:[^"\\]|\\.)*)"[^{]*?[ÃÂ][\u0080-¿]/gu))
        findings.utf8AsLatin1.push(match[1] ?? "");
    for (const match of text.matchAll(/"observedAt":"([^"]*)"/gu)) {
      const value = match[1] ?? "";
      if (!observedAtSchema.safeParse(value).success || value > limit)
        findings.badDates.push(value);
    }
  }
  if (z.object({ trees: z.array(z.unknown()) }).safeParse(parsed).success) {
    inspect(top);
  } else {
    // Limit outstanding reads and retain only one decompressed shard at a time in file order.
    const { details } = detailFileSchema.parse(parsed);
    const batchSize = 16;
    for (let i = 0; i < details.length; i += batchSize) {
      const buffers = await Promise.all(
        details.slice(i, i + batchSize).map(({ file }) => readFile(`public/data/${file}`)),
      );
      for (const buffer of buffers) inspect(gunzipSync(buffer).toString("utf8"));
    }
  }
  findings.badDates.sort();
  return { ...findings, fetchedAt: dataset.fetchedAt };
}

const manifest = manifestSchema.parse(
  JSON.parse(await readFile("public/data/manifest.json", "utf8")),
);
const current = new Set(manifest.datasets.map((dataset) => dataset.release));
const releases = (await readdir("public/data/releases")).sort();

describe("published text and date quality", () => {
  it("allows defects only in named archived releases", () => {
    for (const release of [...Object.keys(archivedDefects), ...Object.keys(publisherMojibake)])
      expect(releases).toContain(release);
    for (const release of Object.keys(archivedDefects)) expect(current.has(release)).toBe(false);
  });

  for (const release of releases)
    it(`${release}: no replacement characters, mojibake or implausible observation dates`, async () => {
      const findings = await scan(release);
      const allowed = archivedDefects[release] ?? {};
      expect({
        replacement: findings.replacement,
        utf8AsLatin1: findings.utf8AsLatin1,
        badDates: findings.badDates,
      }).toEqual({
        replacement: allowed.replacement ?? 0,
        utf8AsLatin1: publisherMojibake[release] ?? [],
        badDates: allowed.badDates ?? [],
      });
    });
});

const base = "https://catalogue-quality.test/data/";
const server = setupServer(
  http.get(`${base}*`, async ({ request }) => {
    const path = new URL(request.url).pathname.slice("/data/".length);
    if (!/^releases\/[a-zA-Z0-9-]+\/[a-zA-Z0-9-]+\.(?:json|bin)$/u.test(path))
      return new HttpResponse(null, { status: 400 });
    try {
      return new HttpResponse(new Uint8Array(await readFile(`public/data/${path}`)));
    } catch {
      return new HttpResponse(null, { status: 404 });
    }
  }),
);
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());
const world: InventoryQuery = {
  q: "",
  area: null,
  viewport: [-180, -90, 180, 90],
  zoom: 0,
  offset: 0,
  limit: 100,
};
function published(id: DatasetId) {
  const dataset = manifest.datasets.find((item) => item.id === id);
  if (dataset === undefined) throw new Error(`Missing ${id}`);
  return dataset;
}

describe("corrected releases of 15 December 2026", () => {
  it("Rotterdam: a complete hybrid-name query finds clean names", async () => {
    const catalogue = await loadInventory(base, published("rotterdam"));
    try {
      const hybrid = catalogue.query({ ...world, q: "PLATANUS × HISPANICA" });
      // 12,654 records carry exactly this name in the 15 December source (see report d1).
      expect(hybrid.total).toBeGreaterThanOrEqual(12654);
      expect(hybrid.items).toHaveLength(100);
      for (const item of hybrid.items)
        expect(item.scientificName ?? "").toMatch(/^PLATANUS × HISPANICA/u);
      expect(catalogue.query({ ...world, q: "SPÄTHS ELS" }).total).toBeGreaterThan(0);
      expect(catalogue.query({ ...world, q: "\uFFFD" }).total).toBe(0);
      const first = hybrid.items[0];
      if (first === undefined) throw new Error("No hybrid record");
      expect((await catalogue.detail(first.sourceId))?.scientificName).toMatch(/×/u);
    } finally {
      catalogue.dispose();
    }
  }, 90_000);

  it("Bordeaux: publisher statuses stay distinct", async () => {
    const report = z
      .object({ sourceStatus: z.record(z.string(), z.record(z.string(), z.number())) })
      .parse(
        JSON.parse(
          await readFile(
            `public/data/releases/${published("bordeaux").release}/report.json`,
            "utf8",
          ),
        ),
      );
    expect(report.sourceStatus).toEqual({
      VIVANT: { existing: 78666, unknown: 194 },
      SOUCHE: { removed: 4930 },
      MORT: { unknown: 900 },
      PROJET: { unknown: 28 },
    });
    const catalogue = await loadInventory(base, published("bordeaux"));
    try {
      expect(await catalogue.detail("8422")).toMatchObject({
        status: "unknown",
        sourceStatus: "MORT",
      });
    } finally {
      catalogue.dispose();
    }
  }, 90_000);

  it("Belfast: opens on the council district and keeps distant rows exact", async () => {
    const belfast = published("belfast");
    expect(belfast.viewBounds).toEqual(sourceSettings.belfast?.view?.bounds);
    expect(belfast.bounds).toEqual([-10.863421, 51.218565, -5.535145, 54.89519]);
    const report = z
      .object({
        view: z.object({ located: z.number(), locatedInside: z.number() }),
        viewOutliers: z.array(
          z.object({
            sourceId: z.string(),
            position: z.tuple([z.number(), z.number()]),
            distanceKm: z.number(),
          }),
        ),
      })
      .parse(
        JSON.parse(await readFile(`public/data/releases/${belfast.release}/report.json`, "utf8")),
      );
    // Most records are near the city on first load; the 28 distant rows share one position.
    expect(report.view.locatedInside / report.view.located).toBeGreaterThan(0.85);
    expect(report.viewOutliers).toHaveLength(28);
    for (const outlier of report.viewOutliers)
      expect(outlier).toMatchObject({ position: [-10.863421, 51.218565], distanceKm: 489.2 });
    const catalogue = await loadInventory(base, belfast);
    try {
      await catalogue.spatialReady;
      const view = belfast.viewBounds;
      if (view === undefined) throw new Error("Missing view");
      expect(catalogue.query({ ...world, area: view }).total).toBe(report.view.locatedInside);
      const distant = await catalogue.detail("54122");
      expect(distant?.position).toEqual([-10.863421, 51.218565]);
      expect(distant?.qualityNotes?.at(-1)).toContain("489.2 km outside the opening view");
    } finally {
      catalogue.dispose();
    }
  }, 90_000);
});
