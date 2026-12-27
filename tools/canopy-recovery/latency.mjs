// Each sample is a request with monotonic timestamps in milliseconds.
// schedule <= send <= end. Record deadline misses as well as successes.
export function percentiles(values) {
  if (!values.length) return null;
  if (!values.every((v) => Number.isFinite(v) && v >= 0)) throw new Error("Invalid time");
  const sorted = [...values].sort((a, b) => a - b);
  return Object.fromEntries([50, 90, 95, 99].map((p) =>
    ["p" + p, sorted[Math.ceil(sorted.length * p / 100) - 1]]));
}

export function summarize(requests) {
  const dispatch = [], service = [], total = [];
  let failed = 0;
  for (const { schedule, send, end, status, valid } of requests) {
    if (status !== 200 || valid !== true) { failed++; continue; }
    if (![schedule, send, end].every(Number.isFinite) || send < schedule || end < send)
      throw new Error("Invalid clock sequence");
    dispatch.push(send - schedule);
    service.push(end - send);
    total.push(end - schedule);
  }
  return {
    attempted: requests.length, failed, successful: total.length,
    dispatch: percentiles(dispatch), request: percentiles(service), total: percentiles(total),
  };
}

// Compare runs in pairs. Do not bootstrap individual correlated requests.
export function pairedP99(pairs) {
  if (!pairs.length) throw new Error("No pairs");
  const deltas = pairs.map(([before, after]) => {
    if (!before?.total || !after?.total || before.attempted !== after.attempted)
      throw new Error("Incomplete pair");
    return after.total.p99 - before.total.p99;
  }).sort((a, b) => a - b);
  const middle = Math.floor(deltas.length / 2);
  return {
    faster: deltas.filter((n) => n < 0).length,
    pairs: deltas.length,
    medianDelta: (deltas[middle] + deltas[Math.floor((deltas.length - 1) / 2)]) / 2,
    failures: pairs.reduce((acc, [b, a]) => [acc[0] + b.failed, acc[1] + a.failed], [0, 0]),
  };
}
