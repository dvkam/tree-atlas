// The API build reuses exactly the help examples from the worker. A profile is a few
// hundred bytes and can be served statically beside the release it describes.
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { datasetSchema } from "../src/domain.ts";
import { loadInventory } from "../src/inventory.ts";
import { searchProfileSchema } from "../src/inventory-protocol.ts";

const root = resolve(process.argv[2] ?? "dist/data");
const output = resolve(process.argv[3] ?? resolve(root, "profiles-v1"));
await mkdir(output, { recursive: true });
const base = "https://profiles.invalid/data/";
const original = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (!url.href.startsWith(base)) throw new Error("Profile assets must be local.");
  const path = resolve(root, decodeURIComponent(url.pathname.slice(6)));
  if (!path.startsWith(root + sep)) throw new Error("Invalid profile asset path.");
  const bytes = await readFile(path, { signal: init?.signal ?? undefined });
  return new Response(new Uint8Array(bytes));
};
try {
  for (const release of (await readdir(resolve(root, "releases"))).sort()) {
    const dataset = datasetSchema.parse(
      JSON.parse(await readFile(resolve(root, "releases", release, "dataset.json"), "utf8")),
    );
    if (dataset.release !== release) throw new Error("Release descriptor mismatch.");
    const session = await loadInventory(base, dataset);
    try {
      const profile = searchProfileSchema.parse(session.profile);
      const card = { release, sha256: dataset.sha256, profile };
      await writeFile(resolve(output, release + ".json"), JSON.stringify(card) + "\n");
      console.log(release, Buffer.byteLength(JSON.stringify(card)) + 1);
    } finally {
      session.dispose();
    }
  }
} finally {
  globalThis.fetch = original;
}
