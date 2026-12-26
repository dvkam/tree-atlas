import { expect, it } from "vitest";
import { quebec, quebecRecord } from "../scripts/quebec.ts";
import { importInventory } from "../src/import.ts";

const record = {
  ID: "2",
  TYPE_LIEU: "Lieu public",
  TYPE_PROP: "Public",
  NOM_LATIN: "Acer saccharinum",
  NOM_FRANCAIS: "érable argenté",
  NOM_TOPOGRAPHIE: "Parc Gérard-Marchand",
  DIAMETRE: "55",
  POSITION_MESURE: "DHP",
  MULTI_TRONC: "N",
  DATE_PLANTE: "",
  LATITUDE: "46.83821799327953",
  LONGITUDE: "-71.2389072098606",
};
const date = "2026-12-26";
function read(fields: Partial<typeof record>) {
  return quebecRecord({ ...record, ...fields }, date).properties.atlas;
}

it("reads the UTF-8 Québec City CSV with longitude first and preserves French names", () => {
  const header = Object.keys(record).join(",");
  const values = Object.values(record).join(",");
  const bytes = Buffer.from(`\uFEFF${header}\r\n${values}\r\n`);
  const features = quebec.parse(bytes, date);
  const [tree] = importInventory("quebec", { type: "FeatureCollection", features });
  expect(tree).toMatchObject({
    sourceId: "2",
    idScope: "release",
    position: [-71.2389072098606, 46.83821799327953],
    commonName: "érable argenté",
    scientificName: "Acer saccharinum",
    location: "Parc Gérard-Marchand · Lieu public · Public",
    diameterAtBreastHeight: "55 cm",
    circumference: { kind: "unknown" },
    plantingYear: null,
    observedAt: null,
    status: "unknown",
  });
  expect(() => read({ LATITUDE: record.LONGITUDE, LONGITUDE: record.LATITUDE })).toThrow(
    "Unexpected coordinates",
  );
  expect(() => read({ POSITION_MESURE: "DBH" })).toThrow("POSITION_MESURE");
  expect(() => quebec.parse(Uint8Array.of(0xff), date)).toThrow("encoded");
});

it("retains site categories without private labels or street numbers", () => {
  for (const property of ["Privés", "Public:Terrain Privé", "Privés:OMHQ", "Cas Spéciaux"]) {
    const row = read({ TYPE_PROP: property, TYPE_LIEU: "tronçon", NOM_TOPOGRAPHIE: "Rue privée" });
    expect(row.location).toBe("tronçon · " + property);
    expect(JSON.stringify(row)).not.toContain("Rue privée");
  }
  expect(read({ NOM_TOPOGRAPHIE: "Rue de Québec 123" }).location).toBe("Lieu public · Public");
});

it("reserves breast-height diameter for DHP and keeps conflicting measurement codes visible", () => {
  const stump = read({ POSITION_MESURE: "DHS" });
  const mean = read({ POSITION_MESURE: "M" });
  const missing = read({ POSITION_MESURE: "" });
  const suspect = read({ DIAMETRE: "470" });
  for (const tree of [stump, mean, missing, suspect, read({ DIAMETRE: "0" })]) {
    expect(tree.diameterAtBreastHeight).toBeUndefined();
    expect(tree.circumference.kind).toBe("unknown");
    expect(tree.status).toBe("unknown");
  }
  expect(stump.qualityNotes?.join(" ")).toContain("stump height (DHS) is 55 cm");
  expect(mean.qualityNotes?.join(" ")).toContain("Average trunk diameter (M) is 55 cm");
  expect(mean.qualityNotes?.join(" ")).toContain("conflicts");
  expect(missing.qualityNotes?.join(" ")).toContain("unspecified");
  expect(suspect.qualityNotes?.join(" ")).toContain("470 cm");
});

it("keeps hedge and unknown categories outside species suggestions", () => {
  for (const label of [
    "Orme privé en haie",
    "Conifère privé en haie",
    "Arbre feuillu privé en haie",
    "Essence à déterminer",
  ]) {
    const tree = read({ NOM_LATIN: label, NOM_FRANCAIS: label });
    expect(tree).toMatchObject({ commonName: null, scientificName: null });
    expect(tree.qualityNotes?.join(" ")).toContain(label);
  }
  expect(read({ DATE_PLANTE: "2026-12-27" }).plantingYear).toBeNull();
  expect(read({ DATE_PLANTE: "2021-06-08" })).toMatchObject({
    plantingYear: 2021,
    observedAt: null,
  });
});
