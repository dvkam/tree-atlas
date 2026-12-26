import { z, nonemptyString } from "./validation.ts";
import { datasetIdSchema } from "./domain.ts";
import { compactIndexSchema } from "./index-format.ts";
import type { CompactIndex, IndexRow } from "./index-format.ts";

const headerSchema = z.object({
  version: z.union([z.literal(3), z.literal(4)]),
  dataset: datasetIdSchema,
  release: z.string(),
  strings: z.array(z.string()),
  ids: z.array(nonemptyString).check(z.minLength(1)),
});
const BYTES_PER_ROW = 36;
const MAX_INT32 = 2_147_483_647;

/** Byte planes group equal-significance bytes without rounding coordinates or numeric IDs. */
export function encodeIndexColumns(input: CompactIndex): Uint8Array {
  return encodeColumns(input, false);
}
export function encodeTextColumns(input: CompactIndex): Uint8Array {
  if (input.rows.some((row) => row[1] !== null || row[2] !== null))
    throw new Error("Text columns cannot contain coordinates.");
  return encodeColumns(input, true);
}
function encodeColumns(input: CompactIndex, textOnly: boolean): Uint8Array {
  const index = compactIndexSchema.parse(input);
  const header = new TextEncoder().encode(
    JSON.stringify({
      version: textOnly ? 4 : 3,
      dataset: index.dataset,
      release: index.release,
      strings: index.strings,
      ids: index.rows.map((row) => row[0]),
    }),
  );
  const count = index.rows.length;
  const bytes = new Uint8Array(4 + header.length + count * (textOnly ? 20 : BYTES_PER_ROW));
  new DataView(bytes.buffer).setUint32(0, header.length, true);
  bytes.set(header, 4);
  const value = new DataView(new ArrayBuffer(8));
  let offset = 4 + header.length;
  for (let column = textOnly ? 3 : 1; column < 8; column += 1) {
    const width = column < 3 ? 8 : 4;
    for (let i = 0; i < count; i += 1) {
      const row = index.rows[i];
      const number = row?.[column];
      if (number === undefined || typeof number === "string")
        throw new Error("Missing inventory column value.");
      if (column < 3) value.setFloat64(0, number === null ? Number.NaN : number, true);
      else {
        if (number === null || number > MAX_INT32)
          throw new Error("Inventory column exceeds its integer storage range.");
        value.setInt32(0, number, true);
      }
      for (let lane = 0; lane < width; lane += 1)
        bytes[offset + lane * count + i] = value.getUint8(lane);
    }
    offset += width * count;
  }
  return bytes;
}

/** Runtime storage. Coordinates are interleaved longitude/latitude pairs, NaN for missing. */
export type InventoryColumns = Pick<CompactIndex, "dataset" | "release" | "strings"> & {
  ids: string[];
  tag: Int32Array;
  scientific: Int32Array;
  common: Int32Array;
  location: Int32Array;
  shard: Int32Array;
  coordinates: Float64Array | null;
};

function columns(
  meta: Pick<CompactIndex, "dataset" | "release" | "strings">,
  ids: string[],
  coordinates: Float64Array | null,
): InventoryColumns {
  const count = ids.length;
  return {
    dataset: meta.dataset,
    release: meta.release,
    strings: meta.strings,
    ids,
    tag: new Int32Array(count),
    scientific: new Int32Array(count),
    common: new Int32Array(count),
    location: new Int32Array(count),
    shard: new Int32Array(count),
    coordinates,
  };
}

/** Adapt validated legacy JSON without changing its row order or narrowing invalid references. */
export function inventoryColumns(index: CompactIndex): InventoryColumns {
  const coordinates = new Float64Array(index.rows.length * 2);
  const out = columns(
    index,
    index.rows.map((row) => row[0]),
    coordinates,
  );
  index.rows.forEach((row, i) => {
    coordinates[i * 2] = row[1] ?? Number.NaN;
    coordinates[i * 2 + 1] = row[2] ?? Number.NaN;
    if (Math.max(row[3], row[4], row[5], row[6], row[7]) > MAX_INT32)
      throw new Error("Inventory column exceeds its integer storage range.");
    out.tag[i] = row[3];
    out.scientific[i] = row[4];
    out.common[i] = row[5];
    out.location[i] = row[6];
    out.shard[i] = row[7];
  });
  return out;
}

