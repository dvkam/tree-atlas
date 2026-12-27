// A reference implementation for a single result pane, independent of React.
// Pass a validated query to run and a fetcher returning validated JSON.
// The caller supplies AbortController for cancellation where available.
export function makePane(fetchQuery, Controller = globalThis.AbortController) {
  let epoch = 0;
  let active;
  let map;
  const box = (b) => {
    if (b == null) return null;
    if (!Array.isArray(b) || b.length !== 4 || !b.every(Number.isFinite))
      throw new Error("Invalid bounds");
    return [...b];
  };

  function reset() {
    ++epoch;
    active?.abort();
    active = undefined;
    map = undefined;
  }

  async function run(input) {
    const q = { ...input, area: box(input.area), viewport: box(input.viewport) };
    const key = JSON.stringify([q.dataset, q.release, q.q ?? "", q.area, q.viewport, q.zoom]);
    const reuse = map?.key === key;
    const token = ++epoch;
    active?.abort();
    active = Controller ? new Controller() : undefined;
    try {
      const body = await fetchQuery({ ...q, includeMarkers: !reuse }, active?.signal);
      if (token !== epoch) return { status: "stale" };
      if (body.dataset !== q.dataset || body.release !== q.release)
        throw new Error("Unexpected inventory release");
      if (Object.hasOwn(body, "markers")) {
        if (!Array.isArray(body.markers)) throw new Error("Invalid markers");
        map = { key, markers: body.markers };
      } else if (!reuse) {
        throw new Error("Expected fresh markers");
      }
      return { status: "ready", value: { ...body, markers: map.markers } };
    } catch (error) {
      if (token !== epoch) return { status: "stale" };
      throw error;
    } finally {
      if (token === epoch) active = undefined;
    }
  }
  return { run, reset };
}

// Share a single load per key. A failure is never cached. Do not bind a
// shared loader to a single pane's abort signal. Include release in each key.
export function singleFlight() {
  const running = new Map();
  return function load(key, start) {
    if (running.has(key)) return running.get(key);
    const task = Promise.resolve().then(start).finally(() => running.delete(key));
    running.set(key, task);
    return task;
  };
}

// Read contiguous ranges, preserving the caller's order and repeated values.
// Invalid, negative, and unsafe ordinals fail before requesting any ranges.
export async function readOrdinals(ids, read, width = 512) {
  if (!Number.isSafeInteger(width) || width < 1 ||
      !ids.every((id) => Number.isSafeInteger(id) && id >= 0))
    throw new Error("Invalid range");
  const order = [...ids];
  const unique = [...new Set(order)].sort((a, b) => a - b);
  const values = new Map();
  for (let i = 0; i < unique.length;) {
    const start = unique[i];
    let j = i + 1;
    while (j < unique.length && j - i < width && unique[j] === unique[j - 1] + 1) j++;
    const rows = await read(start, j - i);
    if (!Array.isArray(rows) || rows.length !== j - i)
      throw new Error("Incomplete range");
    for (let k = i; k < j; k++) values.set(unique[k], rows[k - i]);
    i = j;
  }
  return order.map((id) => values.get(id));
}
