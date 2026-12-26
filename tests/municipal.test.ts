import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { records } from "../scripts/csv.ts";
import { acquire, auditMunicipal } from "../scripts/download-municipal.ts";
import { copenhagen, helsinki, nottingham } from "../scripts/municipal.ts";
import { importInventory } from "../src/import.ts";

const danish = {
  uuid: "c5a24ab6-480a-4ced-a835-a5ba4ec71a28",
  id: "89493",
  traeart: "Acer pseudoplatanus",
  dansk_navn: "Ahorn",
  bydelsnavn: "Vesterbro-Kongens Enghave",
  planteaar: "1975",
  wkb_geometry: "POINT (12.57037997457256 55.66716678608724)",
};
const finnish = {
  id: "3",
  tunnus: "K-2510",
  kadunnimi: "MANNERHEIMINTIE",
  puistonnimi: "",
  suomenknimi: "ISOLEHTILEHMUS",
  suku: "Tilia",
  laji: "platyphyllos",
  kokoluokka: "50 - 70 cm",
  istutusvuosi: "",
  geom: "POINT (6675269.204795 25495280.061779)",
};
const uk = {
  attributes: {
    OBJECTID: 1,
    Tree_ID: "895520",
    Species: "Sorbus aria",
    Common_Name: "Whitebeam",
    Site_Name: "127-HRA-Bestwood",
    Ward: "Bestwood",
    Age: "Mature",
    Height_m: 9,
    Crown_Spread_m: 8,
    Crown_Radius_m: 4,
    Trunk_DBH_cm: 45,
    Long: 53.00896658,
    Lat: -1.16123257,
  },
  geometry: { x: 456376.4800001472, y: 346066.22999954986 },
};
it("keeps quoted newlines, accents and escaped quotes and rejects damaged CSV", () => {
  expect([...records('id;name;size\r\n1;"Linde; groß";2,5\r\n', ";")]).toEqual([
    { id: "1", name: "Linde; groß", size: "2,5" },
  ]);
  expect(() => Array.from(records("id;name\n1;A;B", ";"))).toThrow("CSV columns");
  expect([...records('id,name\r\n1,"Puu ""Ä""\nKøbenhavn"\r\n')]).toEqual([
    { id: "1", name: 'Puu "Ä"\nKøbenhavn' },
  ]);
  for (const s of ["a,a\nx,y", "a,b\nx", 'a,b\nx,"y', ""])
    expect(() => Array.from(records(s))).toThrow(/CSV/u);
});
it("retains Danish names and UUIDs, excludes private text and avoids future planting claims", () => {
  const a = copenhagen({ ...danish, donor: "private", bemaerkning: "private" }, 2026);
  const b = copenhagen(
    {
      ...danish,
      uuid: "26104c47-30ac-4b49-b8e6-89f852bf9653",
      planteaar: "2027",
      dansk_navn: "Alnus spaethii, ikke navngivet på dansk",
    },
    2026,
  );
  expect(JSON.stringify(a)).not.toContain("private");
  expect(a.geometry.coordinates).toEqual([12.57037997457256, 55.66716678608724]);
  auditMunicipal([a, b]);
  const trees = importInventory("copenhagen", { type: "FeatureCollection", features: [a, b] });
  expect(trees[0]).toMatchObject({
    sourceId: danish.uuid,
    idScope: "release",
    commonName: "Ahorn",
    tag: "89493",
    plantingYear: 1975,
    qualityNotes: [expect.stringContaining("share this tag")],
  });
  expect(trees[1]).toMatchObject({
    plantingYear: null,
    commonName: null,
  });
  expect(trees[1]?.qualityNotes).toContainEqual(expect.stringContaining("2027"));
  expect(() => auditMunicipal([a, a])).toThrow("Duplicate");
  expect(() => copenhagen({ ...danish, wkb_geometry: "POINT (55.66 12.57)" }, 2026)).toThrow(
    "position",
  );
});
it("checks EPSG:3879 north/east order against a separate WFS 4326 sample and preserves diameter classes", () => {
  const a = helsinki(finnish, 2026);
  expect(a.geometry.coordinates[0]).toBeCloseTo(24.9149244100855, 7);
  expect(a.geometry.coordinates[1]).toBeCloseTo(60.19022175382735, 7);
  expect(a.properties.atlas).toMatchObject({
    sourceId: "3",
    tag: "K-2510",
    scientificName: "Tilia platyphyllos",
    commonName: "ISOLEHTILEHMUS",
    diameterAtBreastHeight: "50–70 cm (class)",
    circumference: { kind: "unknown" },
    observedAt: null,
  });
  const b = helsinki({ ...finnish, kokoluokka: "70 cm -", istutusvuosi: "20100" }, 2026);
  expect(b.properties.atlas).toMatchObject({
    plantingYear: null,
    diameterAtBreastHeight: "70 cm and above (class)",
  });
  expect(() => helsinki({ ...finnish, geom: "POINT (25495280 6675269)" }, 2026)).toThrow(
    "position",
  );
  expect(() => helsinki({ ...finnish, kokoluokka: "70 mm" }, 2026)).toThrow("kokoluokka");
});
it("uses British grid geometry, keeps DBH separate from girth and rejects inconsistent pages", () => {
  const a = nottingham(uk, 1);
  expect(a.geometry.coordinates[0]).toBeCloseTo(-1.16123596, 6);
  expect(a.geometry.coordinates[1]).toBeCloseTo(53.00894715, 6);
  expect(a.properties.atlas).toMatchObject({
    sourceId: "895520",
    age: "Mature",
    diameterAtBreastHeight: "45 cm (estimated)",
    circumference: { kind: "unknown" },
    crown: { value: 8, unit: "m" },
    observedAt: null,
    status: "unknown",
  });
  expect(() => nottingham(uk, 2)).toThrow("ID mismatch");
  expect(() =>
    nottingham({ ...uk, attributes: { ...uk.attributes, Crown_Spread_m: 4 } }, 1),
  ).toThrow("crown");
});
it("keeps stumps, pits, inappropriate measurements and missing values distinguishable", () => {
  const a = nottingham(
    { ...uk, attributes: { ...uk.attributes, Age: "Stump", Height_m: 0, Trunk_DBH_cm: 153330 } },
    1,
  ).properties.atlas;
  expect(a).toMatchObject({
    sourceStatus: "Stump",
    age: null,
    height: { kind: "unknown" },
    status: "unknown",
  });
  expect(a.diameterAtBreastHeight).toBeUndefined();
  expect(a.qualityNotes).toContainEqual(expect.stringContaining("153330"));
  const b = nottingham(
    {
      ...uk,
      attributes: {
        ...uk.attributes,
        Age: null,
        Species: "!!Potential Planting Pit (Undefined)",
        Common_Name: "!Potential Planting Pit",
      },
    },
    1,
  ).properties.atlas;
  expect(b).toMatchObject({
    commonName: null,
    scientificName: null,
    sourceStatus: "!Potential Planting Pit",
  });
  expect(b.location).toContain("Potential Planting Pit");
});
it("stops at a changed grant or a truncated WFS download", async () => {
  const root = await mkdtemp(join(tmpdir(), "municipal-test-"));
  const fake = (text: string) =>
    Promise.resolve({
      text,
      retrievedAt: "2026-12-26T00:00:00.000Z",
      sha256: "0".repeat(64),
      charset: "utf-8",
    });
  try {
    await expect(acquire("nottingham", root, () => fake('{"access":"public"}'))).rejects.toThrow(
      "licenseInfo",
    );
    await expect(
      acquire("helsinki", root, () => fake("PuuAtlas of City of Helsinki")),
    ).rejects.toThrow("attribution");
    const input = [
      "PuuAtlas of City of Helsinki https://creativecommons.org/licenses/by/4.0/",
      '<wfs:FeatureCollection numberMatched="2"/>',
      Object.keys(finnish).join(",") + "\n" + Object.values(finnish).join(","),
    ];
    await expect(acquire("helsinki", root, () => fake(input.shift() ?? ""))).rejects.toThrow(
      "WFS count",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("does not display Finnish identification placeholders as species", () => {
  for (const placeholder of ["Määrittelemättä", "TunnistamatonHAVU", "TunnistamatonLEHTI"]) {
    const a = helsinki(
      { ...finnish, suku: placeholder, suomenknimi: placeholder, laji: "sp." },
      2026,
    ).properties.atlas;
    expect(a.commonName).toBeNull();
    expect(a.scientificName).toBeNull();
    expect(a.qualityNotes?.join(" ")).toContain(placeholder);
  }
  const b = helsinki(
    { ...finnish, suku: "Hippopha¿", laji: "rhamnoides", suomenknimi: "TYRNI" },
    2026,
  ).properties.atlas;
  expect(b.commonName).toBe("TYRNI");
  expect(b.scientificName).toBeNull();
  expect(b.qualityNotes?.join(" ")).toContain("Hippopha¿ rhamnoides");
});
