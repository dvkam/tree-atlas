import { mkdir, writeFile, rename } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import type { Measurement, Position } from "../src/domain.ts";
import { contains } from "../src/domain.ts";
import { records } from "./csv.ts";
import { sha256Bytes } from "./http-body.ts";
import type { MunicipalFeature } from "./municipal.ts";
import { auditMunicipal } from "./download-municipal.ts";

const catalogue =
  "https://catalog.data.metro.tokyo.lg.jp/api/3/action/package_show?id=t000014d2000000029";
const csv = "https://www.opendata.metro.tokyo.lg.jp/kensetsu/tokyo_gairoju.csv";
const licenceUrl = "https://creativecommons.org/licenses/by/4.0/deed.ja";
const title = "街路樹（都道：23区）";
const attribution =
  "Tree Atlas は以下の著作物を編集・加工して利用しています。街路樹（都道：23区）、東京都・東京都建設局、クリエイティブ・コモンズ・ライセンス 表示4.0国際。";
// The CSV has no publisher count endpoint. Require a reviewed complete file, even
// if an incomplete response ends at a valid row boundary.
const reviewed = "9858f0a66ca1d1b6d4d0e2146d50a8f98d51f064be97b3ab8de2a202bb9b4b21";

const nonempty = z.string().trim().min(1);
const decimal = z
  .string()
  .regex(/^\d+(?:\.\d+)?$/u)
  .transform(Number)
  .pipe(z.number().positive());
const optional = z.union([z.literal(""), decimal]);
const schema = z.strictObject({
  樹種: nonempty,
  区分: z.enum(["高木", "中木"]),
  "樹高(m)": decimal,
  "枝張(m)": optional,
  "幹周(cm）": optional,
  行政区: nonempty,
  種別: nonempty,
  整理番号: z.string().regex(/^\d+$/u),
  路線名: nonempty,
  通称道路名: z.string().trim(),
  経度: decimal,
  緯度: decimal,
});
function measurement(value: number | "", unit: "m" | "cm"): Measurement {
  return value === "" ? { kind: "unknown" } : { kind: "value", value, unit };
}

export function tokyoRows(bytes: Uint8Array) {
  const text = new TextDecoder("shift_jis", { fatal: true }).decode(bytes);
  const seen = new Map<string, MunicipalFeature>();
  const features: MunicipalFeature[] = [];
  for (const raw of records(text)) {
    const row = schema.parse(raw);
    const coordinates: Position = [row.経度, row.緯度];
    if (!contains([139.5, 35.5, 139.95, 35.85], coordinates))
      throw Error("Unexpected Tokyo position");
    const feature: MunicipalFeature = {
      type: "Feature",
      geometry: { type: "Point", coordinates },
      properties: {
        atlas: {
          sourceId: String(features.length + 1).padStart(6, "0"),
          idScope: "release",
          tag: null,
          scientificName: null,
          commonName: row.樹種,
          location: [row.行政区, row.路線名, row.通称道路名, row.種別 + row.整理番号]
            .filter(Boolean)
            .join(" · "),
          height: measurement(row["樹高(m)"], "m"),
          crown: measurement(row["枝張(m)"], "m"),
          circumference: measurement(row["幹周(cm）"], "cm"),
          plantingYear: null,
          plantingEstimated: false,
          age: null,
          observedAt: null,
          status: "unknown",
        },
      },
    };
    const key = coordinates.join(",");
    const first = seen.get(key);
    if (first) {
      const note = "Other Tokyo survey rows share this position. They may describe the same tree.";
      first.properties.atlas.qualityNotes = [note];
      feature.properties.atlas.qualityNotes = [note];
    } else seen.set(key, feature);
    features.push(feature);
  }
  return features;
}

async function download(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(180000) });
  if (response.status !== 200) throw Error(`HTTP ${response.status} for ${url}`);
  const bytes = await response.bytes();
  const evidence = {
    url,
    sha256: sha256Bytes(bytes),
    bytes: bytes.length,
    retrievedAt: new Date().toISOString(),
  };
  return { bytes, evidence };
}
export async function acquireTokyo(root: string) {
  const metadata = await download(catalogue);
  z.object({
    success: z.literal(true),
    result: z.object({
      title: z.literal("都道の街路樹"),
      organization: z.object({ title: z.literal("東京都建設局") }),
      license_id: z.literal("CC-BY-4.0"),
      license_url: z.literal(licenceUrl),
      resources: z
        .array(z.object({ name: z.string(), url: z.string(), format: z.string() }))
        .refine((items) =>
          items.some((item) => item.name === title && item.url === csv && item.format === "CSV"),
        ),
    }),
  }).parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(metadata.bytes)));
  const source = await download(csv);
  if (source.evidence.sha256 !== reviewed)
    throw Error("Recheck Tokyo CSV completeness, scope and positions before updating");
  const features = tokyoRows(source.bytes);
  if (features.length !== 144183) throw Error("Tokyo row count mismatch");
  const bbox = auditMunicipal(features);
  const payload = Buffer.from(JSON.stringify({ type: "FeatureCollection", features }));
  const sha256 = sha256Bytes(payload);
  const file = `tokyo-${sha256.slice(0, 16)}.json`;
  await mkdir(root, { recursive: true });
  await writeFile(resolve(root, file), payload);
  return {
    id: "tokyo",
    scope: "full",
    file,
    sha256,
    count: features.length,
    bbox,
    retrievedAt: source.evidence.retrievedAt,
    url: "https://catalog.data.metro.tokyo.lg.jp/dataset/t000014d2000000029",
    licence: "CC BY 4.0",
    licenceUrl,
    attribution,
    terms: "https://portal.data.metro.tokyo.lg.jp/terms/",
    coverage:
      "Metropolitan road survey in the 23 special wards, FY2020–23. Includes shrubs and repeated rows. Tama is separate and excluded. Positions are approximate. No individual dates or persistent IDs.",
    coordinateReferenceSystem:
      "Published longitude and latitude in degrees, unchanged. Datum unspecified. Checked alignment against GSI road centre lines in all 23 wards.",
    transformations:
      "CP932 decoded as Shift_JIS. One-based CSV record number within release. Japanese plant, ward and road labels retained. Height and crown spread in m, circumference in cm. Blank dimensions unknown.",
    requests: [
      { ...metadata.evidence, charset: "utf-8" },
      { ...source.evidence, charset: "shift_jis" },
    ],
  };
}
if (import.meta.main) {
  const root = resolve("data/raw");
  const source = await acquireTokyo(root);
  const temp = resolve(root, `tokyo-${process.pid}.tmp`);
  await writeFile(temp, JSON.stringify({ sources: [source] }, null, 2), { flag: "wx" });
  await rename(temp, resolve(root, "tokyo-provenance.json"));
  console.log(`Retrieved Tokyo: ${source.count} records`);
}
