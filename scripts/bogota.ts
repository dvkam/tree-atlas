import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { ccBy, point } from "./ckan.ts";
import { auditMunicipal } from "./download-municipal.ts";
import { readBody, sha256Bytes } from "./http-body.ts";

const catalogue =
  "https://datosabiertos.bogota.gov.co/api/3/action/package_search?q=%C3%A1rbol%20patrimonial";
const layer = "https://geoportal.jbb.gov.co/agc/rest/services/IDECA/arbolpatrimonial/MapServer/0";
const title = "Árbol patrimonial o de interés público";
const id = "6f24d2f4-7468-42b8-af66-da2a09ff6551";
const metadata = {
  id: "bogota",
  url: "https://datosabiertos.bogota.gov.co/dataset/arboles-patrimoniales",
  attribution:
    "Jardín Botánico de Bogotá - José Celestino Mutis. Árbol patrimonial o de interés público. Bogotá D.C. Tree Atlas selected and formatted fields and requested WGS84 positions.",
  licence: "CC BY 4.0",
  licenceUrl: ccBy,
  coverage:
    "Heritage and public-interest register only, including palms and a shrub. SI records were marked present and NO records absent. Update dates cannot establish observation dates, present condition or removal. Position accuracy unknown.",
  coordinateReferenceSystem:
    "MAGNA-SIRGAS (EPSG:4686). ArcGIS outSR=4326 checked against Longitud and Latitud.",
} as const;

export function verifyBogotaGrant(input: unknown) {
  const { result } = z
    .object({
      success: z.literal(true),
      result: z.object({ results: z.array(z.looseObject({ id: z.string() })) }),
    })
    .parse(input);
  const pkg = z
    .object({
      name: z.literal("arboles-patrimoniales"),
      title: z.literal(title + ". Bogotá D.C."),
      organization: z.object({ name: z.literal("jardin-botanico-de-bogota") }),
      state: z.literal("active"),
      private: z.literal(false),
      isopen: z.literal(true),
      license_id: z.literal("CC-BY-4.0"),
      license_url: z.literal(ccBy),
      resources: z.array(z.looseObject({ url: z.string() })),
    })
    .parse(result.results.find((entry) => entry.id === id));
  z.object({
    state: z.literal("active"),
    id: z.literal("4b835932-7fed-4ae4-8ae6-35a60235621a"),
    format: z.literal("Esri REST"),
  }).parse(pkg.resources.find((entry) => entry.url === layer));
}

const text = z.string().trim().min(1);
const key = z.int().positive();
const record = z.object({
  attributes: z.object({
    OBJECTID: key,
    Codigo_Arbol: z.string().regex(/^\d{14}$/u),
    Nombre_Esp: text,
    NombreCientifico: text,
    Altura_Total: z.number().positive(),
    Latitud: z.number(),
    Longitud: z.number(),
    CodLocalidad: z.string().regex(/^\d{2}$/u),
    Exaltacion: z.enum(["Árbol patrimonial", "Árboles patrimoniales", "Árbol de interés público"]),
    Existencia: z.enum(["SI", "NO"]),
    Biotipo: z.enum(["Palma", "Latifoliadas", "Coniferas", "Arbusto", "Liliacea"]),
  }),
  geometry: z.object({ x: z.number(), y: z.number() }),
});
export function bogotaRecord(
  input: unknown,
  expectedId: number,
  districts: ReadonlyMap<string, string>,
) {
  const {
    attributes: r,
    geometry: { x, y },
  } = record.parse(input);
  if (r.OBJECTID !== expectedId) throw Error("Bogotá object ID set changed");
  const district = districts.get(r.CodLocalidad);
  if (!district) throw Error(`Unknown Bogotá district ${r.CodLocalidad}`);
  if (Math.abs(x - r.Longitud) > 1e-7 || Math.abs(y - r.Latitud) > 1e-7)
    throw Error(`Conflicting Bogotá coordinates for ${r.Codigo_Arbol}`);
  const present = r.Existencia === "SI";
  return point([-74.25, 4.5, -73.98, 4.86], [x, y], r.Codigo_Arbol, {
    commonName: r.Nombre_Esp,
    scientificName: r.NombreCientifico === r.Nombre_Esp ? null : r.NombreCientifico,
    location: [present ? "" : "Ausente", r.Exaltacion, r.Biotipo, district]
      .filter(Boolean)
      .join(" · "),
    sourceStatus: r.Existencia,
    ...(present
      ? { status: "existing", height: { kind: "value", value: r.Altura_Total, unit: "m" } }
      : {
          qualityNotes: ["The register marks this individual as absent. Date and cause unknown."],
        }),
  });
}

