import decimalIndex from "./decimal-geometry.json" with { type: "json" };
import { restoreDecimals } from "./decimal-geometry.ts";
import { digest, readVerifiedAsset } from "./verified-asset.ts";
import { decodeCoordinates } from "./index-codec.ts";

export const londonGrid = {
  source: "422c59eabdb32a363a7bbda55230d0b122150ffc6bedcbc1316ae179374ec90a",
  file: "accelerators/london-ed7aeed777823bd5/geometry.bin",
  hash: "ed7aeed777823bd511b3828979d4a1e12b6eef723893dbd820edc7795c1c3bec",
  coordinates: "48cc6e332c98db28c96de82c9f3a60de5f6ebe27471f70b5a6324e0ba8710a9d",
};

export async function fetchCoordinates(
  base: string,
  asset: { file: string; sha256: string; count: number },
  signal: AbortSignal,
) {
  async function unpack(file: string, sha256: string) {
    const bytes = await readVerifiedAsset(new URL(file, base), sha256, signal);
    const raw = await new Response(
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer();
    signal.throwIfAborted();
    return raw;
  }
  if (
    import.meta.env?.VITE_COMPACT_GEOMETRY !== "0" &&
    asset.sha256 === londonGrid.source &&
    asset.count === 1111784
  ) {
    try {
      const positions = restoreGrid(await unpack(londonGrid.file, londonGrid.hash), asset.count);
      if ((await digest(positions.buffer)) === londonGrid.coordinates) {
        signal.throwIfAborted();
        return positions;
      }
    } catch {
      // Older mounts, damage or storage failures must preserve exact area search.
      signal.throwIfAborted();
    }
  }
  if (import.meta.env?.VITE_INVENTORY_API === "1") {
    const index: Record<string, { hash: string; coordinates: string }> = decimalIndex;
    const compact = index[asset.sha256];
    if (compact) {
      try {
        const path = "accelerators/decimal-" + compact.hash.slice(0, 20) + "/geometry.bin";
        const positions = restoreDecimals(await unpack(path, compact.hash), asset.count);
        if ((await digest(positions.buffer)) === compact.coordinates) {
          signal.throwIfAborted();
          return positions;
        }
      } catch {
        signal.throwIfAborted();
      }
    }
  }
  return decodeCoordinates(new Uint8Array(await unpack(asset.file, asset.sha256)), asset.count);
}

// Fixed-width grid of cubic predictors. A cell is 1,000 m across.
// The predictors are compression hints only. Corrections recover both exact IEEE words.
export const cellWidth = 20;
export const tableSize = 60 * 48 * cellWidth;
export function cell(e: number, n: number): number {
  return (Math.floor(e / 1000) + 60 * Math.floor(n / 1000)) * cellWidth;
}

export function estimate(table: Float64Array, at: number, x: number, y: number): number {
  const a = ((x % 1000) - 500) / 1000;
  const b = ((y % 1000) - 500) / 1000;
  return (
    (table[at] ?? 0) +
    b * ((table[at + 1] ?? 0) + b * ((table[at + 2] ?? 0) + b * (table[at + 3] ?? 0))) +
    a *
      ((table[at + 4] ?? 0) +
        b * ((table[at + 5] ?? 0) + b * (table[at + 6] ?? 0)) +
        a * ((table[at + 7] ?? 0) + b * (table[at + 8] ?? 0) + a * (table[at + 9] ?? 0)))
  );
}

export function restoreGrid(bytes: ArrayBuffer, count: number): Float64Array<ArrayBuffer> {
  const view = new DataView(bytes);
  const table = new Float64Array(tableSize);
  for (let i = 0; i < table.length; i++) table[i] = view.getFloat64(i * 8, true);
  const first = table.byteLength;
  let offset = first + 5 * count;
  function variable(): number {
    let v = 0;
    for (let factor = 1; factor <= 2 ** 49; factor *= 128) {
      const next = view.getUint8(offset++);
      v += (next & 127) * factor;
      if (next < 128) return v;
    }
    throw new Error("Invalid grid correction.");
  }
  const pair = new DataView(new ArrayBuffer(8));
  function exact(prediction: number, correction: number) {
    pair.setFloat64(0, prediction, true);
    const delta = correction % 2 ? -(correction + 1) / 2 : correction / 2;
    const low = pair.getUint32(0, true) + delta;
    pair.setUint32(0, low, true);
    pair.setUint32(4, pair.getUint32(4, true) + Math.floor(low / 4294967296), true);
    return pair.getFloat64(0, true);
  }
  const restored = new Float64Array(count * 2);
  let e = 0;
  for (let i = 0; i < count; i++) {
    const p = first + i;
    e = (e + view.getUint8(p) + (view.getUint8(p + count) << 8)) & 65535;
    const n = view.getUint8(p + 2 * count) + (view.getUint8(p + 3 * count) << 8);
    restored[2 * i] = exact(
      estimate(table, cell(e, n), e, n),
      view.getUint8(p + 4 * count) + variable() * 256,
    );
  }
  e = 0;
  for (let i = 0; i < count; i++) {
    const p = first + i;
    e = (e + view.getUint8(p) + (view.getUint8(p + count) << 8)) & 65535;
    const n = view.getUint8(p + 2 * count) + (view.getUint8(p + 3 * count) << 8);
    restored[2 * i + 1] = exact(estimate(table, cell(e, n) + 10, e, n) + 51.5, variable());
  }
  if (offset !== bytes.byteLength) throw new Error("Invalid grid length.");
  return restored;
}
