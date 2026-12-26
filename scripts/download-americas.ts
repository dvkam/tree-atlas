import { writeFile, rename } from "node:fs/promises";
import { resolve } from "node:path";
import { acquireCsv } from "./americas-csv.ts";
import { bucaramanga, cambridge, sanFrancisco } from "./americas-socrata.ts";
import { acquireInventory } from "./socrata-inventory.ts";

const root = resolve("data/raw");
const sources = [];
for (const id of ["buenosaires", "vancouver"] as const) {
  const result = await acquireCsv(id, root);
  sources.push(result);
  console.log(`Retrieved ${id}: ${result.count} records`);
}
for (const source of [bucaramanga, cambridge, sanFrancisco]) {
  const result = await acquireInventory(source, root);
  sources.push(result);
  console.log(`Retrieved ${result.id}: ${result.count} records`);
}
const temp = resolve(root, `americas-${process.pid}.tmp`);
await writeFile(temp, JSON.stringify({ sources }, null, 2), { flag: "wx" });
await rename(temp, resolve(root, "americas-provenance.json"));
