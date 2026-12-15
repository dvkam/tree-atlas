import type { Bounds } from "./domain.ts";

/**
 * Converts a map view to search bounds. Latitude is clamped to the poles. Longitude is shifted
 * as a pair, so a view over a copy of the world maps to the same places. A view across the
 * antimeridian keeps the half that contains its centre, because bounds cannot wrap. A view of
 * the whole width is the whole world. Returns null when no part of the world is visible.
 */
export function normalizeViewport(
  west: number,
  south: number,
  east: number,
  north: number,
): Bounds | null {
  const s = Math.max(-90, south);
  const n = Math.min(90, north);
  if (!(s < n) || !(west < east)) return null;
  if (east - west >= 360) return [-180, s, 180, n];
  const shift = Math.round((west + east) / 2 / 360) * 360;
  const w = Math.max(-180, west - shift);
  const e = Math.min(180, east - shift);
  return w < e ? [w, s, e, n] : null;
}
