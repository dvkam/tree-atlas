import { readFile, readdir } from "node:fs/promises";
import { expect, test } from "vitest";
import { datasetSchema, manifestSchema } from "../src/domain.ts";
import { measurementQuality } from "../src/measurement-quality.ts";
import { qualityCard } from "../src/quality-card.ts";
import { collectPublished } from "../scripts/quality.ts";

const root = "public/data";
async function read(path: string): Promise<unknown> {
  return JSON.parse(await readFile(root + "/" + path, "utf8"));
}
async function load(release: string) {
  const dataset = datasetSchema.parse(await read("releases/" + release + "/dataset.json"));
  expect(dataset.release).toBe(release);
  const card = qualityCard(await read("quality-v1/" + release + ".json"), dataset);
  return { dataset, card };
}

test("every published and saved version has a matching card", async () => {
  const releases = await readdir(root + "/releases");
  const files = await readdir(root + "/quality-v1");
  expect(files.sort()).toEqual(releases.map((x) => x + ".json").sort());
  for (const release of releases) await load(release);
});

test("observation counts reject mismatched releases and impossible dates", async () => {
  const { dataset, card } = await load("geneva-663e5b8b85115d98");
  expect(() => qualityCard({ ...card, release: "other" }, dataset)).toThrow(/Quality totals/u);
  expect(() => qualityCard({ ...card, observed: dataset.count + 1 }, dataset)).toThrow(
    /Quality totals/u,
  );
  expect(() => qualityCard({ ...card, last: "2220-01-01" }, dataset)).toThrow(/Quality totals/u);
  expect(() =>
    qualityCard({ ...card, crown: { ...card.crown, usable: card.records + 1 } }, dataset),
  ).toThrow(/Quality totals/u);
  const old = await load("geneva-d4250459b8e3aba6");
  expect(old.card.invalidDates).toBe(1);
  expect(card.invalidDates).toBe(0);
});

test("published counts agree with the compressed detail records", async () => {
  const { dataset, card } = await load("brussels-b79c097eeb2858a8");
  expect(await collectPublished(root, dataset)).toEqual(card);
});

test("coverage distinguishes missing positions, publisher-only status and no observation", async () => {
  const manifest = manifestSchema.parse(await read("manifest.json"));
  const cities = await Promise.all(manifest.datasets.map((d) => load(d.release)));
  expect(cities.reduce((sum, { card }) => sum + card.records - card.located, 0)).toEqual(
    manifest.datasets.reduce((sum, d) => sum + d.count - (d.locatedCount ?? d.count), 0),
  );
  const bordeaux = await load("bordeaux-e67ded524023a45c");
  expect(bordeaux.card.publisherOnly).toBeGreaterThan(0);
  expect(bordeaux.card.unknown).toBe(0);
});

test("use comparable units and flag only measurements known to exceed the limit", () => {
  expect(measurementQuality("height", { kind: "unknown" })).toBe("unknown");
  expect(measurementQuality("height", { kind: "value", unit: "m", value: 100 })).toBe("usable");
  expect(measurementQuality("crown", { kind: "value", unit: "cm", value: 10001 })).toBe("suspect");
  expect(measurementQuality("circumference", { kind: "value", unit: "cm", value: 3000 })).toBe(
    "usable",
  );
  expect(measurementQuality("circumference", { kind: "over", unit: "m", value: 30 })).toBe(
    "suspect",
  );
  expect(measurementQuality("height", { kind: "range", unit: "m", min: 90, max: 105 })).toBe(
    "usable",
  );
  expect(measurementQuality("height", { kind: "range", unit: "m", min: 101, max: 110 })).toBe(
    "suspect",
  );
});

test("the three reviewed inventories retain their original screened fields", async () => {
  const expected = [
    ["madrid-a6c3adb89d4d037e", 4, 0, 1],
    ["florence-47ebe6da106bc6ce", 0, 0, 14],
    ["vienna-2925984ab1dd6276", 0, 0, 2],
  ] as const;
  for (const [release, height, crown, circumference] of expected) {
    const { card } = await load(release);
    expect([card.height.suspect, card.crown.suspect, card.circumference.suspect]).toEqual([
      height,
      crown,
      circumference,
    ]);
  }
});
