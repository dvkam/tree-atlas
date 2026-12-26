import { expect, it, vi } from "vitest";
import { acquireTokyo, tokyoRows } from "../scripts/download-tokyo.ts";
import { importInventory } from "../src/import.ts";
import { cityDirectory, cityShortcuts } from "../src/city-directory.ts";
import { locationDefinition } from "../src/datasets.ts";

// CP932 header and first row of 東京都建設局, 街路樹（都道：23区）, CC BY 4.0.
// https://catalog.data.metro.tokyo.lg.jp/dataset/t000014d2000000029
// Duplicate and damaged variants below are artificial.
const header = Buffer.from(
  "jveO7SyL5pWqLI73jYIobSksjn2SoyhtKSyKso78KGNtgWosjXOQrYvmLI7tlcoskK6XnZTUjYYsmEiQ/Ja8LJLKj8yTuZhIlrwsjG+TeCyI3JN4DQo=",
  "base64",
);
const row = Buffer.from(
  "g0GDSYNNg4osjYKW2Cw2LjUsMiw3OCyNYIvmLI7ll3aSbpX7k7ksMzE2LJP6lnuLtI7FiVmR5ZBYkPwsi4yKQ4rdksqC6CwxMzkuNzQ1MDcyLDM1LjYyMzg2OA0K",
  "base64",
);
function change(from: string, to: string) {
  return Buffer.from(row.toString("latin1").replace(from, to), "latin1");
}
it("keeps every CP932 record, including co-located repeats, without treating road numbers as tags", () => {
  const features = tokyoRows(Buffer.concat([header, row, row, change("6.5,2,78", "6.5,,")]));
  const trees = importInventory("tokyo", { type: "FeatureCollection", features });
  expect(trees.map((t) => t.sourceId)).toEqual(["000001", "000002", "000003"]);
  expect(trees[0]).toMatchObject({
    idScope: "release",
    commonName: "アオギリ",
    scientificName: null,
    tag: null,
    height: { kind: "value", unit: "m", value: 6.5 },
    crown: { kind: "value", unit: "m", value: 2 },
    circumference: { kind: "value", unit: "cm", value: 78 },
    position: [139.745072, 35.623868],
    location: "港区 · 日本橋芝浦大森線 · 旧海岸通り · 主要地方道316",
    observedAt: null,
    status: "unknown",
  });
  expect(trees.every((t) => t.qualityNotes?.[0]?.includes("share this position"))).toBe(true);
  expect(trees[2]).toMatchObject({
    crown: { kind: "unknown" },
    circumference: { kind: "unknown" },
  });
});
it("fails closed on damaged Japanese, swapped axes and ambiguous dimensions", () => {
  const parse = (sample: Buffer) => () => tokyoRows(Buffer.concat([header, sample]));
  expect(parse(Buffer.from([0x81]))).toThrow(/encoding/iu);
  expect(parse(change("139.745072,35.623868", "35.623868,139.745072"))).toThrow("position");
  expect(parse(change("6.5", "6m"))).toThrow("樹高");
});
it("stops on licence changes and on a truncated file even if the last row is valid", async () => {
  const metadata = (license_id: string) =>
    Response.json({
      success: true,
      result: {
        title: "都道の街路樹",
        organization: { title: "東京都建設局" },
        license_id,
        license_url: "https://creativecommons.org/licenses/by/4.0/deed.ja",
        resources: [
          {
            name: "街路樹（都道：23区）",
            format: "CSV",
            url: "https://www.opendata.metro.tokyo.lg.jp/kensetsu/tokyo_gairoju.csv",
          },
        ],
      },
    });
  const get = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(metadata("closed"))
    .mockResolvedValueOnce(metadata("CC-BY-4.0"))
    .mockResolvedValueOnce(new Response(Buffer.concat([header, row])));
  try {
    await expect(acquireTokyo("unused")).rejects.toThrow("license_id");
    expect(get).toHaveBeenCalledTimes(1);
    await expect(acquireTokyo("unused")).rejects.toThrow("completeness");
  } finally {
    get.mockRestore();
  }
});
it("finds the released city by Japanese and romanised names", () => {
  const tokyo = locationDefinition("tokyo");
  for (const name of ["Tokyo", "Tōkyō", "東京", "東京都", "日本 東京"]) {
    expect(cityShortcuts(cityDirectory([tokyo]), name).matches[0]?.dataset).toBe(tokyo);
  }
});
