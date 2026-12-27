import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const release = "london-316fa121a19059da";
const source = readFileSync("public/data/releases/" + release + "/text.bin");
const raw = gunzipSync(source);
const end = raw.readUInt32LE(0) + 4;
const meta = JSON.parse(raw.toString("utf8", 4, end));
const start = raw.indexOf(',"ids":[') + 8;
const ids = meta.ids;
let max = 0;
for (const [i, s] of ids.entries()) {
  const num = Number(s);
  if (
    String(num) !== s ||
    !Number.isSafeInteger(num) ||
    num <= 0 ||
    num > ids.length * 3 ||
    (i > 0 && s <= ids[i - 1])
  )
    throw Error("Not a dense ordered numeric release");
  max = Math.max(max, num);
}
const bits = Buffer.alloc(Math.ceil((max + 1) / 8));
for (const s of ids) {
  const n = Number(s);
  bits[n >> 3] |= 1 << (n % 8);
}
const buf = Buffer.alloc(8);
buf.writeUInt32LE(start, 0);
buf.writeUInt32LE(max, 4);
const payload = Buffer.concat([buf, raw.subarray(0, start), bits, raw.subarray(end)]);
const packed = gzipSync(payload, { level: 9 });
const file = "accelerators/london-" + sha(packed).slice(0, 16) + "/text.bin";
const descriptor = { source: sha(source), file, hash: sha(packed), decoded: sha(raw) };
console.log(source.length, packed.length, descriptor);
mkdirSync("public/data/" + file.slice(0, file.lastIndexOf("/")), { recursive: true });
writeFileSync("public/data/" + file, packed);
writeFileSync("src/london-text.json", JSON.stringify(descriptor, null, 2) + "\n");
