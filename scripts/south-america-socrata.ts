import { z } from "zod";
import { contains, positionSchema } from "../src/domain.ts";
import { blankRecord } from "./socrata-inventory.ts";
import type { SocrataInventory } from "./socrata-inventory.ts";

const positiveId = z.string().regex(/^[1-9]\d*$/u);
const text = z.string().trim().min(1);
const grant = {
  provenance: z.literal("official"),
  publicationStage: z.literal("published"),
  licenseId: z.literal("CC_40_BY_SA"),
  license: z.object({
    termsLink: z.literal("http://creativecommons.org/licenses/by-sa/4.0/legalcode"),
  }),
};
const terms = {
  licence: "CC BY-SA 4.0",
  licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
};

const laDoradaRow = z.object({
  objectid_1: positiveId,
  the_geom: z.object({ type: z.literal("Point"), coordinates: positionSchema }),
  nombre: text,
  cientifico: text.optional(),
  nom_via: text,
  barrio: text,
  ubicacion: text,
});
export function laDoradaTree(input: unknown) {
  const r = laDoradaRow.parse(input);
  const tree = blankRecord(r.objectid_1);
  tree.position = r.the_geom.coordinates;
  if (!contains([-74.71, 5.4, -74.62, 5.51], tree.position))
    throw Error(`Invalid La Dorada position for ${tree.sourceId}`);
  const generic = r.nombre === "Enredadera";
  tree.commonName = /^sp$/iu.test(r.nombre) || generic ? null : r.nombre;
  tree.scientificName = r.cientifico && r.cientifico !== r.nombre ? r.cientifico : null;
  tree.location = [generic ? r.nombre : "", r.nom_via.replaceAll("_", " "), r.ubicacion, r.barrio]
    .filter(Boolean)
    .join(" · ");
  return tree;
}
export const laDorada: SocrataInventory = {
  metadata: {
    id: "ladorada",
    url: "https://www.datos.gov.co/d/sfv6-4uvg",
    attribution:
      "Alcaldía de La Dorada, Caldas. ARBOLES_PLANAS. Fields selected and adapted by Tree Atlas under CC BY-SA 4.0.",
    ...terms,
    coverage:
      "Municipal planting inventory published in 2017. Includes palms, shrubs and climbing plants. Records can share points. Survey dates, position accuracy and present condition unknown.",
    coordinateReferenceSystem:
      "Socrata GeoJSON point, longitude then latitude. Survey datum unspecified.",
  },
  view: "sfv6-4uvg",
  key: "objectid_1",
  positionField: "the_geom",
  fields: "objectid_1,the_geom,nombre,cientifico,nom_via,barrio,ubicacion",
  validateView(view) {
    z.object({
      ...grant,
      id: z.literal("sfv6-4uvg"),
      name: z.literal("ARBOLES_PLANAS"),
      attribution: z.literal("Alcaldía de La Dorada, Caldas"),
      rowsUpdatedAt: z.literal(1513196494),
    }).parse(view);
  },
  parse: laDoradaTree,
};

const sentinel = "0.000000, 0.000000";
const coordinate = z
  .string()
  .regex(/^-?\d+(?:\.\d+)?$/u)
  .transform(Number)
  .pipe(z.number());
const latitudeLongitude = z.tuple([coordinate, coordinate]);
const capture = z
  .string()
  .regex(/^\d{2}\/\d{2}\/2025$/u)
  .transform((value) => value.split("/").reverse().join("-"))
  .pipe(z.iso.date());
const pereiraRow = z.object({
  n_del_individuo_en_el: positiveId,
  fecha_de_captura_de_la: capture.optional(),
  coordenadas_del_arbol: z.string(),
  nombre_comun_del_arbol: text.optional(),
});

export function pereiraTree(input: unknown) {
  const r = pereiraRow.parse(input);
  const tree = blankRecord(r.n_del_individuo_en_el);
  const notes: string[] = [];
  if (r.coordenadas_del_arbol === sentinel)
    notes.push("The source coordinate pair is zero. Location unknown.");
  else {
    const [lat, lon] = latitudeLongitude.parse(r.coordenadas_del_arbol.split(/,\s*/u));
    tree.position = [lon, lat];
    if (!contains([-75.87, 4.73, -75.61, 4.88], tree.position))
      throw Error(`Invalid Pereira position for ${tree.sourceId}`);
  }
  const name = r.nombre_comun_del_arbol;
  if (name === "Muerto en pie") {
    tree.sourceStatus = name;
    tree.location = name;
    notes.push("Recorded as standing dead. No species supplied.");
  } else if (name === "Fantasma") {
    tree.location = name;
    notes.push("The publisher label “Fantasma” is ambiguous. Species unconfirmed.");
  } else tree.commonName = name ?? null;
  tree.observedAt = r.fecha_de_captura_de_la ?? null;
  if (notes.length) tree.qualityNotes = notes;
  return tree;
}
export const pereira: SocrataInventory = {
  metadata: {
    id: "pereira",
    url: "https://www.datos.gov.co/d/re2w-tnph",
    attribution:
      "Alcaldía de Pereira, Risaralda. Inventario de Arboles Georeferenciado Pereira. Fields selected and adapted by Tree Atlas under CC BY-SA 4.0.",
    ...terms,
    coverage:
      "Municipal inventory with 2025 capture dates. Includes standing dead trees and ambiguous labels. Zero coordinate pairs are unlocated. Position accuracy and present condition unknown.",
    coordinateReferenceSystem:
      "Geographic latitude and longitude in one text field, reordered to longitude then latitude. Datum unspecified.",
  },
  view: "re2w-tnph",
  key: "n_del_individuo_en_el",
  positionField: "coordenadas_del_arbol",
  positionSentinel: sentinel,
  allowUnlocated: true,
  fields:
    "n_del_individuo_en_el,fecha_de_captura_de_la,coordenadas_del_arbol,nombre_comun_del_arbol",
  validateView(view) {
    z.object({
      ...grant,
      id: z.literal("re2w-tnph"),
      name: z.literal("Inventario de Arboles Georeferenciado Pereira"),
      attribution: z.literal("Alcaldía de Pereira, Risaralda"),
      columns: z
        .array(z.object({ fieldName: z.string(), name: z.string() }))
        .refine((cols) =>
          cols.some(
            (col) =>
              col.fieldName === "fecha_de_captura_de_la" &&
              col.name === "Fecha de Captura de la informacion",
          ),
        ),
    }).parse(view);
  },
  parse: pereiraTree,
};
