import { readPlaces, matchRelease } from "./places.mjs";
import { normalizeText } from "../../src/normalize-text.ts";
import { makeDirectory } from "./directory.mjs";
import { makePane, readOrdinals, singleFlight } from "./requests.mjs";
import { pairedP99, percentiles, summarize } from "./latency.mjs";

let passed = 0;
function equal(actual, expected) {
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error(JSON.stringify({ actual, expected }));
  passed++;
}
async function rejects(fn) {
  let failed = false;
  try { await fn(); } catch { failed = true; }
  equal(failed, true);
}

const places = [
  ["x", "Xi'an (mapped sample)", "China", ["西安"]],
  ["h", "Hangzhou", "China"], ["c", "Changzhou", "China"],
  ["xy", "Xianyang", "China", ["咸阳"]],
  ["b", "Bengaluru (SeasonWatch)", "India", ["Bangalore", "ಬೆಂಗಳೂರು"]],
  ["hi", "Hyderabad", "India"], ["hp", "Hyderabad", "Pakistan"],
  ["ky", "Kyiv", "Ukraine", ["Київ", "Kiev"]],
  ["s", "Seoul", "South Korea", ["서울"]],
  ["r", "Reykjavík", "Iceland"], ["wi", "West Island", "Cocos Islands"],
  ["mc", "Mexico City", "Mexico"], ["co", "Brazzaville", "Republic of the Congo"],
  ["dr", "Kinshasa", "Democratic Republic of the Congo"],
  ["e", "Cairo", "Egypt", ["القاهرة"]],
  ...Array.from({ length: 111 }, (_, i) => ["p" + i, "Place " + i, "France"]),
  ["f", "Fort-de-France", "Martinique"],
].map(([id, city, country, aliases]) => ({ id, city, country, aliases }));
const aliases = new Map([
  ["China", ["中国", "中國"]], ["South Korea", ["대한민국"]], ["Iceland", ["Ísland"]],
  ["Pakistan", ["پاکستان"]], ["India", ["भारत"]], ["Ukraine", ["Україна"]],
  ["Democratic Republic of the Congo", ["DRC", "DR Congo"]], ["Egypt", ["مصر"]],
]);
const directory = makeDirectory(places, aliases, normalizeText);
equal(directory.split, true);
for (const [input, id] of [
  ["Xi’an", "x"], ["Xi'an (mapped sample), China", "x"], ["中国西安市", "x"],
  ["西安市中国", "x"], ["Xian", "x"], ["咸阳中国", "xy"], ["Hangzhou, China", "h"],
  ["China Hangzhou", "h"], ["ಬೆಂಗಳೂರು", "b"], ["Bangalore", "b"],
  ["Hyderabad, भारत", "hi"], ["پاکستان Hyderabad", "hp"], ["Україна Київ", "ky"],
  ["대한민국서울", "s"], ["Ísland", "r"], ["Mexico City", "mc"],
  ["القاهرة، مصر", "e"], ["DRC", "dr"], ["Republic of the Congo", "co"],
]) equal([input, directory.find(input).matches[0]?.id], [input, id]);
equal(directory.find("France").browse, { country: "France", count: 111 });
equal(directory.find("France").total, 112);
equal(directory.find("France").matches.length, 3);
equal(directory.find("mapped").total, 0);
equal(directory.find("SeasonWatch").total, 0);
equal(directory.find("").total, 0);
await rejects(() => makeDirectory([...places, places[0]], aliases, normalizeText));

