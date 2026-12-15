import { maxMapZoom } from "./index-format.ts";

/** A badge is 44 px wide. Records closer than that share one badge, so badges never overlap. */
export const separationPixels = 44;
export type LocatedRow = { row: number; lon: number; lat: number };
export type MapPart = { rows: number[]; lon: number; lat: number };

function pixels(lon: number, lat: number, zoom: number): [number, number] {
  const size = 256 * 2 ** zoom;
  const sin = Math.sin((lat * Math.PI) / 180);
  return [
    ((lon + 180) / 360) * size,
    (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  ];
}

/**
 * Splits the records of one cluster at the closest zoom into parts whose markers would
 * overlap (single linkage within `separationPixels`). Parts are ordered and identified by their
 * lowest row, so the same records always give the same parts.
 */
export function splitOverlapping(points: readonly LocatedRow[], zoom = maxMapZoom): MapPart[] {
  const located = points.map((point) => ({ point, at: pixels(point.lon, point.lat, zoom) }));
  // Coincident or tightly packed records: one part without pairwise comparisons.
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { at } of located) {
    minX = Math.min(minX, at[0]);
    minY = Math.min(minY, at[1]);
    maxX = Math.max(maxX, at[0]);
    maxY = Math.max(maxY, at[1]);
  }
  if (located.length > 0 && Math.hypot(maxX - minX, maxY - minY) <= separationPixels)
    return [
      {
        rows: points.map((point) => point.row).sort((a, b) => a - b),
        lon: points.reduce((sum, point) => sum + point.lon, 0) / points.length,
        lat: points.reduce((sum, point) => sum + point.lat, 0) / points.length,
      },
    ];
  located.sort((a, b) => a.at[0] - b.at[0] || a.point.row - b.point.row);
  const parent = located.map((_, i) => i);
  const root = (i: number): number => {
    let at = i;
    while (parent[at] !== at) {
      const up = parent[parent[at] ?? at] ?? at;
      parent[at] = up;
      at = up;
    }
    return at;
  };
  for (let i = 0; i < located.length; i++) {
    const a = located[i];
    if (a === undefined) continue;
    for (let j = i + 1; j < located.length; j++) {
      const b = located[j];
      if (b === undefined || b.at[0] - a.at[0] > separationPixels) break;
      if (Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]) <= separationPixels)
        parent[root(j)] = root(i);
    }
  }
  const parts = new Map<number, LocatedRow[]>();
  for (const [i, { point }] of located.entries()) {
    const key = root(i);
    const part = parts.get(key);
    if (part === undefined) parts.set(key, [point]);
    else part.push(point);
  }
  return [...parts.values()]
    .map((members) => ({
      rows: members.map((member) => member.row).sort((a, b) => a - b),
      lon: members.reduce((sum, member) => sum + member.lon, 0) / members.length,
      lat: members.reduce((sum, member) => sum + member.lat, 0) / members.length,
    }))
    .sort((a, b) => (a.rows[0] ?? 0) - (b.rows[0] ?? 0));
}
