// Optional second representation for a single immutable release. Run with Node 26.
// Fit every coefficient from our existing coordinates. No projection library,
// third-party shift tables, upstream downloads or changes to the archive.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { cell, estimate, tableSize, restoreGrid } from "../src/grid-geometry.ts";
import { decodeCoordinates } from "../src/index-codec.ts";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const original = readFileSync("public/data/releases/london-316fa121a19059da/geometry.bin");
const source = gunzipSync(original);
const count = source.length / 16;
const coords = decodeCoordinates(source, count);

function grid(lon, lat) {
  // Quadratic learned from this release. Residuals, not the projection, define the final coordinates.
  const a = lon,
    b = lat - 51.5;
  const e =
    30000 -
    99 +
    Math.round(
      8918.033 - 3038.817 * b - 21.346 * b * b + 69404.871 * a - 1520.149 * a * b - 2.654 * a * a,
    );
  const n =
    25000 +
    78 +
    Math.round(
      -208.322 + 111199.877 * b + 8.128 * b * b + 1896.667 * a - 9.594 * a * b + 474.555 * a * a,
    );
  if (e < 0 || n < 0 || e >= 60000 || n >= 48000) throw Error("point outside grid");
  return [e, n];
}

function fit(points, table, at) {
  const len = points.length;
  const m = Array.from({ length: 12 }, () => new Float64Array(len));
  for (let i = 0; i < len; i++) {
    const [e, n, lon, lat] = points[i];
    const x = ((e % 1000) - 500) / 1000,
      y = ((n % 1000) - 500) / 1000;
    const basis = [
      1,
      y,
      y * y,
      y * y * y,
      x,
      x * y,
      x * y * y,
      x * x,
      x * x * y,
      x * x * x,
      lon,
      lat - 51.5,
    ];
    for (let k = 0; k < 12; k++) m[k][i] = basis[k];
  }
  // Householder QR, pivoting only within the model columns.
  const order = Array.from({ length: 10 }, (_, i) => i);
  let rank = 0;
  for (let k = 0; k < Math.min(len, 10); k++) {
    let best = -1,
      pivot = k;
    for (let j = k; j < 10; j++) {
      let sum = 0;
      for (let i = k; i < len; i++) sum += m[j][i] ** 2;
      if (sum > best) {
        pivot = j;
        best = sum;
      }
    }
    if (best < 1e-14) break;
    [m[pivot], m[k]] = [m[k], m[pivot]];
    [order[pivot], order[k]] = [order[k], order[pivot]];
    const v = m[k],
      alpha = v[k] < 0 ? Math.sqrt(best) : -Math.sqrt(best);
    v[k] -= alpha;
    const div = -alpha * v[k];
    for (let j = k + 1; j < 12; j++) {
      const target = m[j];
      let dot = 0;
      for (let i = k; i < len; i++) dot += v[i] * target[i];
      dot /= div;
      for (let i = k; i < len; i++) target[i] -= dot * v[i];
    }
    v[k] = alpha;
    rank++;
  }
  for (let axis = 0; axis < 2; axis++) {
    const offset = at + axis * 10;
    for (let i = rank - 1; i >= 0; i--) {
      let residual = m[10 + axis][i];
      for (let j = i + 1; j < rank; j++) residual -= m[j][i] * table[offset + order[j]];
      table[offset + order[i]] = residual / m[i][i];
    }
  }
}

const groups = new Map(),
  table = new Float64Array(tableSize);
for (let i = 0; i < count; i++) {
  const lon = coords[2 * i],
    lat = coords[2 * i + 1];
  const [e, n] = grid(lon, lat),
    key = cell(e, n);
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push([e, n, lon, lat]);
}
for (const [at, points] of groups) fit(points, table, at);
groups.clear();

const numbers = new DataView(new ArrayBuffer(16));
function zigzag(prediction, actual) {
  numbers.setFloat64(0, prediction, true);
  numbers.setFloat64(8, actual, true);
  const delta =
    (numbers.getUint32(12, true) - numbers.getUint32(4, true)) * 4294967296 +
    numbers.getUint32(8, true) -
    numbers.getUint32(0, true);
  const code = delta < 0 ? -2 * delta - 1 : delta * 2;
  if (!Number.isSafeInteger(code)) throw Error("correction overflow");
  return code;
}
const bytes = Buffer.alloc(table.byteLength + 21 * count);
for (let i = 0; i < tableSize; i++) bytes.writeDoubleLE(table[i], i * 8);
let offset = table.byteLength + 5 * count;
function variable(code) {
  while (code >= 128) {
    bytes[offset++] = (code % 128) + 128;
    code = Math.floor(code / 128);
  }
  bytes[offset++] = code;
}
let prev = 0;

for (let axis = 0; axis < 2; axis++) {
  for (let i = 0; i < count; i++) {
    const lon = coords[2 * i],
      lat = coords[2 * i + 1];
    const [e, n] = grid(lon, lat);
    const p = table.byteLength + i;
    const predicted = estimate(table, cell(e, n) + axis * 10, e, n);
    if (axis === 0) {
      const code = zigzag(predicted, lon);
      bytes[p] = e - prev;
      bytes[p + count] = (e - prev) >> 8;
      prev = e;
      bytes[p + count * 2] = n;
      bytes[p + count * 3] = n >> 8;
      bytes[p + count * 4] = code;
      variable(Math.floor(code / 256));
    } else variable(zigzag(predicted + 51.5, lat));
  }
}
const packed = bytes.subarray(0, offset);

const zipped = gzipSync(packed, { level: 9 });
console.log("compressed", original.length, zipped.length, sha(original), sha(zipped), sha(coords));
const raw = gunzipSync(zipped);
const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
const out = restoreGrid(buf, count);
if (sha(out) !== sha(coords)) throw Error("bit mismatch");
const dir = "public/data/accelerators/london-" + sha(zipped).slice(0, 16);
mkdirSync(dir, { recursive: true });
writeFileSync(dir + "/geometry.bin", zipped);
