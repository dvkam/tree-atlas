import { describe, expect, it } from "vitest";
import { boundsSchema } from "./domain.ts";
import { normalizeViewport } from "./viewport.ts";

describe("map view to search bounds", () => {
  it("keeps an ordinary view unchanged", () => {
    expect(normalizeViewport(16.2, 48.1, 16.5, 48.3)).toEqual([16.2, 48.1, 16.5, 48.3]);
  });

  it("maps a view over another copy of the world back to the same places", () => {
    expect(normalizeViewport(376.2, 48.1, 376.5, 48.3)).toEqual([
      16.19999999999999, 48.1, 16.5, 48.3,
    ]);
    expect(
      normalizeViewport(-703.8, 48.1, -703.5, 48.3)?.map((value) => +value.toFixed(6)),
    ).toEqual([16.2, 48.1, 16.5, 48.3]);
  });

  it("keeps the half that contains the centre when the view crosses the antimeridian", () => {
    expect(normalizeViewport(170, -10, 182, 10)).toEqual([170, -10, 180, 10]);
    expect(normalizeViewport(178, -10, 190, 10)).toEqual([-180, -10, -170, 10]);
    expect(normalizeViewport(-185, -10, -175, 10)).toEqual([-180, -10, -175, 10]);
  });

  it("treats a view wider than the world as the whole world", () => {
    expect(normalizeViewport(-400, -85, 500, 85)).toEqual([-180, -85, 180, 85]);
  });

  it("clamps polar views and reports a view with no visible world", () => {
    expect(normalizeViewport(10, 80, 20, 95)).toEqual([10, 80, 20, 90]);
    expect(normalizeViewport(10, 91, 20, 95)).toBeNull();
    expect(normalizeViewport(10, -95, 20, -91)).toBeNull();
    expect(normalizeViewport(10, 90, 20, 90)).toBeNull();
    expect(normalizeViewport(Number.NaN, 0, 1, 1)).toBeNull();
  });

  it("always yields bounds the search protocol accepts", () => {
    const rejected: unknown[] = [];
    for (let west = -1000; west <= 1000; west += 37.5)
      for (const width of [0.001, 1, 90, 179.9, 359.9, 360, 720])
        for (const [south, north] of [
          [-95, -80],
          [-10, 10],
          [80, 95],
          [-100, 100],
        ] as const) {
          const bounds = normalizeViewport(west, south, west + width, north);
          if (bounds !== null && !boundsSchema.safeParse(bounds).success) rejected.push(bounds);
        }
    expect(rejected).toEqual([]);
  });
});
