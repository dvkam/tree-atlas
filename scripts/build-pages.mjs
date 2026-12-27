import { build } from "vite";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { manifestSchema } from "../src/domain.ts";
import { dataBudget } from "./data-budget.ts";
import { londonGrid } from "../src/grid-geometry.ts";
import londonText from "../src/london-text.json" with { type: "json" };
import snapshot from "./pages-v1.json" with { type: "json" };

const sha = (data) => createHash("sha256").update(data).digest("hex");
const offline = process.argv.includes("--offline");
const outDir = offline ? ".tmp/offline" : ".tmp/pages";
process.env.VITE_COMPACT_GEOMETRY = offline ? "1" : "0";
const dest = outDir + "/data";
const releases = [...snapshot.current, ...snapshot.archives];
if (new Set(releases).size !== releases.length || releases.some((r) => !/^[a-zA-Z0-9-]+$/u.test(r)))
  throw Error("Invalid Pages release list");
const datasets = await Promise.all(
  snapshot.current.map(async (name) => {
    const d = JSON.parse(await readFile(`public/data/releases/${name}/dataset.json`, "utf8"));
    if (d.release !== name) throw Error("Release descriptor mismatch");
    return d;
  }),
);
const manifest = { ...snapshot.meta, datasets };
manifestSchema.parse(manifest);
const bytes = JSON.stringify(manifest, null, 2);
if (
  sha(bytes) !== snapshot.manifestHash ||
  !snapshot.provenance.includes(manifest.provenance.slice("provenance/".length))
)
  throw Error("Pages manifest differs from the verified static catalogue");
process.env.VITE_INVENTORY_API = "0";
await build({ build: { outDir, copyPublicDir: false } });
await mkdir(dest, { recursive: true });
await writeFile(dest + "/manifest.json", bytes);
for (const name of snapshot.provenance) {
  if (!/^[a-f0-9]{64}\.json$/u.test(name)) throw Error("Invalid provenance name");
  const file = "provenance/" + name;
  if (sha(await readFile("public/data/" + file)) + ".json" !== name)
    throw Error("Invalid provenance content");
  await cp("public/data/" + file, dest + "/" + file);
}
for (const name of releases) {
  await cp(`public/data/releases/${name}`, `${dest}/releases/${name}`, { recursive: true });
  await cp(`public/data/quality-v1/${name}.json`, `${dest}/quality-v1/${name}.json`);
}
const compactText = await readFile("public/data/" + londonText.file);
if (sha(compactText) !== londonText.hash) throw Error("Compact text checksum mismatch");
await cp("public/data/" + londonText.file, dest + "/" + londonText.file);
const data = await dataBudget(dest);
// Pages keeps its existing 995 MB data ceiling. An independent offline
// mirror can include both encodings and must still fit a 1 GB site.
if (offline) {
  const geometry = await readFile("public/data/" + londonGrid.file);
  if (sha(geometry) !== londonGrid.hash) throw Error("Compact geometry checksum mismatch");
  await cp("public/data/" + londonGrid.file, dest + "/" + londonGrid.file);
}
const site = await dataBudget(outDir);
if (data.exceeded || site.bytes > 1_000_000_000)
  throw Error("Pages site exceeds the publication budget");
console.log(
  `${offline ? "Offline mirror" : "Pages v1"}: ${datasets.length} inventories, ${snapshot.archives.length} archives, ${site.bytes} bytes`,
);
