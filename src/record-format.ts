import type { Summary } from "./index-format.ts";

export const number = new Intl.NumberFormat("en");
const plural = new Intl.PluralRules("en");
/** "1 record", "2,676 records". */
export function recordCount(count: number): string {
  return `${number.format(count)} ${plural.select(count) === "one" ? "record" : "records"}`;
}
export function treeTitle(tree: Summary): string {
  return (
    tree.commonName ??
    tree.scientificName ??
    (tree.dataset === "austin" ||
    tree.dataset === "calgary" ||
    tree.dataset === "canberra" ||
    tree.dataset === "dublin" ||
    tree.dataset === "melbourne" ||
    tree.dataset === "montreal" ||
    tree.dataset === "washingtondc" ||
    tree.dataset === "nottingham" ||
    tree.dataset === "boston" ||
    tree.dataset === "bloomington" ||
    tree.dataset === "providence" ||
    tree.dataset === "repentigny" ||
    tree.dataset === "winnipeg" ||
    tree.dataset === "reykjavik" ||
    tree.dataset === "neuss" ||
    tree.dataset === "namur" ||
    tree.dataset === "seoul" ||
    tree.dataset === "bratislava" ||
    tree.dataset === "southdublin" ||
    tree.dataset === "dunlaoghaire" ||
    tree.dataset === "lacounty" ||
    tree.dataset === "buenosaires" ||
    tree.dataset === "rosario" ||
    tree.dataset === "sanjosedemayo" ||
    tree.dataset === "ladorada" ||
    tree.dataset === "pereira" ||
    tree.dataset === "cambridge" ||
    tree.dataset === "sanfrancisco" ||
    tree.dataset === "vancouver" ||
    tree.dataset === "nyc"
      ? "Inventory record"
      : "Unidentified tree")
  );
}
/** The scientific name, unless it is already the title. */
export function treeLatin(tree: Summary): string | null {
  const title = treeTitle(tree);
  return tree.scientificName !== null && tree.scientificName.toLowerCase() !== title.toLowerCase()
    ? tree.scientificName
    : null;
}
