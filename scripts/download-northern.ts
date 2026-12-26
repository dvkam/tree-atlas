import { writeFile, rename } from "node:fs/promises";
import { resolve } from "node:path";
import { acquire } from "./ckan.ts";
import { riga } from "./riga.ts";
import { boston } from "./boston.ts";
import { quebec } from "./quebec.ts";

const root = resolve("data/raw");
const sources = [];
for (const source of [riga, boston, quebec]) {
  const result = await acquire(source, root);
  sources.push(result);
  console.log(`Retrieved ${source.id}: ${result.count} records`);
}
const temp = resolve(root, `northern-${process.pid}.tmp`);
await writeFile(temp, JSON.stringify({ sources }, null, 2), { flag: "wx" });
await rename(temp, resolve(root, "northern-provenance.json"));
