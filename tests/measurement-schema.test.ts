import { describe, expect, it } from "vitest";
import { measurementSchema, treeSchema } from "../src/domain.ts";

// All 1,818,199 range measurements in the 57 releases published before 15 December 2026 satisfy
// min <= max; the schema now rejects an inverted range at import and when a release is loaded.

const range = (min: number, max: number) => ({ kind: "range", min, max, unit: "m" });

describe("measurement ranges", () => {
  it("accepts ordered and degenerate ranges", () => {
    expect(measurementSchema.safeParse(range(6, 9)).success).toBe(true);
    expect(measurementSchema.safeParse(range(0, 6)).success).toBe(true);
    expect(measurementSchema.safeParse(range(12, 12)).success).toBe(true);
  });

  it("rejects a range whose minimum exceeds its maximum", () => {
    const result = measurementSchema.safeParse(range(9, 6));
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("A range's minimum must not exceed its maximum");
  });

  it("keeps the other measurement kinds unchanged", () => {
    expect(measurementSchema.safeParse({ kind: "unknown" }).success).toBe(true);
    expect(measurementSchema.safeParse({ kind: "value", value: 4, unit: "cm" }).success).toBe(true);
    expect(measurementSchema.safeParse({ kind: "over", value: 24, unit: "m" }).success).toBe(true);
    expect(measurementSchema.safeParse({ kind: "value", value: 0, unit: "cm" }).success).toBe(
      false,
    );
  });

  it("rejects a tree record that carries an inverted range", () => {
    const tree = {
      dataset: "vienna",
      sourceId: "1",
      idScope: "release",
      position: [16.37, 48.21],
      tag: null,
      scientificName: "Tilia cordata",
      commonName: null,
      location: null,
      height: range(6, 9),
      crown: { kind: "unknown" },
      circumference: { kind: "value", value: 120, unit: "cm" },
      plantingYear: null,
      plantingEstimated: false,
      age: null,
      observedAt: null,
      status: "existing",
    };
    expect(treeSchema.safeParse(tree).success).toBe(true);
    expect(treeSchema.safeParse({ ...tree, height: range(9, 6) }).success).toBe(false);
  });
});