/** Only summaries and checked details need individual tuples at runtime. */
export function inventoryRow(index: InventoryColumns, i: number): IndexRow {
  const id = index.ids[i];
  if (id === undefined) throw new Error("Missing inventory column row.");
  const lon = index.coordinates?.[i * 2];
  const lat = index.coordinates?.[i * 2 + 1];
  return [
    id,
    lon === undefined || Number.isNaN(lon) ? null : lon,
    lat === undefined || Number.isNaN(lat) ? null : lat,
    index.tag[i] ?? -1,
    index.scientific[i] ?? -1,
    index.common[i] ?? -1,
    index.location[i] ?? -1,
    index.shard[i] ?? -1,
  ];
}

function asCompact(index: InventoryColumns): CompactIndex {
  return {
    version: 2,
    dataset: index.dataset,
    release: index.release,
    strings: index.strings,
    rows: index.ids.map((_, i) => inventoryRow(index, i)),
  };
}

export function decodeIndexColumns(bytes: Uint8Array): CompactIndex {
  return asCompact(decodeColumns(bytes, false));
}
export function decodeTextColumns(bytes: Uint8Array): CompactIndex {
  return asCompact(decodeColumns(bytes, true));
}

export function decodeCoordinates(bytes: Uint8Array, count: number): Float64Array {
  if (bytes.byteLength !== count * 16) throw new Error("Invalid geometry length.");
  const payload = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const value = new DataView(new ArrayBuffer(8));
  function coordinate(start: number) {
    for (let lane = 0; lane < 8; lane++)
      value.setUint8(lane, payload.getUint8(start + lane * count));
    return value.getFloat64(0, true);
  }
  const coordinates = new Float64Array(count * 2);
  for (let i = 0; i < count; i++) {
    const lon = coordinate(i);
    const lat = coordinate(i + 8 * count);
    if (Number.isNaN(lon) !== Number.isNaN(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90)
      throw new Error("Invalid geometry coordinates.");
    coordinates[i * 2] = lon;
    coordinates[i * 2 + 1] = lat;
  }
  return coordinates;
}

/** Keep the byte-plane format in typed columns instead of allocating a tuple for every tree. */
export function decodeColumns(bytes: Uint8Array, textOnly: boolean): InventoryColumns {
  if (bytes.byteLength < 4) throw new Error("Truncated inventory column header.");
  const headerLength = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  if (headerLength > bytes.byteLength - 4)
    throw new Error("Inventory column header exceeds the asset length.");
  const header = headerSchema.parse(
    JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(4, 4 + headerLength)),
    ),
  );
  const count = header.ids.length;
  if (header.version !== (textOnly ? 4 : 3))
    throw new Error("Unexpected inventory column encoding.");
  if (bytes.byteLength !== 4 + headerLength + count * (textOnly ? 20 : BYTES_PER_ROW))
    throw new Error("Inventory column payload length does not match its record count.");
  const payload = new DataView(
    bytes.buffer,
    bytes.byteOffset + 4 + headerLength,
    bytes.byteLength - 4 - headerLength,
  );
  const first = textOnly ? 0 : count * 16;
  const coordinates = textOnly
    ? null
    : decodeCoordinates(bytes.subarray(4 + headerLength, 4 + headerLength + first), count);
  const out = columns(header, header.ids, coordinates);
  // The four planes reconstruct a signed little-endian int32, including the -1 sentinel.
  function integer(start: number) {
    return (
      payload.getUint8(start) |
      (payload.getUint8(start + count) << 8) |
      (payload.getUint8(start + 2 * count) << 16) |
      (payload.getUint8(start + 3 * count) << 24)
    );
  }
  for (let i = 0; i < count; i++) {
    const start = first + i;
    const tag = integer(start);
    const scientific = integer(start + 4 * count);
    const common = integer(start + 8 * count);
    const location = integer(start + 12 * count);
    const shard = integer(start + 16 * count);
    if (tag < -1 || scientific < -1 || common < -1 || location < -1 || shard < 0)
      throw new Error("Invalid text column reference.");
    out.tag[i] = tag;
    out.scientific[i] = scientific;
    out.common[i] = common;
    out.location[i] = location;
    out.shard[i] = shard;
  }
  return out;
}
