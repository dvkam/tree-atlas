import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { restoreDecimals } from "../src/decimal-geometry.ts";
import { fetchCoordinates } from "../src/grid-geometry.ts";
import { decodeCoordinates } from "../src/index-codec.ts";
import index from "../src/decimal-geometry.json" with { type: "json" };
import { manifestSchema } from "../src/domain.ts";

const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const directory: Record<string, { hash: string; coordinates: string }> = index;

it("restores every accelerated decimal position without changing either IEEE word", async () => {
  const manifest = manifestSchema.parse(
    JSON.parse(await readFile("public/data/manifest.json", "utf8")),
  );
  const found = new Set<string>();
  for (const d of manifest.datasets) {
    const source = await readFile("public/data/releases/" + d.release + "/geometry.bin").catch(
      (err: unknown) => {
        if (err instanceof Error && "code" in err && err.code === "ENOENT") return null;
        throw err;
      },
    );
    if (!source) continue;
    const key = sha(source);
    const item = directory[key];
    if (!item) continue;
    const bytes = await readFile(
      "public/data/accelerators/decimal-" + item.hash.slice(0, 20) + "/geometry.bin",
    );
    expect(sha(bytes)).toBe(item.hash);
    expect(bytes.length).toBeLessThanOrEqual(source.length * 0.85);
    const decoded = restoreDecimals(Uint8Array.from(gunzipSync(bytes)).buffer, d.count);
    expect(sha(new Uint8Array(decoded.buffer))).toBe(item.coordinates);
    const original = decodeCoordinates(gunzipSync(source), d.count);
    expect(Buffer.from(decoded.buffer).equals(Buffer.from(original.buffer))).toBe(true);
    found.add(key);
  }
  expect(found).toEqual(new Set(Object.keys(index)));
}, 30000);

it("rejects malformed widths and incomplete offsets", () => {
  for (const size of [0, 18, 19, 21]) {
    const bytes = new Uint8Array(size);
    if (size) bytes[0] = 1;
    expect(() => restoreDecimals(bytes.buffer, 1)).toThrow(
      size === 0 ? RangeError : "Invalid decimal geometry",
    );
  }
});

it("falls back to the original immutable coordinates if the smaller file is damaged", async () => {
  const city = "repentigny";
  const manifest = manifestSchema.parse(
    JSON.parse(await readFile("public/data/manifest.json", "utf8")),
  );
  const d = manifest.datasets.find((v) => v.id === city);
  if (!d) throw Error(city);
  const file = "releases/" + d.release + "/geometry.bin";
  const source = await readFile("public/data/" + file);
  const spy = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response("corrupt"))
    .mockResolvedValueOnce(new Response(Uint8Array.from(source)));
  vi.stubEnv("VITE_INVENTORY_API", "1");
  vi.stubGlobal("fetch", spy);
  try {
    const decoded = await fetchCoordinates(
      "https://atlas.example/data/",
      { file, sha256: sha(source), count: d.count },
      new AbortController().signal,
    );
    expect(spy).toHaveBeenCalledTimes(2);
    expect(
      Buffer.from(decoded.buffer).equals(
        Buffer.from(decodeCoordinates(gunzipSync(source), d.count).buffer),
      ),
    ).toBe(true);
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});
