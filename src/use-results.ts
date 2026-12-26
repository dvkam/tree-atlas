import { useQuery } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Bounds } from "./domain.ts";
import type { InventoryQuery, MapGroup } from "./index-format.ts";
import { useAtlasController } from "./interaction-api.ts";
import type { AtlasHandlerOutcome } from "./interaction-api.ts";
import type { InventoryClient } from "./inventory-client.ts";
import type { ViewState } from "./navigation.ts";

export const pageSize = 30;

/** Moves focus to the results heading once the list that replaced the activator renders. */
export function focusResults() {
  requestAnimationFrame(() => document.getElementById("results-heading")?.focus());
}

/** A pan changes markers, never the active group or page. A different filter starts at page one. */
export function useResults(
  releaseKey: string,
  session: { key: string; client: Pick<InventoryClient, "query"> | null; spatialRevision: number },
  view: Pick<ViewState, "q" | "area">,
  viewport: Bounds | null,
  zoom: number,
) {
  const controller = useAtlasController();
  const scopeKey = `${releaseKey}:${view.q}:${view.area?.join(",") ?? ""}`;
  // Records of one map group that no zoom separates. Not part of the link (see docs/ui-components.md).
  const [group, setGroup] = useState<{ scope: string; group: MapGroup } | null>(null);
  const activeGroup = group?.scope === scopeKey ? group.group : null;
  const listKey = `${scopeKey}:${activeGroup === null ? "" : `${activeGroup.id}.${activeGroup.part ?? ""}`}`;
  const [paging, setPaging] = useState({ key: listKey, offset: 0 });
  const offset = paging.key === listKey ? paging.offset : 0;
  const request: InventoryQuery = {
    q: view.q,
    area: view.area,
    viewport,
    zoom,
    offset,
    limit: pageSize,
    group: activeGroup,
  };
  const findings = useQuery({
    queryKey: [
      "inventory-query",
      session.key,
      listKey,
      offset,
      viewport,
      zoom,
      session.spatialRevision,
    ],
    queryFn: async ({ signal }) => {
      if (session.client === null) throw new Error("The inventory is not ready.");
      return { ...(await session.client.query(request, signal)), offset };
    },
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === session.key && previousQuery.queryKey[2] === listKey
        ? previous
        : undefined,
    enabled: session.client !== null && (view.area === null || session.spatialRevision > 0),
    gcTime: 60_000,
  });

  // After Next or Previous, the new page's first row takes focus once it has rendered.
  const pageFocus = useRef<number | null>(null);
  const shownOffset = findings.isPlaceholderData ? null : (findings.data?.offset ?? null);
  useEffect(() => {
    if (pageFocus.current === null || shownOffset !== pageFocus.current) return;
    pageFocus.current = null;
    const first = document.querySelector<HTMLElement>(".tree-list button");
    first?.scrollIntoView({ block: "start", behavior: "instant" });
    first?.focus({ preventScroll: true });
  }, [shownOffset]);

  function openGroup(next: MapGroup) {
    setGroup({ scope: scopeKey, group: next });
    focusResults();
  }

  const handleCloseGroup = useEffectEvent((): AtlasHandlerOutcome => {
    if (activeGroup === null) {
      return {
        ok: false,
        code: "unavailable",
        message: "No map group listing is currently open.",
      };
    }
    setGroup(null);
    focusResults();
    return { ok: true, waitForRender: true };
  });

  const handleRetryResults = useEffectEvent(async (): Promise<AtlasHandlerOutcome> => {
    const result = await findings.refetch();
    if (result.isError) {
      return {
        ok: false,
        code: "execution_failed",
        message: result.error.message || "The search could not complete.",
      };
    }
    return { ok: true, waitForRender: true };
  });

  const handlePage = useEffectEvent((target: number | "next" | "previous"): AtlasHandlerOutcome => {
    const total = findings.data?.total ?? 0;
    if (target === "next" && offset + (findings.data?.items.length ?? 0) >= total) {
      return {
        ok: false,
        code: "unavailable",
        message: "Already on the last page of results.",
      };
    }
    if (target === "previous" && offset === 0) {
      return {
        ok: false,
        code: "unavailable",
        message: "Already on the first page of results.",
      };
    }
    const nextOffset =
      target === "next"
        ? offset + pageSize
        : target === "previous"
          ? Math.max(0, offset - pageSize)
          : target;
    if (total === 0 && nextOffset > 0) {
      return {
        ok: false,
        code: "unavailable",
        message: "No results are available to paginate.",
      };
    }
    if (total > 0 && nextOffset >= total) {
      return {
        ok: false,
        code: "not_found",
        message: `Offset ${nextOffset} is past the end of ${total} results.`,
      };
    }
    pageFocus.current = nextOffset;
    setPaging({ key: listKey, offset: nextOffset });
    return { ok: true, waitForRender: true };
  });

  useEffect(
    () =>
      controller.registerHandlers({
        "group.close": () => handleCloseGroup(),
        "results.retry": () => handleRetryResults(),
        "results.setPage": (action) => handlePage(action.offset),
        "results.nextPage": () => handlePage("next"),
        "results.previousPage": () => handlePage("previous"),
      }),
    [controller],
  );

  return { findings, activeGroup, offset, openGroup };
}
