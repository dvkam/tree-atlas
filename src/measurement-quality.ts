import type { Measurement } from "./domain.ts";

export const dimensions = ["height", "crown", "circumference"] as const;
export type Dimension = (typeof dimensions)[number];

// Screening only. Preserve the publisher's number and units, including class boundaries.
export function measurementQuality(field: Dimension, value: Measurement) {
  if (value.kind === "unknown") return "unknown";
  const limitMetres = field === "circumference" ? 30 : 100;
  const limit = value.unit === "cm" ? limitMetres * 100 : limitMetres;
  const suspect =
    value.kind === "range"
      ? value.min > limit
      : value.kind === "over"
        ? value.value >= limit
        : value.value > limit;
  return suspect ? "suspect" : "usable";
}
