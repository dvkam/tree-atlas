import { communityLink } from "./catalog.ts";
import { lazy, Suspense, useEffect, useState } from "react";
import type { Dataset } from "./domain.ts";
import { useAtlasController } from "./interaction-api.ts";
import { number, recordCount } from "./record-format.ts";

const InventoryCoverage = lazy(async () => {
  try {
    return { default: (await import("./inventory-coverage.tsx")).InventoryCoverage };
  } catch {
    return {
      default: () => <output>Coverage counts are unavailable for this version.</output>,
    };
  }
});

export function SourceFooter({ dataset }: { dataset: Dataset }) {
  const controller = useAtlasController();
  const [sourceNotesOpen, setSourceNotesOpen] = useState(false);
  useEffect(
    () =>
      controller.registerHandlers({
        "sourceNotes.set": ({ open }) => {
          setSourceNotesOpen(open);
          return { ok: true, waitForRender: true };
        },
      }),
    [controller],
  );

  useEffect(() => {
    controller.updateState((current) => ({ ...current, sourceNotesOpen }));
  }, [controller, sourceNotesOpen]);

  return (
    <footer className="source-footer">
      <h2>About the {dataset.city} records</h2>
      <p>{dataset.coverage}</p>
      {dataset.locatedCount !== undefined && dataset.locatedCount < dataset.count && (
        <p>
          The list includes {recordCount(dataset.count - dataset.locatedCount)} with no mapped
          position.
        </p>
      )}
      <p className="source-links">
        <a href={dataset.sourceUrl}>{dataset.attribution} ↗</a>
        <a href={dataset.licenseUrl}>{dataset.license}</a>
        {dataset.communitySha256 && (
          <a href={communityLink(dataset.release)} download={dataset.release + ".json"}>
            Community database (JSON)
          </a>
        )}
      </p>
      <details
        open={sourceNotesOpen}
        onToggle={(event) => {
          const open = event.currentTarget.open;
          if (open !== sourceNotesOpen)
            void controller.dispatch({ type: "sourceNotes.set", open }, { source: "human" });
        }}
      >
        <summary>Source notes</summary>
        <div className="source-notes-body">
          <p>
            {number.format(dataset.count)} records, retrieved{" "}
            {new Date(dataset.fetchedAt).toLocaleDateString("en-GB")}. Version{" "}
            <code>{dataset.release}</code>. Measurements the source does not give stay unknown, and
            records may come from different survey dates.
          </p>
          {sourceNotesOpen && (
            <Suspense fallback={<output>Loading coverage counts…</output>}>
              <InventoryCoverage dataset={dataset} />
            </Suspense>
          )}
          <p>
            The dashed line on the map encloses the records. It does not mean every tree inside it
            is recorded.
          </p>
          <p>
            Canopy is the Copernicus Street Tree Layer 2021: tree-covered areas with no species or
            individual trees, loaded live and not tied to this version of the records.
          </p>
          <p>
            Map tiles come from OpenStreetMap and canopy from the Copernicus Land Monitoring
            Service. Showing these layers sends map-area requests to them.
          </p>
        </div>
      </details>
    </footer>
  );
}
