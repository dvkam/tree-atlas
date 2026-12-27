/** A pair of integer byte planes per digit, with an all-ones value reserved for unmapped rows. */
export function restoreDecimals(bytes: ArrayBuffer, count: number): Float64Array<ArrayBuffer> {
  const view = new DataView(bytes);
  const width = view.getUint8(0);
  const places = view.getUint8(1);
  if (width < 1 || width > 4 || places > 12 || bytes.byteLength !== 18 + count * 2 * width)
    throw Error("Invalid decimal geometry.");
  const scale = 10 ** places;
  const missing = 256 ** width - 1;
  const points = new Float64Array(count * 2);
  for (let axis = 0; axis < 2; axis++) {
    const low = view.getFloat64(2 + axis * 8, true);
    for (let row = 0; row < count; row++) {
      let value = 0;
      for (let lane = width - 1; lane >= 0; lane--)
        value = value * 256 + view.getUint8(18 + (axis * width + lane) * count + row);
      points[row * 2 + axis] = value === missing ? Number.NaN : (value + low) / scale;
    }
  }
  return points;
}
