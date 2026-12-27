import { readFile } from "node:fs/promises";
import { expect, test, vi } from "vitest";
import { cityDirectory, cityShortcuts } from "../src/city-directory.ts";
import { manifestSchema } from "../src/domain.ts";
import type { InventoryQuery } from "../src/index-format.ts";
import { loadInventory } from "../src/inventory.ts";
import { treeTitle } from "../src/record-format.ts";

const manifest = manifestSchema.parse(
  JSON.parse(await readFile("public/data/manifest.json", "utf8")),
);
const directory = cityDirectory(manifest.datasets);
const world: InventoryQuery = {
  q: "",
  area: null,
  viewport: [-180, -90, 180, 90],
  zoom: 0,
  offset: 0,
  limit: 30,
};

type Session = Awaited<ReturnType<typeof loadInventory>>;

const roadCheck = (key: string) => async (inventory: Session) => {
  expect(inventory.query({ ...world, q: "不明" }).total).toBe(0);
  expect(await inventory.detail(key)).toMatchObject({
    commonName: "ケヤキ",
    height: { kind: "unknown" },
    tag: null,
  });
};

const recordChecks = {
  async seoul(inventory: Session, dataset: { attribution: string }) {
    expect(dataset.attribution).toContain("서울특별시 공공데이터");
    const site = await inventory.detail("01-00012");
    if (!site) throw Error("Missing vacant site");
    expect(treeTitle(site)).toBe("Inventory record");
    expect(site).toMatchObject({ commonName: null, sourceStatus: "공분" });
    expect(await inventory.detail("17-09412")).toMatchObject({
      commonName: null,
      sourceStatus: "(수동)폭염그늘막",
    });
    expect(inventory.query({ ...world, q: "공분" }).total).toBe(0);
    expect(await inventory.detail("14-00268")).toMatchObject({ position: null });
  },
  async taipei(inventory: Session) {
    const tree = await inventory.detail("847");
    expect(tree).toMatchObject({
      circumference: { kind: "value", value: 227, unit: "m" },
      diameterAtBreastHeight: "0.73 m",
    });
    expect(tree?.qualityNotes).toContainEqual(expect.stringContaining("original units"));
    expect(await inventory.detail("4717")).toMatchObject({ position: null });
  },
  async taoyuan(inventory: Session) {
    expect(await inventory.detail("八德區001")).toMatchObject({
      tag: "八德區001",
      location: "八德區",
      commonName: "茄苳",
      scientificName: null,
      height: { kind: "value", value: 10.9, unit: "m" },
    });
  },
  hachioji: roadCheck("028385"),
  machida: roadCheck("000264"),
  async hyderabad(inventory: Session) {
    const tree = await inventory.detail("WWFIN:HATS:202401:P005");
    expect(tree).toMatchObject({ position: null, scientificName: null, observedAt: "2024-02-10" });
    expect(tree?.qualityNotes).toContainEqual(expect.stringContaining("31249.72503"));
  },
  async bengaluru(inventory: Session) {
    expect(await inventory.detail("6898")).toMatchObject({ observedAt: "2026-07-01" });
    expect(await inventory.detail("95086")).toMatchObject({ position: null });
  },
  async chennai(inventory: Session) {
    expect(await inventory.detail("199897")).toMatchObject({ position: null });
  },
  async mumbai(inventory: Session) {
    expect(await inventory.detail("30604")).toMatchObject({
      scientificName: "Ficus racemosa",
      observedAt: "2019-03-04",
    });
  },
  async pune(inventory: Session) {
    expect(await inventory.detail("12705")).toMatchObject({
      scientificName: "Millingtonia hortensis",
      observedAt: "2018-11-25",
    });
  },
};

// Counts and spelling from the downloaded rows, independently of the packed assets.
for (const [id, scope, count, mapped, aliases, q, matches] of [
  ["seoul", "full", 287636, 287635, ["서울특별시", "한국 서울"], "양버즘나무", 43680],
  ["taipei", "full", 3874, 3873, ["臺北市", "台北", "台灣 臺北"], "Ficus microcarpa L. f.", 1539],
  ["taoyuan", "full", 595, 595, ["桃園市", "桃园"], "肯氏南洋杉", 116],
  ["hachioji", "study", 12638, 12638, ["八王子市", "Hachioji"], "野猿街道", 4567],
  ["machida", "study", 5298, 5298, ["町田", "まちだ"], "トウカエデ", 1816],
  ["hyderabad", "study", 753, 398, ["హైదరాబాద్", "حیدرآباد"], "Peltophorum pterocarpum", 95],
  ["bengaluru", "study", 2732, 2730, ["ಬೆಂಗಳೂರು", "Bangalore"], "Pongamia pinnata", 363],
  ["chennai", "study", 516, 515, ["சென்னை", "Madras"], "Azadirachta indica", 98],
  ["mumbai", "study", 1460, 1460, ["मुंबई", "Bombay"], "Ficus religiosa", 189],
  ["pune", "study", 1786, 1786, ["पुणे", "Poona"], "Ficus racemosa", 134],
] as const) {
  test(
    id + " retains its scope, labels, area counts and quality exceptions",
    async () => {
      const dataset = manifest.datasets.find((d) => d.id === id);
      if (!dataset) throw Error("Missing inventory " + id);
      expect(dataset).toMatchObject({ scope, count, locatedCount: mapped });
      for (const alias of aliases) {
        expect(cityShortcuts(directory, alias).matches[0]?.dataset.id).toBe(id);
      }
      const base = "https://asia.test/data/";
      const root = "releases/" + dataset.release + "/";
      const get = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const url = String(input instanceof Request ? input.url : input);
        const file = url.slice((base + root).length);
        if (!url.startsWith(base + root) || !/^[a-z0-9-]+\.(?:json|bin)$/u.test(file))
          throw Error("Unexpected inventory asset " + url);
        return new Response(new Uint8Array(await readFile("public/data/" + root + file)));
      });
      try {
        const inventory = await loadInventory(base, dataset);
        try {
          expect(inventory.query({ ...world, q }).total).toBe(matches);
          await inventory.spatialReady;
          expect(inventory.query(world).total).toBe(count);
          expect(inventory.query({ ...world, area: dataset.bounds }).total).toBe(mapped);
          await recordChecks[id](inventory, dataset);
        } finally {
          inventory.dispose();
        }
      } finally {
        get.mockRestore();
      }
    },
    45000,
  );
}
