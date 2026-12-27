import { relatedInventories } from "./related-inventories.ts";
import { contains } from "./domain.ts";
import type { Place } from "./places.ts";
import type { Bounds, Position } from "./domain.ts";

function area([west, south, east, north]: Bounds): number {
  return (east - west) * (north - south);
}

/**
 * The opening view grown by half its width and height on every side. An inventory's opening view
 * frames the city, while its records can continue a little beyond it; distant source outliers that
 * only enlarge the published extent stay outside this margin.
 */
function nearOpeningView([west, south, east, north]: Bounds, [lon, lat]: Position): boolean {
  const dx = (east - west) / 2;
  const dy = (north - south) / 2;
  return lon >= west - dx && lon <= east + dx && lat >= south - dy && lat <= north + dy;
}

function smallest(candidates: readonly Place[]): Place | undefined {
  return candidates.toSorted(
    (a, b) => area(a.viewBounds ?? a.bounds) - area(b.viewBounds ?? b.bounds),
  )[0];
}

/**
 * Prefer a local inventory over a regional compilation; extents are not coverage boundaries.
 * A position inside an opening view wins. Otherwise a position is accepted when it lies inside
 * the published extent and near the opening view, so records just beyond the view stay reachable.
 */
export function inventoryAt(
  datasets: readonly Place[],
  position: Position,
  selected?: string,
): Place | undefined {
  // A city rectangle is not a municipal boundary. In an overlap, respect the
  // chosen jurisdiction instead of silently abandoning the County inventory.
  const region = selected ? relatedInventories(datasets, selected) : null;
  if (
    region &&
    region.choices.length > 1 &&
    contains(region.active.dataset.viewBounds ?? region.active.dataset.bounds, position)
  )
    return region.active.dataset;
  return (
    smallest(
      datasets.filter((dataset) => contains(dataset.viewBounds ?? dataset.bounds, position)),
    ) ??
    smallest(
      datasets.filter(
        (dataset) =>
          dataset.viewBounds !== undefined &&
          contains(dataset.bounds, position) &&
          nearOpeningView(dataset.viewBounds, position),
      ),
    )
  );
}
