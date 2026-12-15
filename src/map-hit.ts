/**
 * Hit distance around a tree dot, in CSS pixels: a 44 px circle for touch, 12 px for a mouse.
 * Dots at the closest zoom are at least 44 px apart (map-groups.ts), so touch circles do not meet.
 */
export const touchHitRadius = 22;
export const mouseHitRadius = 6;

export function hitRadius(event: Event | undefined, coarse: boolean): number {
  if (typeof PointerEvent !== "undefined" && event instanceof PointerEvent)
    return event.pointerType === "mouse" ? mouseHitRadius : touchHitRadius;
  return coarse ? touchHitRadius : mouseHitRadius;
}

/** The dot nearest to (x, y) within `radius`; on a tie, the earlier one. */
export function nearestDot<T>(
  dots: Iterable<{ x: number; y: number; item: T }>,
  x: number,
  y: number,
  radius: number,
): T | null {
  let best: T | null = null;
  let distance = radius;
  for (const dot of dots) {
    const d = Math.hypot(dot.x - x, dot.y - y);
    if (d < distance || (best === null && d === distance)) {
      best = dot.item;
      distance = d;
    }
  }
  return best;
}
