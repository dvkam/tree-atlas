import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { londonGrid, restoreGrid } from "../src/grid-geometry.ts";
import { decodeCoordinates } from "../src/index-codec.ts";

const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

it("round-trips both IEEE words of every London coordinate in the original order", async () => {
  const count = 1111784;
  const [original, compact] = await Promise.all([
    readFile("public/data/releases/london-316fa121a19059da/geometry.bin"),
    readFile("public/data/" + londonGrid.file),
  ]);
  expect(sha(original)).toBe(londonGrid.source);
  expect(sha(compact)).toBe(londonGrid.hash);
  expect(compact.length).toBeLessThan(original.length / 2);
  const bytes = gunzipSync(compact);
  const restored = restoreGrid(Uint8Array.from(bytes).buffer, count);
  const reference = decodeCoordinates(gunzipSync(original), count);
  expect(Buffer.from(restored.buffer).equals(Buffer.from(reference.buffer))).toBe(true);
  expect(sha(new Uint8Array(restored.buffer))).toBe(londonGrid.coordinates);
  expect(() => restoreGrid(new ArrayBuffer(16), count)).toThrow(RangeError);
}, 20000);