const q = { dataset: "a", release: "v1", q: "", viewport: [-3, 5, 0, 7], zoom: 9 };
const calls = [];
const signalFree = null;
let releaseSlow, failSlow;
const pane = makePane(async (request) => {
  calls.push(request.includeMarkers);
  const { dataset, release, offset } = request;
  if (offset === 90) return new Promise((resolve) => { releaseSlow = resolve; });
  if (offset === 120) return new Promise((_, reject) => { failSlow = reject; });
  if (offset === 150) return { dataset, release: "wrong", markers: [] };
  if (offset === 180) return { dataset, release };
  return request.includeMarkers || offset === 60
    ? { dataset, release, markers: offset === 60 ? [] : [dataset] }
    : { dataset, release };
}, signalFree);
equal((await pane.run(q)).value.markers, ["a"]);
equal((await pane.run({ ...q, offset: 30 })).value.markers, ["a"]);
equal((await pane.run({ ...q, offset: 60 })).value.markers, []);
equal(calls, [true, false, false]);
const slow = pane.run({ ...q, offset: 90 });
const next = { ...q, dataset: "b" };
equal((await pane.run(next)).value.markers, ["b"]);
releaseSlow({ ...q, markers: ["old"] });
equal((await slow).status, "stale");
const lateError = pane.run({ ...next, offset: 120 });
pane.reset();
failSlow(new Error("offline"));
equal((await lateError).status, "stale");
await rejects(() => pane.run({ ...q, offset: 150 }));
await rejects(() => pane.run({ ...q, offset: 180 }));
await rejects(() => pane.run({ ...q, area: [1, 2, NaN, 4] }));
await pane.run(q);
for (const delta of [{ q: "oak" }, { zoom: 10 }, { area: [-2, 5, 0, 7] },
                     { viewport: [-2, 5, 0, 7] }, { release: "v2" }]) {
  await pane.run({ ...q, ...delta });
  equal(calls.at(-1), true);
  await pane.run(q);
}

const load = singleFlight();
let started = 0;
const read = () => load("a:v1", () => ++started);
equal(await Promise.all(Array.from({ length: 128 }, read)), Array(128).fill(1));
equal(await read(), 2);
await rejects(() => load("a:v1", () => { throw new Error("offline"); }));
equal(await read(), 3);
const ranges = [];
equal(await readOrdinals([5, 2, 1, 2, 3], (start, length) => {
  ranges.push([start, length]);
  return Array.from({ length }, (_, i) => String(start + i));
}), ["5", "2", "1", "2", "3"]);
equal(ranges, [[1, 3], [5, 1]]);
await rejects(() => readOrdinals([1, 2], () => [1]));
await rejects(() => readOrdinals([-1], () => []));
equal(percentiles([]), null);
equal(percentiles(Array.from({ length: 100 }, (_, i) => 100 - i)),
  { p50: 50, p90: 90, p95: 95, p99: 99 });
const sample = { schedule: 2, send: 4, end: 9, status: 200, valid: true };
const b = summarize([sample, { status: 503 }]);
const a = summarize([{ ...sample, end: 6 }, { ...sample, valid: false }]);
equal(b.dispatch.p99, 2);
equal(b.request.p99, 5);
equal(b.total.p99, 7);
equal(pairedP99([[b, a]]), { faster: 1, pairs: 1, medianDelta: -3, failures: [1, 1] });
await rejects(() => summarize([{ ...sample, send: 1 }]));
await rejects(() => pairedP99([[b, summarize([])]]));
const row = ["demo", "Demo", "India", 5, "demo-1", "f".repeat(64), [2,3,4,5], null, ["old"]];
const byId = readPlaces([row]);
const current = { dataset: "demo", release: "demo-1" };
const archive = { dataset: "demo", release: "demo-0" };
equal(matchRelease(byId, "demo", null, current).archived, false);
equal(matchRelease(byId, "demo", "demo-0", archive).archived, true);
await rejects(() => matchRelease(byId, "demo", "demo-0", current));
await rejects(() => matchRelease(byId, "gone", "demo-0", archive));
await rejects(() => matchRelease(byId, "demo", null, archive));
await rejects(() => readPlaces([row, row]));
await rejects(() => readPlaces([]));
for (const [i, value] of [[0, "../x"], [1, ""], [2, null], [3, -1], [4, ""],
                           [5, "abc"], [6, [4,3,2,5]], [7, [1,-91,3,5]], [8, [""]]]) {
  const bad = [...row];
  bad[i] = value;
  await rejects(() => readPlaces([bad]));
}
console.log("Passed", passed, "reference checks");
