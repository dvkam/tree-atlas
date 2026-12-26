import { useEffect, useRef } from "react";
import type { Dataset, Tree } from "./domain.ts";
import { measurementLabel, statusLabel, treeKey } from "./domain.ts";
import { measurementQuality } from "./measurement-quality.ts";
import type { Dimension } from "./measurement-quality.ts";
import { CloseIcon } from "./icons.tsx";
import { nearbyImagery, useAtlasController } from "./interaction-api.ts";
import { treeLatin, treeTitle } from "./record-format.ts";
import { revealFromTrigger } from "./trigger-motion.ts";
import type { Activation } from "./trigger-motion.ts";

function known(field: Dimension, value: Tree["height"]): string | null {
  if (value.kind === "unknown") return null;
  const label = measurementLabel(value);
  return measurementQuality(field, value) === "suspect" ? label + " (suspect source value)" : label;
}

export function TreeDetails({
  takeOrigin,
  tree,
  dataset,
}: {
  /** Returns a pointer origin only on the first mount of a newly opened record. */
  takeOrigin: (id: string) => Activation | null;
  tree: Tree;
  dataset: Dataset;
}) {
  const controller = useAtlasController();
  const selection = treeKey(tree);
  const section = useRef<HTMLElement>(null);
  // Only recorded values get a row; the rest are named once on one line.
  const facts: [string, string | null][] = [
    ["Height", known("height", tree.height)],
    ["Crown diameter", known("crown", tree.crown)],
    ["Trunk circumference", known("circumference", tree.circumference)],
    [
      "Planted",
      tree.plantingYear === null
        ? null
        : `${tree.plantingYear}${tree.plantingEstimated ? " (estimated)" : ""}`,
    ],
    ["Age", tree.age],
    ["Observed", tree.observedAt],
    [
      "Status",
      tree.status === "unknown" && tree.sourceStatus === undefined ? null : statusLabel(tree),
    ],
    ["Tag", tree.tag],
  ];
  if (tree.diameterAtBreastHeight !== undefined)
    facts.splice(3, 0, ["Trunk diameter at breast height", tree.diameterAtBreastHeight]);
  const recorded = facts.filter((fact): fact is [string, string] => fact[1] !== null);
  const missing = facts.filter(([, value]) => value === null).map(([label]) => label.toLowerCase());
  useEffect(() => {
    const heading = document.getElementById(`detail-${selection}`);
    heading?.focus({ preventScroll: true });
    // Bring the panel's heading and first facts into view, not just its top edge (phones).
    const panel = section.current;
    const scroller = panel?.closest(".sidebar")?.getBoundingClientRect();
    const top = panel?.getBoundingClientRect().top ?? 0;
    const viewTop = Math.max(0, scroller?.top ?? 0);
    const viewBottom = Math.min(innerHeight, scroller?.bottom ?? innerHeight);
    if (top < viewTop || top > viewTop + (viewBottom - viewTop) * 0.4)
      panel?.scrollIntoView({ block: "start", behavior: "instant" });
    const origin = takeOrigin(selection);
    if (panel && origin) revealFromTrigger(panel, origin);
  }, [takeOrigin, selection]);

  return (
    <section ref={section} className="tree-detail" aria-label="Selected tree details">
      <div className="detail-heading">
        <span className="eyebrow">Tree record</span>
        <button
          onClick={() => {
            void controller.dispatch({ type: "detail.close" }, { source: "human" });
          }}
          aria-label="Close tree details"
        >
          <CloseIcon />
        </button>
      </div>
      <h2 id={`detail-${selection}`} tabIndex={-1}>
        {treeTitle(tree)}
      </h2>
      {tree.qualityNotes !== undefined && tree.qualityNotes.length > 0 && (
        <div className="source-quality">
          <strong>Source quality note</strong>
          <ul>
            {tree.qualityNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      )}
      {treeLatin(tree) !== null && <p className="latin">{treeLatin(tree)}</p>}
      {recorded.length > 0 && (
        <dl>
          {recorded.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {missing.length > 0 && (
        <p className="small not-recorded">Not recorded: {missing.join(", ")}.</p>
      )}
      <p className="small">
        {tree.location ?? dataset.city} ·{" "}
        {tree.position === null
          ? "Location not recorded"
          : `${tree.position[1].toFixed(5)}, ${tree.position[0].toFixed(5)}`}
      </p>
      <p className="small">
        Source ID {tree.sourceId} ·{" "}
        {tree.idScope === "stable"
          ? "the publisher keeps this ID"
          : "this ID holds for this version of the records only"}
      </p>
      {tree.position !== null && (
        <div className="source-links">
          <a
            href={nearbyImagery(tree.position)}
            target="_blank"
            rel="noopener noreferrer"
            aria-describedby="imagery-disclosure"
          >
            Nearby Street View on Google Maps ↗
          </a>
          <p id="imagery-disclosure" className="small">
            Opens a new tab and sends these coordinates to Google. A panorama may be unavailable or
            show a different tree.
          </p>
        </div>
      )}
    </section>
  );
}
