import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { brotliCompressSync, brotliDecompressSync, gzipSync, gunzipSync } from "node:zlib";

// Only emit variants for fingerprinted code. A stale variant of the mutable
// manifest could mix a new app with an earlier catalogue during a rollback.
export async function precompressAssets(directory) {
  let total = 0;
  let brotli = 0;
  let gzip = 0;
  for (const name of await readdir(directory)) {
    if (!/\.(?:js|css)$/u.test(name)) continue;
    const path = join(directory, name);
    const bytes = await readFile(path);
    const br = brotliCompressSync(bytes);
    const gz = gzipSync(bytes, { level: 9 });
    if (!brotliDecompressSync(br).equals(bytes) || !gunzipSync(gz).equals(bytes))
      throw Error(`Invalid compression round trip for ${name}`);
    await writeFile(path + ".br", br);
    await writeFile(path + ".gz", gz);
    total += bytes.length;
    brotli += br.length;
    gzip += gz.length;
  }
  return { total, brotli, gzip };
}
