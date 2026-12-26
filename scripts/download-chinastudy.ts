// The two reviewed ODbL subsets are fixed snapshots. Rebuild them separately
// from the original PBFs with scripts/china-samples/rebuild.py before updating.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { auditMunicipal } from "./download-municipal.ts";
import type { MunicipalFeature } from "./municipal.ts";
import { contains } from "../src/domain.ts";
import type { Bounds, Position } from "../src/domain.ts";

const digest = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");
const text = z.string().min(1);
const extract = z.object({
  attribution: text,
  license: z.literal("https://opendatacommons.org/licenses/odbl/1-0/"),
  source: z.url(),
  sourceSha256: z.string().length(64),
  relations: z.record(text, text),
  allTreeNodes: z.int().positive(),
  multipleSpecies: z.array(z.int()),
  rows: z.array(
    z.tuple([
      z.string().regex(/^[1-9]\d*$/u),
      z.int().positive(),
      z.number(),
      z.number(),
      text,
      text,
      text.nullable(),
      text.nullable(),
    ]),
  ),
});
const samples: {
  id: "beijing" | "guangzhou";
  count: number;
  hash: string;
  retrievedAt: string;
  bounds: Bounds;
  coverage: string;
}[] = [
  {
    id: "beijing",
    count: 369,
    hash: "f429a8623dc014e4fd10671458bf7145817a51406ac393569d48b6ee90f20d37",
    retrievedAt: "2026-12-26T21:52:46.236Z",
    bounds: [115.9, 39.7, 116.7, 40.3],
    coverage:
      "Community map sample in Dongcheng, Fengtai, Haidian and Chaoyang only. Most records cluster in Fengtai. One multi-species label excluded.",
  },
  {
    id: "guangzhou",
    count: 695,
    hash: "6d4fe70a1fc92d9a0558eaa2f2efcd40059c6c2ed7c2cad1d047e8a508a385f5",
    retrievedAt: "2026-12-26T21:52:34.281Z",
    bounds: [113, 22.7, 113.8, 23.5],
    coverage:
      "Community map sample inside the mapped Guangzhou boundary. Most points come from a few densely mapped sites.",
  },
];
const root = resolve("data/raw");
await mkdir(root, { recursive: true });
const sources = [];
for (const { id, count, hash, retrievedAt, bounds, coverage } of samples) {
  const bytes = await readFile(new URL("../data/community-maps/" + id + ".json", import.meta.url));
  if (digest(bytes) !== hash) throw Error("Unreviewed community sample: " + id);
  const data = extract.parse(JSON.parse(bytes.toString("utf8")));
  if (data.rows.length !== count) throw Error("Incorrect community sample size");
  const coordinates = new Set<string>();
  const features = data.rows.map(
    ([sourceId, , x, y, region, scientificName, commonName, tag]): MunicipalFeature => {
      const point: Position = [x, y];
      const key = x + "," + y;
      if (
        !contains(bounds, point) ||
        coordinates.has(key) ||
        !Object.values(data.relations).includes(region) ||
        /[+;]/u.test(scientificName)
      )
        throw Error("Check mapped tree " + sourceId);
      coordinates.add(key);
      const qualityNotes = [
        "Community map record. Species and position have not been independently surveyed.",
      ];
      if (commonName)
        qualityNotes.push(
          "The displayed name is the map label and may identify one particular tree.",
        );
      if (["9961790550", "9961790549"].includes(sourceId))
        qualityNotes.push("Another mapped tree with a different name is less than one metre away.");
      if (sourceId === "13872163748")
        qualityNotes.push(
          "The map reference differs from its linked heritage page. Registry identity is unconfirmed.",
        );
      return {
        type: "Feature",
        geometry: { type: "Point", coordinates: point },
        properties: {
          atlas: {
            sourceId,
            idScope: "release",
            scientificName,
            commonName,
            tag,
            location: region,
            height: { kind: "unknown" },
            crown: { kind: "unknown" },
            circumference: { kind: "unknown" },
            observedAt: null,
            plantingYear: null,
            plantingEstimated: false,
            age: null,
            status: "unknown",
            qualityNotes,
          },
        },
      };
    },
  );
  const bbox = auditMunicipal(features);
  const serialized = JSON.stringify({ type: "FeatureCollection", features });
  const sha256 = digest(serialized);
  const file = id + "-" + sha256.slice(0, 16) + ".json";
  await writeFile(resolve(root, file), serialized);
  sources.push({
    id,
    count,
    file,
    sha256,
    bbox,
    retrievedAt,
    scope: "study",
    url: "https://www.openstreetmap.org/copyright",
    licence: "ODbL 1.0",
    licenceUrl: data.license,
    attribution: data.attribution,
    coverage:
      coverage +
      " Only individual tree nodes with a species label are included. These are contributor identifications, not a city census. No survey date or condition is inferred.",
    coordinateReferenceSystem: "OSM WGS84 longitude, latitude. No datum conversion.",
    distribution: data.source,
    distributionSha256: data.sourceSha256,
    sampleSha256: hash,
    relations: data.relations,
    allTreeNodes: data.allTreeNodes,
    excludedMixedNames: data.multipleSpecies,
  });
}
const temporary = resolve(root, "chinastudy-" + process.pid + ".tmp");
await writeFile(temporary, JSON.stringify({ sources }, null, 2), { flag: "wx" });
await rename(temporary, resolve(root, "chinastudy-provenance.json"));
