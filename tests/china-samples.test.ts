import { readFile, readdir } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { z } from "zod";
import { expect, test } from "vitest";
import { cityDirectory, cityShortcuts } from "../src/city-directory.ts";
import { manifestSchema, preparedTreeSchema } from "../src/domain.ts";

const manifest = manifestSchema.parse(
  JSON.parse(await readFile("public/data/manifest.json", "utf8")),
);
const directory = cityDirectory(manifest.datasets);
const sampleSchema = z.object({
  allTreeNodes: z.int(),
  rows: z.array(
    z.tuple([
      z.string(),
      z.int(),
      z.number(),
      z.number(),
      z.string(),
      z.string(),
      z.string().nullable(),
      z.string().nullable(),
    ]),
  ),
});
for (const [id, submitted, count, distinct, tags, labels, aliases] of [
  ["beijing", 1952, 369, 34, 0, 25, ["北京", "北京市", "Peking"]],
  ["guangzhou", 5539, 695, 11, 80, 15, ["广州", "廣州", "Canton"]],
] as const) {
  test(
    id + " preserves the separate ODbL sample and names, without guessing survey dates",
    async () => {
      const dataset = manifest.datasets.find((d) => d.id === id);
      if (!dataset) throw Error("missing sample");
      expect(dataset).toMatchObject({
        scope: "study",
        count,
        locatedCount: count,
        license: "ODbL 1.0",
      });
      expect(dataset.attribution).toContain("© OpenStreetMap contributors");
      for (const name of aliases)
        expect(cityShortcuts(directory, name).matches[0]?.dataset.id).toBe(id);
      const sample = sampleSchema.parse(
        JSON.parse(await readFile("data/community-maps/" + id + ".json", "utf8")),
      );
      expect(sample.allTreeNodes).toBe(submitted);
      const rows = new Map(sample.rows.map((r) => [r[0], r]));
      expect(rows.size).toBe(count);
      expect(new Set(sample.rows.map((r) => r[5])).size).toBe(distinct);
      expect(sample.rows.filter((r) => r[7])).toHaveLength(tags);
      expect(sample.rows.filter((r) => r[6])).toHaveLength(labels);
      expect(rows.has("9907368439")).toBe(false);
      const root = "public/data/releases/" + dataset.release + "/";
      for (const file of await readdir(root)) {
        if (!/^detail-\d+\.bin$/u.test(file)) continue;
        const { trees } = z
          .object({ trees: z.array(preparedTreeSchema) })
          .parse(JSON.parse(gunzipSync(await readFile(root + file)).toString()));
        for (const t of trees) {
          const row = rows.get(t.sourceId);
          if (!row) throw Error("Unexpected or duplicate tree");
          expect(t).toMatchObject({
            dataset: id,
            idScope: "release",
            position: [row[2], row[3]],
            location: row[4],
            scientificName: row[5],
            commonName: row[6],
            tag: row[7],
            status: "unknown",
            observedAt: null,
            plantingYear: null,
            height: { kind: "unknown" },
            crown: { kind: "unknown" },
            circumference: { kind: "unknown" },
          });
          rows.delete(t.sourceId);
        }
      }
      expect(rows.size).toBe(0);
    },
  );
}