async function download(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(90000) });
  if (response.status !== 200) throw Error(`HTTP ${response.status} for ${url}`);
  return { ...(await readBody(response)), retrievedAt: new Date().toISOString() };
}

export async function acquireBogota(root: string, fetchBody = download) {
  const requests: { url: string; sha256: string; retrievedAt: string; charset: string }[] = [];
  async function get(url: string): Promise<unknown> {
    const { sha256, charset, text: body, retrievedAt } = await fetchBody(url);
    requests.push({ url, sha256, charset, retrievedAt });
    return JSON.parse(body);
  }
  verifyBogotaGrant(await get(catalogue));
  const service = z
    .object({
      name: z.literal(title),
      copyrightText: z.literal("Jardín Botánico de Bogotá - José Celestino Mutis"),
      sourceSpatialReference: z.object({ wkid: z.literal(4686) }),
      geometryType: z.literal("esriGeometryPoint"),
      maxRecordCount: key,
      fields: z.array(z.looseObject({ name: z.string() })),
    })
    .parse(await get(layer + "?f=json"));
  const { domain } = z
    .object({
      domain: z.object({ codedValues: z.array(z.object({ code: text, name: text })) }),
    })
    .parse(service.fields.find((field) => field.name === "CodLocalidad"));
  const districts = new Map(domain.codedValues.map((d) => [d.code, d.name]));
  if (districts.size !== domain.codedValues.length) throw Error("Repeated Bogotá district code");
  const query = (args: string) => get(layer + "/query?where=1=1&" + args + "&f=json");
  const check = async () => {
    const { count } = z.object({ count: key }).parse(await query("returnCountOnly=true"));
    const { objectIds } = z
      .object({
        objectIdFieldName: z.literal("OBJECTID"),
        objectIds: z.array(key),
      })
      .parse(await query("returnIdsOnly=true"));
    // The full special register fits one response. Never accept a truncated page.
    if (
      count > service.maxRecordCount ||
      objectIds.length !== count ||
      new Set(objectIds).size !== count
    )
      throw Error("Recheck Bogotá coverage");
    return objectIds.sort((a, b) => a - b);
  };
  const ids = await check();
  const fields =
    "OBJECTID,Codigo_Arbol,Nombre_Esp,NombreCientifico,Altura_Total,Latitud,Longitud,CodLocalidad,Exaltacion,Existencia,Biotipo";
  const page = z
    .object({
      geometryType: z.literal("esriGeometryPoint"),
      spatialReference: z.object({ wkid: z.literal(4326) }),
      fieldAliases: z.object({ Altura_Total: z.literal("Altura Total (metros)") }),
      exceededTransferLimit: z.literal(false).optional(),
      features: z.array(z.unknown()).length(ids.length),
    })
    .parse(await query("outFields=" + fields + "&orderByFields=OBJECTID&outSR=4326"));
  const features = page.features.map((row, index) => {
    const expected = ids[index];
    if (!expected) throw Error("Missing Bogotá object ID");
    return bogotaRecord(row, expected, districts);
  });
  const bbox = auditMunicipal(features);
  if (JSON.stringify(ids) !== JSON.stringify(await check()))
    throw Error("Bogotá changed during acquisition");
  const payload = Buffer.from(JSON.stringify({ type: "FeatureCollection", features }));
  const sha256 = sha256Bytes(payload);
  const file = "bogota-" + sha256.slice(0, 16) + ".json";
  await mkdir(root, { recursive: true });
  await writeFile(resolve(root, file), payload);
  return {
    ...metadata,
    scope: "full",
    file,
    sha256,
    count: features.length,
    bbox,
    retrievedAt: z.iso.datetime().parse(requests.at(-1)?.retrievedAt),
    requests,
  };
}
