import { rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { acquireBogota } from "./bogota.ts";
import { acquire } from "./ckan.ts";
import { acquireInventory } from "./socrata-inventory.ts";
import { rosario, sanJose } from "./south-america-csv.ts";
import { laDorada, pereira } from "./south-america-socrata.ts";

const root = resolve("data/raw");
const sources = [];
for (const source of [rosario, sanJose]) sources.push(await acquire(source, root));
sources.push(await acquireBogota(root));
for (const source of [laDorada, pereira]) sources.push(await acquireInventory(source, root));
const temp = resolve(root, `south-america-${process.pid}.tmp`);
await writeFile(temp, JSON.stringify({ sources }, null, 2), { flag: "wx" });
await rename(temp, resolve(root, "south-america-provenance.json"));
for (const source of sources) console.log(`Retrieved ${source.id}: ${source.count} records`);
