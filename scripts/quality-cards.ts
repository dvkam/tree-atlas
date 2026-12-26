import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { datasetSchema } from "../src/domain.ts";
import { collectPublished } from "./quality.ts";

const root = resolve("public/data");
const output = resolve(root, "quality-v1");
const check = process.argv.includes("--check");
if (!check) await mkdir(output, { recursive: true });
for (const release of (await readdir(resolve(root, "releases"))).sort()) {
  const dataset = datasetSchema.parse(
    JSON.parse(await readFile(resolve(root, "releases", release, "dataset.json"), "utf8")),
  );
  if (release !== dataset.release) throw new Error("Dataset and release directory disagree.");
  const file = resolve(output, release + ".json");
  const card = await collectPublished(root, dataset);
  const bytes = JSON.stringify(card) + "\n";
  if (check) {
    if ((await readFile(file, "utf8")) !== bytes)
      throw new Error("Quality card out of date for " + release);
  } else await writeFile(file, bytes);
  console.log(
    release,
    card.records,
    card.height.suspect,
    card.crown.suspect,
    card.circumference.suspect,
  );
}
