import { describe, expect, it } from "vitest";
import { hitRadius, mouseHitRadius, nearestDot, touchHitRadius } from "./map-hit.ts";

describe("tree dot hit testing", () => {
  const dots = [
    { x: 100, y: 100, item: "a" },
    { x: 120, y: 100, item: "b" },
    { x: 300, y: 300, item: "c" },
  ];
  it("picks the nearest dot, not the first or last drawn", () => {
    expect(nearestDot(dots, 108, 100, touchHitRadius)).toBe("a");
    expect(nearestDot(dots, 112, 100, touchHitRadius)).toBe("b");
    expect(nearestDot(dots, 110, 100, touchHitRadius)).toBe("a");
  });
  it("honours the radius for touch and mouse", () => {
    expect(nearestDot(dots, 300, 322, touchHitRadius)).toBe("c");
    expect(nearestDot(dots, 300, 323, touchHitRadius)).toBeNull();
    expect(nearestDot(dots, 306, 300, mouseHitRadius)).toBe("c");
    expect(nearestDot(dots, 307, 300, mouseHitRadius)).toBeNull();
    expect(nearestDot([], 0, 0, touchHitRadius)).toBeNull();
  });
  it("uses the pointer type when the event has one", () => {
    expect(hitRadius(undefined, true)).toBe(touchHitRadius);
    expect(hitRadius(undefined, false)).toBe(mouseHitRadius);
    expect(hitRadius(new Event("click"), true)).toBe(touchHitRadius);
  });
});
