import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { acquireCity } from "../scripts/download-europe-cities.ts";
import { auditMunicipal } from "../scripts/download-municipal.ts";
import {
  dortmund,
  namur,
  neuss,
  prague,
  pragueContains,
  reykjavik,
} from "../scripts/europe-cities.ts";
import { cityDirectory, cityShortcuts } from "../src/city-directory.ts";
import { locations } from "../src/datasets.ts";

it("finds the new cities and countries by local spelling", () => {
  const directory = cityDirectory([...locations]);
  for (const [name, id] of [
    ["Praha", "prague"],
    ["Česko", "prague"],
    ["Ísland", "reykjavik"],
    ["Merk tré í Reykjavík", "reykjavik"],
    ["Namen", "namur"],
  ] as const) {
    expect(cityShortcuts(directory, name).matches[0]?.dataset.id).toBe(id);
  }
});

it("keeps an exact country ahead of a partial place alias after folding accents", () => {
  // Compare this pair independently of unrelated place names such as West Island.
  const directory = cityDirectory(
    locations.filter((row) => row.id === "reykjavik" || row.id === "providence"),
  );
  expect(cityShortcuts(directory, "Ísland").matches.map((m) => m.dataset.id)).toEqual([
    "reykjavik",
    "providence",
  ]);
  expect(cityShortcuts(directory, "Rhode Island").matches[0]?.dataset.id).toBe("providence");
});

