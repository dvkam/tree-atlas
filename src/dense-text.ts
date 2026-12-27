import londonText from "./london-text.json" with { type: "json" };
import { digest, readVerifiedAsset } from "./verified-asset.ts";

// The pinned text header contains an array of decimal ID strings ordered as text,
// e.g. 1, 10, 100, …, 11, …, 2. Carry only the ID membership bits on the wire.
// Rebuild its exact UTF-8 bytes before using the usual validated column decoder.
export function restoreText(raw: ArrayBuffer): Uint8Array<ArrayBuffer> {
  const view = new DataView(raw);
  const start = view.getUint32(0, true);
  const max = view.getUint32(4, true);
  const end = 4 + view.getUint32(8, true);
  if (max > 4000000 || start < 4 || start > end || end > 20000000)
    throw Error("Unexpected text header.");
  const first = 8 + start;
  const body = first + Math.ceil((max + 1) / 8);
  const output = new Uint8Array(end + raw.byteLength - body);
  output.set(new Uint8Array(raw, 8, start));
  let offset = start;
  const digits = new Uint8Array(8);
  function visit(n: number, len: number) {
    digits[len] = 48 + (n % 10);
    if ((view.getUint8(first + (n >> 3)) & (1 << (n % 8))) !== 0) {
      if (offset > start) output[offset++] = 44;
      output[offset++] = 34;
      for (let i = 0; i <= len; i++) output[offset++] = digits[i] ?? 0;
      output[offset++] = 34;
    }
    const last = Math.min(n * 10 + 9, max);
    for (let child = n * 10; child <= last; child++) visit(child, len + 1);
  }
  for (let n = 1; n <= Math.min(max, 9); n++) visit(n, 0);
  output[offset++] = 93;
  output[offset++] = 125;
  if (offset !== end) throw Error("Inconsistent text header.");
  output.set(new Uint8Array(raw, body), end);
  return output;
}

// Split the fetch from unpacking. Geometry can use the radio as soon as
// the small text response arrives, in parallel with decoding and validation.
export async function fetchIndex(
  base: string,
  asset: { file: string; sha256: string },
  signal: AbortSignal,
) {
  function unpack(bytes: ArrayBuffer) {
    return new Response(
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer();
  }
  const original = () => readVerifiedAsset(new URL(asset.file, base), asset.sha256, signal);
  if (asset.sha256 === londonText.source) {
    try {
      const packed = await readVerifiedAsset(
        new URL(londonText.file, base),
        londonText.hash,
        signal,
      );
      return async () => {
        try {
          const bytes = restoreText(await unpack(packed));
          if ((await digest(bytes.buffer)) === londonText.decoded) return bytes;
        } catch {
          signal.throwIfAborted();
        }
        return new Uint8Array(await unpack(await original()));
      };
    } catch {
      signal.throwIfAborted();
    }
  }
  const stored = await original();
  return async () => new Uint8Array(await unpack(stored));
}
