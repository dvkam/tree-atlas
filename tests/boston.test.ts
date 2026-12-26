import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { boston, bostonRecord } from "../scripts/boston.ts";
import { acquire } from "../scripts/ckan.ts";
import { importInventory } from "../src/import.ts";
import { treeTitle } from "../src/record-format.ts";

const record = {
  id: "6021",
  spp_com: "Maple, Red",
  spp_bot: "Acer rubrum",
  date_plant: "Spring 2025",
  dbh: "3.00000000",
  neighborhood: "East Boston",
  street: "Central Square",
  park: "",
  suffix: "",
  x_longitude: "-71.0390015",
  y_latitude: "42.3743477",
  shape_wkt: "POINT (-71.038999998999941 42.374348000000055)",
};
const date = "2026-12-26";
function read(fields: Partial<typeof record>) {
  const feature = bostonRecord(
    { ...record, ...fields, address: "omit number", site: "ignore site" },
    date,
  );
  const [tree] = importInventory("boston", { type: "FeatureCollection", features: [feature] });
  if (!tree) throw Error("No record");
  return tree;
}

it("keeps the publisher's coordinates and units, omitting address and site numbers", () => {
  const tree = read({ suffix: "A" });
  expect(tree).toMatchObject({
    position: [-71.0390015, 42.3743477],
    commonName: "Maple, Red",
    scientificName: "Acer rubrum",
    diameterAtBreastHeight: "3 in",
    circumference: { kind: "unknown" },
    plantingYear: 2025,
    observedAt: null,
    status: "unknown",
    location: "Central Square · East Boston",
  });
  expect(tree.qualityNotes?.join(" ")).toContain("assumed");
  expect(JSON.stringify(tree)).not.toMatch(/omit number|ignore site/u);
  const other = read({
    park: "Boston Common",
    date_plant: "Fall 2027",
    dbh: "0",
    spp_com: "--",
    spp_bot: "--",
  });
  expect(other.location).toBe("Boston Common · East Boston");
  expect(other.plantingYear).toBeNull();
  expect(other.diameterAtBreastHeight).toBeUndefined();
  expect(other.scientificName).toBeNull();
  expect(other.commonName).toBeNull();
});

it.each([
  "Stump",
  "Vacant Unacceptable/Retired",
  "Vacant site small",
  "Empty Pit/Planting Site",
  "Scheduled Planting Site - Fall 2026",
])("keeps %s out of species suggestions even with a conflicting species", (label) => {
  for (const field of ["spp_com", "spp_bot"]) {
    const tree = read({ [field]: label });
    expect(tree).toMatchObject({
      commonName: null,
      scientificName: null,
      sourceStatus: label,
      status: "unknown",
      plantingYear: null,
    });
    expect(treeTitle(tree)).toBe("Inventory record");
    expect(tree.diameterAtBreastHeight).toBeUndefined();
    expect(tree.location).toContain(label);
    expect(tree.qualityNotes?.join(" ")).toContain("Conflicting");
  }
});

it("rejects swapped, mismatched and unparseable coordinates", () => {
  expect(() =>
    read({ x_longitude: "42.37", y_latitude: "-71.04", shape_wkt: "POINT (42.37 -71.04)" }),
  ).toThrow("Unexpected coordinates");
  expect(() => read({ shape_wkt: "POINT (-71.04 42.37)" })).toThrow("Inconsistent");
  expect(() => read({ x_longitude: "" })).toThrow("x_longitude");
});

it("checks both the linked CSV hash and the count after download", async () => {
  const csv =
    Object.keys(record).join(",") +
    "\n" +
    Object.values(record)
      .map((v) => `"${v}"`)
      .join(",");
  const { catalogue } = boston;
  function responses(hash: string) {
    const metadata = {
      success: true,
      result: {
        title: catalogue.title,
        state: "active",
        private: false,
        isopen: true,
        organization: { title: catalogue.publisher },
        license_id: catalogue.licenseId,
        license_title: catalogue.licenseTitle,
        license_url: catalogue.licenseUrl,
        resources: [
          {
            url: boston.distribution,
            format: "CSV",
            state: "active",
            size: csv.length,
            hash,
            last_modified: date,
          },
        ],
      },
    };
    const queue = [
      Response.json(metadata),
      Response.json({ count: 1 }),
      new Response(csv),
      Response.json({ count: 2 }),
    ];
    return async () => queue.shift() ?? Response.error();
  }
  await expect(acquire(boston, ".", responses("0".repeat(32)))).rejects.toThrow("Distribution");
  await expect(
    acquire(boston, ".", responses(createHash("md5").update(csv).digest("hex"))),
  ).rejects.toThrow("Inconsistent count");
});