const ring = [
  [14.3, 50],
  [14.5, 50],
  [14.5, 50.1],
  [14.4, 50.05],
  [14.3, 50.1],
  [14.3, 50],
];
function polygon(rings: number[][][]) {
  return {
    geometryType: "esriGeometryPolygon",
    spatialReference: { wkid: 4326 },
    features: [{ attributes: { kod: 554782, nazev: "Praha" }, geometry: { rings } }],
  };
}
it("clips to Prague, including concavities, and fails on ambiguous or unexpected boundaries", () => {
  const inside = pragueContains(polygon([ring]));
  expect(inside([14.4, 50.02])).toBe(true);
  expect(inside([14.4, 50.08])).toBe(false);
  expect(inside([14.32, 50.08])).toBe(true);
  expect(inside([14.6, 50.08])).toBe(false);
  expect(() => inside([14.4, 50.05])).toThrow("boundary");
  expect(() => pragueContains(polygon([ring.slice(1)]))).toThrow("Open");
  expect(() => pragueContains(polygon([ring, ring]))).toThrow("rings");
  expect(() => pragueContains(polygon([ring.map((a) => a.toReversed())]))).toThrow("rings");
});
it("distinguishes individual IDs from protected listing codes in Prague", () => {
  const row = {
    ID_ISOP: 53469,
    KOD: 104881,
    TYP: 3,
    NAZEV: "Duby v lesoparku Na Cibulkách",
    DRUH: "dub letní",
  };
  const a = prague(row, [14.350659010824158, 50.064582759373515]);
  const b = prague({ ...row, ID_ISOP: 53470, DRUH: null }, [14.35, 50.06]);
  auditMunicipal([a, b]);
  expect(a.properties.atlas).toMatchObject({
    sourceId: "53469",
    commonName: "dub letní",
    tag: "104881",
    location: "Praha · Duby v lesoparku Na Cibulkách",
    qualityNotes: [expect.stringContaining("group"), expect.stringContaining("share")],
  });
  expect(b.properties.atlas.commonName).toBeNull();
  expect(() => prague({ ...row, TYP: 4 }, [14.35, 50.06])).toThrow("TYP");
});
const grove = {
  OBJECTID: 165826,
  TEG: "Trjálundur",
  FLOKKUR: "Hverfistré",
  HEIMILD: "Skógræktarfélag Reykjavíkur",
  AR: 2024,
  UPPLYS: "unpublished narrative",
};
it("keeps the Reykjavík credit without treating a grove as a species or award year as planting", () => {
  const tree = reykjavik(grove, [-21.795228776434946, 64.11187660631857]).properties.atlas;
  expect(tree).toMatchObject({
    sourceId: "165826",
    commonName: null,
    plantingYear: null,
    observedAt: null,
    sourceStatus: "Hverfistré",
    qualityNotes: [expect.stringContaining("grove"), expect.stringContaining(grove.HEIMILD)],
  });
  expect(JSON.stringify(tree)).not.toContain("narrative");
  expect(() => reykjavik(grove, [64.1, -21.8])).toThrow("coordinates");
});
const belgian = {
  identifiant: "11442",
  acom_nom_m: "JAMBES",
  rue_nom: "Rue Van Opré",
  genre: "Carpinus",
  nom_vernaculaire: "Charme",
  nom_latin: "Carpinus betulus",
  date_plantation: "",
  annee_plantation: "",
  stade_dev: "Jeune",
  mesur1_date: "2022-11-30",
  mesur2_date: "",
  abattu: "",
  abattu_date: "",
  geo_point_2d: "50.4575674238, 4.8712471601",
  geo_shape: '{"coordinates":[4.8712471601,50.4575674238],"type":"Point"}',
  photo_url: "omitted",
  adr_no_pol: "omitted",
};
it("checks both Namur coordinate fields and preserves measurement chronology", () => {
  const row = namur({ ...belgian, mesur2_date: "2024-01-02" }, "2026-12-27");
  expect(row.properties.atlas).toMatchObject({
    observedAt: "2024-01-02",
    age: "Jeune",
    location: "Rue Van Opré · JAMBES",
    height: { kind: "unknown" },
  });
  expect(JSON.stringify(row)).not.toContain("omitted");
  expect(
    namur({ ...belgian, date_plantation: "2023-01-01", annee_plantation: "2023" }, "2026-12-27")
      .properties.atlas,
  ).toMatchObject({
    plantingYear: 2023,
    observedAt: null,
    qualityNotes: [expect.stringContaining("precedes")],
  });
  expect(() =>
    namur({ ...belgian, geo_point_2d: "4.8712471601, 50.4575674238" }, "2026-12-27"),
  ).toThrow("point");
  expect(() => namur({ ...belgian, mesur2_date: "2020-01-01" }, "2026-12-27")).toThrow("dates");
});
const german = {
  geo_point_2d: "51.53386185714599, 7.603687360233009",
  art_botani: "FAGUS SPEC.",
  art_deutsc: "BUCHE",
  pflanzjahr: "1948",
  stadtbezbe: "Brackel",
  statbezibe: "Wickede",
  ubz: "Wickede Dorf",
  id: "00008100:000a0000",
  ostwert: "403152.1134673248",
  hochwert: "5710119.141764606",
  kommune: "Dortmund",
};
it("checks Dortmund projected coordinates and opaque IDs", () => {
  const r = dortmund(german, 2026);
  expect(r.geometry.coordinates).toEqual([7.603687360233009, 51.53386185714599]);
  expect(r.properties.atlas).toMatchObject({
    sourceId: "00008100:000a0000",
    plantingYear: 1948,
    location: "Wickede Dorf · Wickede · Brackel",
    commonName: "BUCHE",
  });
  expect(() => dortmund({ ...german, ostwert: "403151" }, 2026)).toThrow("UTM");
  expect(() => dortmund({ ...german, id: "8100:a0000" }, 2026)).toThrow("id");
});

