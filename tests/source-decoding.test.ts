import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { decodeBody, declaredCharset, sha256Bytes } from "../scripts/http-body.ts";
import { importInventory } from "../src/import.ts";

// Five feature lines copied byte-for-byte from Rotterdam WFS responses of 15 December 2026
// (ms:obs_bmn_alg, startIndex 0 and 70000, outputFormat "application/json; subtype=geojson").
// The service declares no charset. Bytes D7, C4, D6, C8, 91 and 92 are ×, Ä, Ö, È, ‘ and ’.
const fixture = new Uint8Array(
  await readFile(new URL("./fixtures/rotterdam-wfs-windows-1252.bin", import.meta.url)),
);
// The downloader is untyped JavaScript: a computed specifier keeps it out of the TypeScript
// program, and its exports are checked before use.
const northDownloader = "../scripts/download-expansion-north.mjs";
const fn = <T>() => z.custom<T>((value) => typeof value === "function");
const north = z
  .object({
    definitions: z.array(z.looseObject({ id: z.string() })),
    normalize:
      fn<
        (
          definition: unknown,
          id: string,
          properties: Record<string, unknown>,
          point: unknown,
        ) => Record<string, unknown>
      >(),
    geometry: fn<(feature: unknown) => unknown>(),
  })
  .parse(await import(northDownloader));
const featureSchema = z.object({
  type: z.literal("Feature"),
  properties: z.record(z.string(), z.unknown()),
  geometry: z.unknown(),
});
const collectionSchema = z.object({ features: z.array(featureSchema) });

describe("strict source decoding", () => {
  it("keeps the Rotterdam byte fixture unchanged", () => {
    expect(sha256Bytes(fixture)).toBe(
      "50f8a48ae1ab166607aaa578c7c65119196adfcd70c0667792679d18c2e726eb",
    );
  });

  it("refuses to guess: undeclared non-UTF-8 bytes and ISO-8859-1 control bytes fail loudly", () => {
    expect(() => decodeBody(fixture, { contentType: "application/json; subtype=geojson" })).toThrow(
      /not valid UTF-8/u,
    );
    expect(() => decodeBody(fixture, { override: "iso-8859-1" })).toThrow(/0x80–0x9F/u);
  });

  it("decodes Rotterdam as windows-1252, hashing the received bytes", () => {
    const body = decodeBody(fixture, {
      contentType: "application/json; subtype=geojson",
      override: "windows-1252",
    });
    expect(body).toMatchObject({ charset: "windows-1252", declared: null });
    expect(body.sha256).toBe(sha256Bytes(fixture));
    expect(body.text).not.toContain("�");
    const names = collectionSchema
      .parse(JSON.parse(body.text))
      .features.map((f) => [
        f.properties["BOOMSORTIMENT"],
        f.properties["BOOMSORTIMENT_NEDERLANDS"],
      ]);
    expect(names).toEqual([
      ["PLATANUS × HISPANICA", "ESDOORNBLADIGE PLATAAN"],
      ["ALNUS × SPAETHII 'SPAETH'", "SPÄTHS ELS"],
      ["TILIA CORDATA 'BÖHLJE'", "WINTERLINDE (CV)"],
      ["MAGNOLIA GRANDIFLORA 'GALISSONNIÈRE'", "ZUIDELIJKE MAGNOLIA (CV)"],
      ["AESCULUS HIPPOCASTANUM 'BAUMANNII'", "DUBBELBLOEMIGE PAARDENKASTANJE -NIET TOEPASSEN"],
    ]);
    expect(body.text).toContain("PTEROCAYRA STENOPTERA ‘FERN LEAF’");
  });

  it("runs the real Rotterdam download mapper and importer on the decoded fixture", () => {
    const rotterdam = north.definitions.find((definition) => definition.id === "rotterdam");
    if (rotterdam === undefined) throw new Error("Missing Rotterdam definition");
    const decoded = decodeBody(fixture, { override: "windows-1252" }).text;
    const features = collectionSchema.parse(JSON.parse(decoded)).features.map((feature, row) => {
      const id = `ms:obs_bmn_alg:row:${row + 1}`;
      const point = north.geometry(feature);
      return {
        type: "Feature",
        geometry: point,
        properties: {
          ...feature.properties,
          atlas: north.normalize(rotterdam, id, feature.properties, point),
        },
      };
    });
    const trees = importInventory("rotterdam", { type: "FeatureCollection", features });
    expect(trees.map((tree) => [tree.tag, tree.scientificName, tree.commonName])).toEqual([
      ["6056", "PLATANUS × HISPANICA", "ESDOORNBLADIGE PLATAAN"],
      ["6078", "ALNUS × SPAETHII 'SPAETH'", "SPÄTHS ELS"],
      ["7872", "TILIA CORDATA 'BÖHLJE'", "WINTERLINDE (CV)"],
      ["200890", "MAGNOLIA GRANDIFLORA 'GALISSONNIÈRE'", "ZUIDELIJKE MAGNOLIA (CV)"],
      [
        "196561",
        "AESCULUS HIPPOCASTANUM 'BAUMANNII'",
        "DUBBELBLOEMIGE PAARDENKASTANJE -NIET TOEPASSEN",
      ],
    ]);
    expect(JSON.stringify(trees)).not.toContain("�");
  });

  it("rejects a single-byte label on a valid UTF-8 body, as Turin declares", () => {
    const bytes = new TextEncoder().encode('{"descr_ambito":"Corso Unità d’Italia"}');
    expect(() =>
      decodeBody(bytes, { contentType: "application/json; subtype=geojson; charset=ISO-8859-1" }),
    ).toThrow(/valid multi-byte UTF-8/u);
    expect(
      decodeBody(bytes, {
        contentType: "application/json; subtype=geojson; charset=ISO-8859-1",
        override: "utf-8",
      }),
    ).toMatchObject({ text: '{"descr_ambito":"Corso Unità d’Italia"}', declared: "ISO-8859-1" });
  });

  it("reads charsets from headers and XML prologs, and rejects invalid UTF-8", () => {
    const xml = new TextEncoder().encode("<?xml version='1.0' encoding=\"UTF-8\" ?><a/>");
    expect(declaredCharset('text/xml; subtype="gml/3.2.1"; charset=UTF-8', xml)).toBe("UTF-8");
    expect(declaredCharset(null, xml)).toBe("UTF-8");
    expect(declaredCharset("application/json", new Uint8Array([0x7b, 0x7d]))).toBeNull();
    expect(() => decodeBody(new Uint8Array([0x22, 0xd7, 0x22]))).toThrow(/not valid UTF-8/u);
  });
});
