import { expect, test } from "@playwright/test";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { request } from "node:http";
import { readFile, readdir } from "node:fs/promises";

test("the API host negotiates matching fingerprinted assets without a second encoding", async ({
  baseURL,
}) => {
  const files = (await readdir("dist/assets")).filter((file) => /\.(js|css)$/u.test(file));
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const original = await readFile("dist/assets/" + file);
    for (const encoding of ["gzip", "br"] as const) {
      // Preserve the actual encoded body. Browser clients decode it automatically.
      const bytes = await new Promise<Buffer>((resolve, reject) => {
        request(
          new URL("/assets/" + file, baseURL),
          { headers: { "Accept-Encoding": encoding } },
          (response) => {
            const chunks: Buffer[] = [];
            response.on("error", reject);
            response.on("data", (chunk: Buffer) => chunks.push(chunk));
            response.on("end", () => {
              if (
                response.statusCode !== 200 ||
                response.headers["content-encoding"] !== encoding ||
                !response.headers.vary?.toLowerCase().includes("accept-encoding")
              )
                reject(Error("Bad response headers for " + file));
              else resolve(Buffer.concat(chunks));
            });
          },
        )
          .on("error", reject)
          .end();
      });
      const variant = await readFile("dist/assets/" + file + (encoding === "br" ? ".br" : ".gz"));
      expect(bytes.equals(variant)).toBe(true);
      expect(
        (encoding === "br" ? brotliDecompressSync(bytes) : gunzipSync(bytes)).equals(original),
      ).toBe(true);
    }
  }
});
