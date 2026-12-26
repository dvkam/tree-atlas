import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";

async function bytesIn(directory: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    total += entry.isDirectory() ? await bytesIn(path) : (await stat(path)).size;
  }
  return total;
}

/** Pages permits a 1 GB site. Leave 5 MB for application code. */
export async function dataBudget(directory: string) {
  const bytes = await bytesIn(directory);
  const limit = 995_000_000;
  return { bytes, limit, remaining: limit - bytes, exceeded: bytes > limit };
}
