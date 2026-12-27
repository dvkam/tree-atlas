import { precompressAssets } from "./precompress.mjs";
import { build } from "vite";
import { cp, mkdir } from "node:fs/promises";
import { dataBudget } from "./data-budget.ts";

// The server mounts immutable releases separately. Keep UI, catalogue and help
// together so a new application can be staged without copying the entire archive.
process.env.VITE_INVENTORY_API = "1";
await build({ build: { copyPublicDir: false } });
await mkdir("dist/data", { recursive: true });
await cp("public/data/manifest.json", "dist/data/manifest.json");
await cp("public/data/quality-v1", "dist/data/quality-v1", { recursive: true });
await import("./build-places.ts");
await import("./api-profiles.ts");
const assets = await precompressAssets("dist/assets");
console.log("Application scripts and styles in bytes", assets);
const { bytes } = await dataBudget("dist");
if (bytes > 5_000_000) throw Error(`Application and catalogue exceed 5 MB (${bytes} bytes)`);
console.log(`API application and catalogue: ${bytes} bytes. Mount ARCHIVE_DIR=public/data.`);
