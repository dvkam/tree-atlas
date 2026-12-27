import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { restoreText } from "../src/dense-text.ts";
import londonText from "../src/london-text.json" with { type: "json" };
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

it("reconstructs London text exactly, including all gaps in publisher ID order", async () => {
  const source = await readFile("public/data/releases/london-316fa121a19059da/text.bin");
  const packed = await readFile("public/data/" + londonText.file);
  expect(sha(source)).toBe(londonText.source);
  expect(sha(packed)).toBe(londonText.hash);
  expect(packed.length).toBeLessThan(source.length / 6);
  const restored = restoreText(Uint8Array.from(gunzipSync(packed)).buffer);
  expect(gunzipSync(source).equals(restored)).toBe(true);
  expect(sha(restored)).toBe(londonText.decoded);
  expect(() => restoreText(new ArrayBuffer(16))).toThrow("Unexpected text header");
}, 20000);