const neussCsv = [
  "column_1;column_3;column_4;column_7;column_8;column_9;berechnung2",
  "172833;01 Innenstadt;Anlage Neuer Stadtgarten / Rosengarten;Eibe;Taxus baccatus;1980;51.19234537064438, 6.694867014884939",
  "172833;01 Innenstadt;Anlage Neuer Stadtgarten / Rosengarten;Eibe;Taxus baccatus;1980;51.19234537064438, 6.694867014884939",
  "396751;01 Innenstadt;Sebastianusstraße;Gleditschie;Gleditsia triacanthos;01;",
].join("\n");
it("keeps repeated Neuss IDs, missing positions and implausible years distinguishable", () => {
  const rows = neuss(neussCsv, 2026);
  auditMunicipal(rows);
  expect(rows.map((r) => r.properties.atlas.sourceId)).toEqual(["172833:1", "172833:2", "396751"]);
  expect(rows[1]?.properties.atlas).toMatchObject({
    tag: "172833",
    qualityNotes: [expect.stringContaining("share")],
  });
  expect(rows[2]?.geometry).toBeNull();
  expect(rows[2]?.properties.atlas).toMatchObject({
    plantingYear: null,
    qualityNotes: [expect.stringContaining("01"), expect.stringContaining("coordinates")],
  });
});
it("rechecks the Opendatasoft grant, processed date and count around the export", async () => {
  const root = await mkdtemp(join(tmpdir(), "europe-cities-"));
  const meta = {
    title: "Stadt Neuss: Baumbestand",
    publisher: "Stadt Neuss",
    license: "Creative Commons CC Zero License (cc-zero)",
    license_url: "http://dcat-ap.de/def/licenses/cc-zero",
    attributions: null,
    modified: "2026-12-23T05:11:08+00:00",
    data_processed: "2026-12-23T05:11:08+00:00",
    records_count: 3,
  };
  function run(change: Partial<typeof meta>, after = 3) {
    let i = 0;
    return acquireCity("neuss", root, async (url) => {
      i++;
      if (url.includes("/exports/")) return new Response(neussCsv);
      if (url.includes("/records?")) return Response.json({ total_count: i === 2 ? 3 : after });
      return Response.json({
        dataset_id: "stadt-neuss-baumbestand",
        data_visible: true,
        fields: [{ name: "berechnung2", type: "geo_point_2d" }],
        metas: { default: i === 1 ? meta : { ...meta, ...change } },
      });
    });
  }
  try {
    expect((await run({})).count).toBe(3);
    await expect(run({ license: "restricted" })).rejects.toThrow("license");
    await expect(run({ data_processed: "2026-12-23T05:11:09+00:00" })).rejects.toThrow(
      "Inconsistent",
    );
    await expect(run({}, 4)).rejects.toThrow("Inconsistent");
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

it("validates the Reykjavík grant and ordered page against both ID sets", async () => {
  const root = await mkdtemp(join(tmpdir(), "europe-lukr-"));
  const licenseInfo =
    "<div>©Reykjavíkurborg - LUKR</div><div>Engar takmarkanir á notkun þegar tekið hefur verið tillit til sæmdarréttar. Notendur bera sjálfir ábyrgð á því að fylgjast með breytingum á gögnum.</div>";
  const metadata = {
    id: "3b32e7f72cee4250906593558a1034a3",
    orgId: "QHgqMkUgzuUR38xT",
    access: "public",
    title: "Merk_tre_i_Reykjavik",
    url: "https://lukrgatt.reykjavik.is/server/rest/services/OpinGognNatturufar/Merk_Tre_i_Reykjavik/MapServer",
    licenseInfo,
  };
  const geometryType = "esriGeometryPoint";
  const layer = {
    id: 0,
    name: "Merk_Tre_i_Reykjavik",
    geometryType,
    extent: { spatialReference: { latestWkid: 3057 } },
    maxRecordCount: 2000,
  };
  const ids = { objectIdFieldName: "OBJECTID", objectIds: [grove.OBJECTID] };
  const page = {
    geometryType,
    spatialReference: { wkid: 4326 },
    features: [{ attributes: grove, geometry: { x: -21.795228776434946, y: 64.11187660631857 } }],
  };
  const count = { count: 1 };
  function run(grant = metadata, body = page, after = ids) {
    const queue = [grant, layer, count, ids, body, after, count, layer];
    return acquireCity("reykjavik", root, async () => Response.json(queue.shift()));
  }
  try {
    const source = await run();
    expect(source.requests).toHaveLength(8);
    expect(source.requests[4]?.url).toContain("outFields=OBJECTID,TEG,FLOKKUR,HEIMILD&outSR=4326");
    await expect(run({ ...metadata, licenseInfo: licenseInfo + "restricted" })).rejects.toThrow(
      "licenseInfo",
    );
    await expect(run(metadata, { ...page, features: [] })).rejects.toThrow("features");
    await expect(run(metadata, page, { ...ids, objectIds: [1] })).rejects.toThrow("changed");
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
