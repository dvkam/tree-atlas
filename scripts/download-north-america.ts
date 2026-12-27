import { writeFile, rename } from "node:fs/promises";
import { resolve } from "node:path";
import { acquire } from "./ckan.ts";
import { repentigny, saguenay } from "./quebec-municipal.ts";
import { bloomington, providence, winnipeg } from "./north-america-socrata.ts";
import { acquireInventory } from "./socrata-inventory.ts";

const root = resolve("data/raw");
const sources = [];
for (const source of [saguenay, repentigny]) {
  const result = await acquire(source, root);
  sources.push(result);
  console.log(`Retrieved ${result.id}: ${result.count} records`);
}
for (const source of [bloomington, providence, winnipeg]) {
  const result = await acquireInventory(source, root);
  sources.push(result);
  console.log(`Retrieved ${result.id}: ${result.count} records`);
}
const temp = resolve(root, `north-america-${process.pid}.tmp`);
await writeFile(temp, JSON.stringify({ sources }, null, 2), { flag: "wx" });
await rename(temp, resolve(root, "north-america-provenance.json"));
