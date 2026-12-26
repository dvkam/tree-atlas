import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { statusLabel, treeSchema } from "../src/domain.ts";
import { importInventory, observationDate } from "../src/import.ts";
import { bordeauxStatus, preparedAdapters } from "../src/import-status.ts";
import { sourceSettings } from "../scripts/source-settings.ts";

const fixtures = z
  .object({
    bordeaux: z.array(
      z.object({
        type: z.literal("Feature"),
        geometry: z.unknown(),
        properties: z.record(z.string(), z.unknown()),
      }),
    ),
    geneva: z.unknown(),
  })
  .parse(
    JSON.parse(
      await readFile(new URL("./fixtures/status-and-dates.json", import.meta.url), "utf8"),
    ),
  );
// The downloader is untyped JavaScript: a computed specifier keeps it out of the TypeScript
// program, and its exports are checked before use.
const southDownloader = "../scripts/download-expansion-south.mjs";
const south = z
  .object({
    ods: z.array(z.looseObject({ city: z.string() })),
    atlas: z.custom<
      (properties: Record<string, unknown>, config: unknown, index: number) => unknown
    >((value) => typeof value === "function"),
  })
  .parse(await import(southDownloader));

describe("Bordeaux publisher status", () => {
  // Rows keep the atlas baked on 26 October 2026 (status "unknown" for every record), so this
  // also proves the prepare-time adapter re-normalises stored raw properties without a download.
  const trees = importInventory("bordeaux", {
    type: "FeatureCollection",
    features: fixtures.bordeaux,
  });
  it("maps living, stump, dead and planned records without merging dead into removed", () => {
    expect(trees.map((tree) => [tree.sourceId, tree.status, tree.sourceStatus])).toEqual([
      ["229750", "existing", "VIVANT"],
      ["2009", "unknown", "VIVANT"],
      ["5123", "removed", "SOUCHE"],
      ["25996", "removed", "SOUCHE"],
      ["8422", "unknown", "MORT"],
      ["43929", "unknown", "MORT"],
      ["234184", "unknown", "PROJET"],
    ]);
    const notes = (id: string) => trees.find((tree) => tree.sourceId === id)?.qualityNotes ?? [];
    expect(notes("2009")).toContain(
      "Publisher status VIVANT (living) conflicts with the recorded disappearance date 2017-11-23; status is left unknown. Disappearance cause: PROJET.",
    );
    expect(notes("5123").join(" ")).toContain("Disappearance cause: ETAT_PHYTOSANITAIRE.");
    expect(notes("8422").join(" ")).toContain("dead tree, possibly still standing");
    expect(notes("234184").join(" ")).toContain("planned planting");
  });
  it("keeps identities, positions, names and the original raw notes", () => {
    for (const [index, tree] of trees.entries()) {
      const raw = fixtures.bordeaux[index];
      const baked = z
        .object({ sourceId: z.string(), scientificName: z.string().nullable() })
        .extend({ qualityNotes: z.array(z.string()) })
        .parse(raw?.properties["atlas"]);
      expect(tree.sourceId).toBe(baked.sourceId);
      expect(tree.scientificName).toBe(baked.scientificName);
      expect(tree.qualityNotes?.slice(0, baked.qualityNotes.length)).toEqual(baked.qualityNotes);
      expect(tree.position).toEqual(
        z.object({ coordinates: z.tuple([z.number(), z.number()]) }).parse(raw?.geometry)
          .coordinates,
      );
    }
  });
  it("is idempotent and matches what the real downloader now bakes", () => {
    const config = south.ods.find((source) => source.city === "bordeaux");
    for (const [index, feature] of fixtures.bordeaux.entries()) {
      const { atlas: _baked, ...properties } = feature.properties;
      const downloaded = z
        .object(treeSchema.shape)
        .omit({ dataset: true, position: true })
        .parse(south.atlas(properties, config, index));
      const prepared = trees[index];
      expect(downloaded.status).toBe(prepared?.status);
      expect(downloaded.sourceStatus).toBe(prepared?.sourceStatus);
      const adapter = preparedAdapters.bordeaux;
      if (adapter === undefined) throw new Error("Missing Bordeaux adapter");
      expect(adapter(adapter(downloaded, properties), properties)).toEqual(
        adapter(downloaded, properties),
      );
    }
  });
  it("leaves an unrecognised or empty status unknown", () => {
    expect(bordeauxStatus({ statut: "ABATTU" })).toMatchObject({
      status: "unknown",
      sourceStatus: "ABATTU",
    });
    expect(bordeauxStatus({ statut: null })).toEqual({
      status: "unknown",
      notes: ["Publisher status (statut) is empty."],
    });
  });
});

describe("status schema and display", () => {
  it("accepts records without sourceStatus, as in every older release", () => {
    const old = treeSchema.parse({
      ...treeSchema.parse(
        importInventory("bordeaux", { type: "FeatureCollection", features: fixtures.bordeaux })[0],
      ),
      sourceStatus: undefined,
    });
    expect(old.sourceStatus).toBeUndefined();
    expect(() => treeSchema.parse({ ...old, sourceStatus: "" })).toThrow(/too_small/u);
  });
  it("labels the publisher status where the normalised status cannot express it", () => {
    expect(statusLabel({ status: "unknown" })).toBe("Not recorded");
    expect(statusLabel({ status: "removed" })).toBe("removed");
    expect(statusLabel({ status: "unknown", sourceStatus: "MORT" })).toBe("Publisher status: MORT");
    expect(statusLabel({ status: "existing", sourceStatus: "VIVANT" })).toBe(
      "existing (publisher status: VIVANT)",
    );
  });
  it("records a normalization revision for every prepare-time adapter", () => {
    for (const id of Object.keys(preparedAdapters))
      expect(sourceSettings[z.enum(["bordeaux"]).parse(id)]?.normalization).toBeTruthy();
  });
});

describe("Geneva observation dates", () => {
  const trees = importInventory("geneva", fixtures.geneva);
  it("keeps the two implausible published dates unknown with the source timestamp", () => {
    expect(trees.map((tree) => [tree.sourceId, tree.observedAt])).toEqual([
      ["392600", null],
      ["390745", null],
      ["214933", "2025-06-11"],
    ]);
    expect(trees[0]?.qualityNotes).toEqual([
      "Source observation date 0202-11-08T00:00:00Z (year 202) is outside the supported range (1900–2100); kept as unknown. Source timestamp: -55765843200000.",
    ]);
    expect(trees[1]?.qualityNotes?.[0]).toContain("0224-04-11T00:00:00Z (year 224)");
    expect(trees[2]?.qualityNotes).toBeUndefined();
    // Other fields are unchanged by the qualification.
    expect(trees[0]).toMatchObject({ plantingYear: 2024, status: "existing", tag: "SEVE_392600" });
  });
  it("never emits a malformed or extended-year date", () => {
    expect(observationDate(null)).toEqual({ date: null, note: null });
    expect(observationDate(Date.UTC(1900, 0, 1)).date).toBe("1900-01-01");
    expect(observationDate(Date.UTC(1899, 11, 31)).date).toBeNull();
    expect(observationDate(Date.UTC(2100, 11, 31)).date).toBe("2100-12-31");
    expect(observationDate(Date.UTC(2101, 0, 1)).date).toBeNull();
    // toISOString() writes year 10000 as "+010000-01-01T…"; slicing it would publish "+010000-01".
    const far = observationDate(Date.UTC(10000, 0, 1));
    expect(far.date).toBeNull();
    expect(far.note).toContain("year 10000");
    expect(() => observationDate("2024-01-01")).toThrow(/expected number/u);
  });
});
