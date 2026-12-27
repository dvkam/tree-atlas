import { readFileSync, readdirSync } from "node:fs";
import { manifestSchema } from "../../src/domain.ts";
import { savedRecordJourney } from "../archive-journey.ts";

const catalogue = manifestSchema.parse(
  JSON.parse(readFileSync("public/data/manifest.json", "utf8")),
);
const current = new Set(catalogue.datasets.map(({ release }) => release));
for (const release of readdirSync("public/data/releases").sort()) {
  if (!current.has(release)) savedRecordJourney(release, true);
}
