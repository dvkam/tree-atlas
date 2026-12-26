import { readFile } from "node:fs/promises";
import { expect, it, vi } from "vitest";
import { cityDirectory, cityShortcuts } from "../src/city-directory.ts";
import { datasetSchema } from "../src/domain.ts";
import { loadInventory } from "../src/inventory.ts";
import type { InventoryQuery } from "../src/index-format.ts";

const release = "wuhan-aca1992a1041aa03";
const directory = `public/data/releases/${release}`;
const dataset = datasetSchema.parse(
  JSON.parse(await readFile(`${directory}/dataset.json`, "utf8")),
);
const world: InventoryQuery = {
  q: "",
  area: null,
  viewport: [-180, -90, 180, 90],
  zoom: 0,
  offset: 0,
  limit: 30,
};

it("labels Wuhan as a limited study and accepts both Chinese city spellings", () => {
  expect(dataset).toMatchObject({
    scope: "study",
    count: 30,
    locatedCount: 28,
    city: "Wuhan old tree study",
    country: "China",
    license: "CC BY 4.0",
  });
  for (const name of ["Wǔhàn", "武汉", "武漢市", "中国 武汉"]) {
    expect(cityShortcuts(cityDirectory([dataset]), name).matches[0]?.dataset).toBe(dataset);
  }
});
it("searches all three study species while withholding conflicting locations from the map", async () => {
  const base = "https://wuhan.test/data/";
  const get = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    const prefix = base + "releases/" + release + "/";
    if (!url.startsWith(prefix) || !/^[a-z0-9-]+\.(?:json|bin)$/u.test(url.slice(prefix.length)))
      throw Error("Unexpected asset");
    return new Response(new Uint8Array(await readFile(directory + "/" + url.slice(prefix.length))));
  });
  try {
    const catalogue = await loadInventory(base, dataset);
    try {
      await catalogue.spatialReady;
      const all = catalogue.query(world);
      expect(all.total).toBe(30);
      expect(catalogue.query({ ...world, area: dataset.bounds }).total).toBe(28);
      expect(
        all.items.filter((tree) => tree.position === null).map((tree) => tree.sourceId),
      ).toEqual(["42011100001", "42011100019"]);
      for (const q of [
        "朴树",
        "樟树",
        "柞木",
        "Celtis sinensis",
        "Cinnamomum camphora",
        "Xylosma racemosum",
      ])
        expect(catalogue.query({ ...world, q }).total).toBe(10);
      expect(catalogue.query({ ...world, q: "华科大门" }).total).toBe(1);
      expect(await catalogue.detail("42011600200")).toMatchObject({
        commonName: "朴树",
        location: "黄陂区 · 罗汉寺",
        position: [114.3129649, 30.98649723],
        height: { kind: "value", unit: "m", value: 12.4 },
        crown: { kind: "value", unit: "m", value: 14.63 },
        diameterAtBreastHeight: "87.6 cm at 1.3 m",
        circumference: { kind: "unknown" },
        observedAt: null,
      });
      let low = 0;
      for (const item of all.items) {
        const tree = await catalogue.detail(item.sourceId);
        if (tree?.qualityNotes?.some((note) => note.includes("Low position confidence"))) low++;
      }
      expect(low).toBe(15);
      for (const id of ["42011100001", "42011100019"]) {
        const tree = await catalogue.detail(id);
        expect(tree?.qualityNotes).toContainEqual(expect.stringContaining("withheld"));
      }
    } finally {
      catalogue.dispose();
    }
  } finally {
    get.mockRestore();
  }
});
