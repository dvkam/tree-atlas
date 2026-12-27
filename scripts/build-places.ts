import { z } from "zod";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { manifestSchema } from "../src/domain.ts";
import { parsePlaces, placeRow } from "../src/places.ts";

const output = "dist/data/current-v1";
const { datasets } = manifestSchema.parse(
  JSON.parse(await readFile("dist/data/manifest.json", "utf8")),
);
const aliases = z
  .record(z.string(), z.array(z.string()))
  .parse(JSON.parse(await readFile("data/place-aliases.json", "utf8")));
const rows = datasets.map((d) => placeRow({ ...d, aliases: aliases[d.id] ?? [] }));
parsePlaces(rows);
await mkdir(output, { recursive: true });
await writeFile("dist/data/places-v1.json", JSON.stringify(rows));
for (const d of datasets) {
  await writeFile(output + "/" + d.id + ".json", JSON.stringify(d));
}
