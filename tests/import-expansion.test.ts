import { describe, expect, it } from "vitest";
import { packMap } from "../scripts/map-pack.ts";
import { packInventory } from "../scripts/pack.ts";
import {
  observedAtSchema,
  preparedReleaseSchema,
  preparedTreeSchema,
  releaseSchema,
  treeSchema,
} from "../src/domain.ts";
import { importInventory } from "../src/import.ts";
import { locationDefinition } from "../src/datasets.ts";

// Synthetic transport fixture. Provider-specific field mappings use acquired-source fixtures.
const atlas = {
  sourceId: "00042",
  idScope: "release",
  tag: "0042",
  scientificName: "Acer campestre",
  commonName: null,
  location: "Test street",
  height: { kind: "range", min: 5, max: 10, unit: "m" },
  crown: { kind: "unknown" },
  circumference: { kind: "unknown" },
  plantingYear: null,
  plantingEstimated: false,
  age: "Mature",
  observedAt: null,
  status: "removed",
  qualityNotes: ["Source diameter category: 10–20; unit not established."],
};
function collection(properties: unknown = atlas, coordinates: unknown = [2.35, 48.85]) {
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { atlas: properties },
        geometry: coordinates === null ? null : { type: "Point", coordinates },
      },
    ],
  };
}
it("preserves explicit measurements, status, source identity and original uncertainty", () => {
  const [tree] = importInventory("paris", collection());
  expect(tree).toMatchObject({ ...atlas, dataset: "paris", position: [2.35, 48.85] });
  expect(tree?.circumference).toEqual({ kind: "unknown" });
});
it("retains unlocated source records without inventing a position", () => {
  expect(importInventory("berlin", collection(atlas, null))[0]?.position).toBeNull();
});
it("rejects incomplete normalization, unknown fields and invalid positions", () => {
  expect(() => importInventory("paris", collection({ sourceId: "1" }))).toThrow(/Invalid input/u);
  expect(() => importInventory("paris", collection({ ...atlas, diameter: 12 }))).toThrow(
    /Unrecognized key/u,
  );
  expect(() => importInventory("paris", collection(atlas, [200, 95]))).toThrow(/Too big/u);
});
it("rejects repeated identities in a source without confusing IDs in separate cities", () => {
  const input = collection();
  input.features.push(...input.features);
  expect(() => importInventory("paris", input)).toThrow("Duplicate source identity");
  expect(importInventory("berlin", collection())[0]?.sourceId).toBe("00042");
  expect(importInventory("paris", collection())[0]?.sourceId).toBe("00042");
});
it("registers distinct city and selected-tree collections without implying publication", () => {
  expect(locationDefinition("luxembourg").city).toBe("Luxembourg City");
  expect(locationDefinition("luxembourgnational").city).toContain("remarkable");
});

describe("observation dates", () => {
  const tree = treeSchema.parse({ ...atlas, dataset: "nantes", position: [2.35, 48.85] });
  const release = { version: 1, dataset: tree.dataset, release: "nantes-test" };

  it.each(["1900-01-01", "1970-01-01", "2000-02-29", "2100-12-31", null])(
    "preserves %s during import and packing",
    (observedAt) => {
      const trees = importInventory("nantes", collection({ ...atlas, observedAt }));
      expect(trees).toEqual([{ ...tree, observedAt }]);
      expect(preparedReleaseSchema.parse({ ...release, trees }).trees).toEqual(trees);
      expect(() => packInventory(tree.dataset, release.release, trees)).not.toThrow();
    },
  );

  it.each([
    "0202-05-01",
    "0000-01-01",
    "1899-12-31",
    "2101-01-01",
    "1900-02-29",
    "2023-02-30",
    "2023",
    "2023-10",
    "2024-05-01 trailing",
  ])("rejects %s on import, in unlocated detail records and in map leaves", (observedAt) => {
    const invalid = { ...tree, observedAt };
    expect(observedAtSchema.safeParse(observedAt).success).toBe(false);
    expect(preparedTreeSchema.safeParse(invalid).success).toBe(false);
    expect(preparedReleaseSchema.safeParse({ ...release, trees: [invalid] }).success).toBe(false);
    expect(() => importInventory("nantes", collection({ ...atlas, observedAt }))).toThrow(
      /observedAt/u,
    );
    expect(() =>
      packInventory(tree.dataset, release.release, [{ ...invalid, position: null }]),
    ).toThrow(/observedAt/u);
    expect(() => packMap(tree.dataset, release.release, [invalid])).toThrow(/observedAt/u);
  });

  it("keeps the original observation date readable in archived Geneva releases", () => {
    const legacy = { ...tree, dataset: "geneva", observedAt: "0224-04-11" };
    const archive = {
      version: 1,
      dataset: "geneva",
      release: "geneva-d4250459b8e3aba6",
      trees: [legacy],
    };
    expect(releaseSchema.parse(archive)).toEqual(archive);
    expect(preparedReleaseSchema.safeParse(archive).success).toBe(false);
  });
});
