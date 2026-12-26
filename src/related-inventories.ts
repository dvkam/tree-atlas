import type { Dataset } from "./domain.ts";

export const countyRelease = "lacounty-d95bbc8e9486b331";

// Rectangles overlap. These are publisher jurisdictions, not geographic boundaries.
// A reference here never makes an unpublished inventory selectable.
const areas = [
  {
    label: "Los Angeles",
    choices: [
      {
        id: "losangeles",
        name: "City",
        note: "Local test only. Reuse pending. Includes vacant sites and 2004–05 park records.",
      },
      {
        id: "lacounty",
        name: "County",
        note: "Unincorporated areas only, including vacant sites. Community searches can also match streets.",
      },
    ],
  },
  {
    label: "Dublin area",
    choices: [
      {
        id: "southdublin",
        name: "South Dublin",
        note: "South Dublin County only. Most records have no map position.",
      },
      {
        id: "dunlaoghaire",
        name: "Dún Laoghaire-Rathdown",
        note: "Partial county survey from 2019. Includes stumps.",
      },
    ],
  },
];

export function relatedInventories(datasets: readonly Dataset[], selected: string) {
  const group = areas.find((area) => area.choices.some((choice) => choice.id === selected));
  if (!group) return null;
  const choices = group.choices.flatMap((choice) => {
    const dataset = datasets.find((d) => d.id === choice.id);
    return dataset ? [{ ...choice, dataset }] : [];
  });
  const active = choices.find((choice) => choice.id === selected);
  if (!active || choices.some((item) => item.dataset.country !== active.dataset.country))
    return null;
  return { label: group.label, choices, active };
}
