import { z } from "zod";
import { ccBy, point } from "./ckan.ts";
import type { Source } from "./ckan.ts";
import { records } from "./csv.ts";

const decimal = z
  .string()
  .regex(/^-?\d+(?:\.\d+)?$/u)
  .transform(Number)
  .pipe(z.number());
const text = z.string().trim();
const row = z.object({
  ID: z.string().regex(/^[1-9]\d*$/u),
  TYPE_LIEU: z.enum(["Lieu public", "tronçon", "Non disponible"]),
  TYPE_PROP: text,
  NOM_LATIN: text,
  NOM_FRANCAIS: text,
  NOM_TOPOGRAPHIE: text,
  DATE_PLANTE: z.union([z.literal(""), z.iso.date()]),
  DIAMETRE: z.union([z.literal("").transform(() => null), decimal.pipe(z.number().nonnegative())]),
  POSITION_MESURE: z.enum(["DHP", "DHS", "M", ""]),
  MULTI_TRONC: z.enum(["O", "N", ""]),
  LATITUDE: decimal,
  LONGITUDE: decimal,
});

// NOM_TOPOGRAPHIE can contain a full address. Allow only unnumbered place and
// street names on sites marked solely Public. Keep mixed property codes verbatim.
const publicLabel =
  /^(?:Parc|Rue|Avenue|Boulevard|Piste|Chemin|Place|Promenade|Jardin|Route|Côte|Boisé) [\p{L}\p{M} ’'-]+$/u;
const placeholder = /^(?:Essence à déterminer|.+ privé en haie)$/iu;

export function quebecRecord(input: unknown, asOf: string) {
  const r = row.parse(input);
  const notes: string[] = [];
  const place =
    r.TYPE_PROP === "Public" && publicLabel.test(r.NOM_TOPOGRAPHIE) ? r.NOM_TOPOGRAPHIE : null;
  const location =
    [place, r.TYPE_LIEU === "Non disponible" ? null : r.TYPE_LIEU, r.TYPE_PROP]
      .filter(Boolean)
      .join(" · ") || null;
  const unknown = placeholder.test(r.NOM_LATIN) || placeholder.test(r.NOM_FRANCAIS);
  if (unknown)
    notes.push(
      `The publisher's label “${[...new Set([r.NOM_LATIN, r.NOM_FRANCAIS])].filter(Boolean).join(" · ")}” does not identify a species.`,
    );

  let diameter = null;
  const value = r.DIAMETRE;
  if (value !== null && value > 0) {
    switch (r.POSITION_MESURE) {
      case "DHP":
        if (value > 300) notes.push(`Suspect source diameter at breast height of ${value} cm.`);
        else diameter = `${value} cm`;
        break;
      case "DHS":
        notes.push(
          `Diameter at stump height (DHS) is ${value} cm. This measurement does not indicate removal.`,
        );
        break;
      case "M":
        notes.push(`Average trunk diameter (M) is ${value} cm.`);
        break;
      case "":
        notes.push(`Trunk diameter is ${value} cm. Measurement height is unspecified.`);
        break;
    }
  }
  if (r.POSITION_MESURE === "M" && r.MULTI_TRONC === "N")
    notes.push("Average diameter code conflicts with the single-trunk flag.");
  if (r.MULTI_TRONC === "O" && r.POSITION_MESURE !== "M")
    notes.push("The source identifies multiple trunks.");

  let plantingYear = null;
  if (r.DATE_PLANTE) {
    if (r.DATE_PLANTE <= asOf && r.DATE_PLANTE >= "1000-01-01")
      plantingYear = Number(r.DATE_PLANTE.slice(0, 4));
    else notes.push(`Unconfirmed planting date “${r.DATE_PLANTE}”.`);
  }
  return point([-71.75, 46.6, -71, 47.1], [r.LONGITUDE, r.LATITUDE], r.ID, {
    location,
    scientificName: unknown ? null : r.NOM_LATIN || null,
    commonName: unknown ? null : r.NOM_FRANCAIS || null,
    plantingYear,
    ...(diameter ? { diameterAtBreastHeight: diameter } : {}),
    ...(notes.length ? { qualityNotes: notes } : {}),
  });
}

export function quebecCount(resourceId: string): NonNullable<Source["count"]> {
  return async (get) => {
    const url = `https://www.donneesquebec.ca/recherche/api/3/action/datastore_search?resource_id=${resourceId}&limit=1`;
    return z
      .object({
        success: z.literal(true),
        result: z.object({
          resource_id: z.literal(resourceId),
          total_estimation_threshold: z.null(),
          total_was_estimated: z.literal(false),
          total: z.int().positive(),
        }),
      })
      .parse(await get(url)).result.total;
  };
}

const resource = "13a51853-a5b5-4add-8791-02ccba5c1be7";
export const quebec: Source = {
  id: "quebec",
  url: "https://www.donneesquebec.ca/recherche/dataset/vque_26",
  attribution:
    "Ville de Québec, Arbres répertoriés via Données Québec. Fields selected and adapted by Tree Atlas.",
  licence: "CC BY 4.0",
  licenceUrl: ccBy,
  coverage:
    "Québec City register of public, private and mixed sites, including hedges. Site labels do not establish ownership, access or maintenance. Only unnumbered public place and street names are shown. Diameter is in centimetres. Observation dates, current condition and position accuracy are unspecified.",
  coordinateReferenceSystem:
    "WGS84 longitude then latitude from CSV columns LONGITUDE and LATITUDE, matched to the publisher's Shapefile.",
  catalogue: {
    url: "https://www.donneesquebec.ca/recherche/api/3/action/package_show?id=vque_26",
    title: "Arbres répertoriés",
    publisher: "Ville de Québec",
    licenseId: "cc-by",
    licenseTitle: "Attribution (CC-BY 4.0)",
    licenseUrl: "https://www.donneesquebec.ca/licence/#cc-by",
  },
  distribution: `https://www.donneesquebec.ca/recherche/dataset/34103a43-3712-4a29-92e1-039e9188e915/resource/${resource}/download/vdq-arbrerepertorie.csv`,
  format: "CSV",
  count: quebecCount(resource),
  parse(bytes, asOf) {
    return Array.from(records(new TextDecoder("utf-8", { fatal: true }).decode(bytes)), (r) =>
      quebecRecord(r, asOf),
    );
  },
};
