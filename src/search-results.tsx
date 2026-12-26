import type { Bounds } from "./domain.ts";
import { ChevronIcon, LeafIcon } from "./icons.tsx";
import type { Summary } from "./index-format.ts";
import { useAtlasController } from "./interaction-api.ts";
import type { ViewState } from "./navigation.ts";
import { Notice } from "./notice.tsx";
import { number, recordCount, treeLatin, treeTitle } from "./record-format.ts";
import { activation } from "./trigger-motion.ts";
import { pageSize } from "./use-results.ts";

type Props = {
  /** The visible page keeps its own offset while a new page is loading. */
  page: { items: readonly Summary[]; total: number; offset: number } | undefined;
  error: string | null;
  view: Pick<ViewState, "q" | "area" | "tree">;
  bounds: Bounds;
  inGroup: boolean;
};

export function SearchResults({ page, error, view, bounds, inGroup }: Props) {
  const controller = useAtlasController();
  const outsideCoverage =
    view.area !== null &&
    (view.area[2] < bounds[0] ||
      view.area[0] > bounds[2] ||
      view.area[3] < bounds[1] ||
      view.area[1] > bounds[3]);
  return (
    <>
      {error !== null && (
        <Notice
          title="The search could not complete"
          tone="error"
          text={error}
          retryAction={{ type: "results.retry" }}
        />
      )}
      <div className="results-heading">
        <h2 id="results-heading" tabIndex={-1}>
          {page === undefined
            ? "Searching…"
            : `${recordCount(page.total)}${!inGroup ? "" : " at this map spot"}`}
        </h2>
        {(view.q !== "" || view.area !== null) && (
          <button
            className="text-button"
            onClick={() => {
              void controller.dispatch({ type: "filters.clear" }, { source: "human" });
            }}
          >
            Clear filters
          </button>
        )}
      </div>
      <p className="small result-scope">
        {inGroup
          ? "Too close together for the map to separate"
          : view.area === null
            ? "Across this published inventory"
            : "Inside your selected map area"}
        {view.q !== "" && (
          <>
            {" "}
            · “<bdi>{view.q}</bdi>”
          </>
        )}
      </p>
      {inGroup && (
        <button
          className="text-button"
          onClick={() => {
            void controller.dispatch({ type: "group.close" }, { source: "human" });
          }}
        >
          Show all results
        </button>
      )}
      {outsideCoverage ? (
        <Notice
          title="Outside this inventory’s extent"
          tone="info"
          text="The selected area lies beyond the published records."
          actions={[{ label: "Clear area", action: { type: "filters.clearArea" } }]}
        />
      ) : page?.total === 0 ? (
        <Notice
          title={
            view.q !== "" ? (
              <>
                No records match “<bdi>{view.q}</bdi>”
              </>
            ) : !inGroup && view.area !== null ? (
              "No records in this area"
            ) : (
              "No records"
            )
          }
          tone="info"
          text={`${
            view.q === ""
              ? ""
              : "Search looks in species, place names and tags, not addresses or landmarks. To explore a place, move the map and choose Search this area. "
          }A missing record does not mean there is no tree.`}
          actions={[
            ...(view.q === ""
              ? []
              : [
                  {
                    label: "Clear search",
                    action: { type: "filters.clearSearch" } as const,
                  },
                ]),
            ...(view.area === null
              ? []
              : [{ label: "Clear area", action: { type: "filters.clearArea" } as const }]),
          ]}
        />
      ) : (
        page !== undefined && (
          <TreeList
            trees={page.items}
            total={page.total}
            offset={page.offset}
            selected={view.tree}
          />
        )
      )}
    </>
  );
}

function summaryKey(tree: Summary): string {
  return `${tree.dataset}:${tree.sourceId}`;
}

function TreeList({
  trees,
  total,
  offset,
  selected,
}: {
  trees: readonly Summary[];
  total: number;
  offset: number;
  selected: string | null;
}) {
  const controller = useAtlasController();
  return (
    <>
      <ul className="tree-list" aria-label="Tree records">
        {trees.map((tree) => (
          <li key={summaryKey(tree)}>
            <button
              id={`record-${summaryKey(tree)}`}
              aria-pressed={selected === summaryKey(tree)}
              onClick={(event) => {
                void controller.dispatch(
                  { type: "tree.select", treeKey: summaryKey(tree) },
                  {
                    source: "human",
                    activation: activation(event.currentTarget, event.nativeEvent),
                  },
                );
              }}
            >
              <span className="list-leaf" aria-hidden="true">
                <LeafIcon />
              </span>
              <span>
                <strong>{treeTitle(tree)}</strong>
                {treeLatin(tree) !== null && <small>{treeLatin(tree)}</small>}
                <small>
                  {tree.location ?? `Source record ${tree.sourceId}`}
                  {tree.tag !== null ? ` · Tag ${tree.tag}` : ""}
                </small>
              </span>
              <ChevronIcon />
            </button>
          </li>
        ))}
      </ul>
      {total > pageSize && (
        <nav className="pagination" aria-label="Results pages">
          <button
            disabled={offset === 0}
            onClick={() => {
              void controller.dispatch({ type: "results.previousPage" }, { source: "human" });
            }}
          >
            Previous
          </button>
          <span>
            {number.format(offset + 1)}–{number.format(Math.min(offset + trees.length, total))} of{" "}
            {number.format(total)}
          </span>
          <button
            disabled={offset + trees.length >= total}
            onClick={() => {
              void controller.dispatch({ type: "results.nextPage" }, { source: "human" });
            }}
          >
            Next
          </button>
        </nav>
      )}
    </>
  );
}
