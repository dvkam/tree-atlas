// Build accelerators only for source releases for which every binary64 position round trips.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { restoreDecimals } from "../src/decimal-geometry.ts";
import { decodeCoordinates } from "../src/index-codec.ts";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
function encode(points, places) {
  const scale = 10 ** places;
  const low = [Infinity, Infinity];
  const high = [-Infinity, -Infinity];
  for (let i = 0; i < points.length; i++) {
    const x = points[i];
    if (Number.isNaN(x)) continue;
    const value = Math.round(x * scale);
    if (!Number.isSafeInteger(value) || !Object.is(x, value / scale)) return;
    low[i % 2] = Math.min(low[i % 2], value);
    high[i % 2] = Math.max(high[i % 2], value);
  }
  const span = Math.max(high[0] - low[0], high[1] - low[1]);
  if (!Number.isFinite(span) || span >= 4294967295) return;
  const width = Math.ceil(Math.log2(span + 2) / 8);
  const n = points.length / 2;
  const raw = new Uint8Array(18 + points.length * width);
  const view = new DataView(raw.buffer);
  raw[0] = width;
  raw[1] = places;
  for (let axis = 0; axis < 2; axis++) {
    view.setFloat64(2 + axis * 8, low[axis], true);
    for (let row = 0; row < n; row++) {
      const point = points[2 * row + axis];
      const value = Number.isNaN(point) ? -1 : Math.round(point * scale) - low[axis];
      for (let lane = 0; lane < width; lane++)
        raw[18 + (axis * width + lane) * n + row] = value >>> (lane * 8);
    }
  }
  return raw;
}

const catalogue = JSON.parse(readFileSync("public/data/manifest.json"));
const index = {};
let originalTotal = 0,
  compactTotal = 0,
  rows = 0;
for (const d of catalogue.datasets) {
  const path = "public/data/releases/" + d.release + "/geometry.bin";
  let source;
  try {
    source = readFileSync(path);
  } catch (error) {
    if (error.code === "ENOENT") continue;
    throw error;
  }
  if (source.length < 100000) continue;
  const points = decodeCoordinates(gunzipSync(source), d.count);
  for (let places = 0; places <= 12; places++) {
    const raw = encode(points, places);
    if (!raw) continue;
    const bytes = gzipSync(raw, { level: 9 });
    const restored = restoreDecimals(raw.buffer, d.count);
    if (!Buffer.from(restored.buffer).equals(Buffer.from(points.buffer)))
      throw Error("Failed to reproduce " + d.id);
    if (bytes.length > 0.85 * source.length) break;
    const hash = sha(bytes);
    const dir = "public/data/accelerators/decimal-" + hash.slice(0, 20);
    mkdirSync(dir, { recursive: true });
    const file = dir + "/geometry.bin";
    try {
      writeFileSync(file, bytes, { flag: "wx" });
    } catch (error) {
      if (error.code !== "EEXIST" || !readFileSync(file).equals(bytes)) throw error;
    }
    index[sha(source)] = { hash, coordinates: sha(Buffer.from(points.buffer)) };
    originalTotal += source.length;
    compactTotal += bytes.length;
    rows += d.count;
    console.log(d.id, d.count, places, raw[0], source.length, bytes.length);
    break;
  }
}
writeFileSync("src/decimal-geometry.json", JSON.stringify(index, null, 2) + "\n");
console.log({ originalTotal, compactTotal, rows });
