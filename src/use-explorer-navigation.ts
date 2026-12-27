import { useCallback, useEffect, useEffectEvent, useRef } from "react";
import type { Catalogue, Place } from "./places.ts";
import type { Dataset } from "./domain.ts";
import { useAtlasController } from "./interaction-api.ts";
import type { AtlasHandlerOutcome } from "./interaction-api.ts";
import { treeDataset } from "./navigation.ts";
import type { InvalidLink, Navigate, ViewState } from "./navigation.ts";
import type { Activation } from "./trigger-motion.ts";
import { focusResults } from "./use-results.ts";

/** Programmatic focus after a pointer click is not :focus-visible; mark the map so its ring shows. */
function returnFocus(target: HTMLElement | null) {
  if (target === null) return;
  if (target.classList.contains("map")) {
    target.dataset["returnedFocus"] = "";
    target.addEventListener("blur", () => delete target.dataset["returnedFocus"], { once: true });
  }
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "nearest", behavior: "instant" });
}

export type ExplorerProps = {
  manifest: Catalogue;
  dataset: Dataset;
  current: Place | undefined;
  view: ViewState;
  invalid: InvalidLink;
  navigate: Navigate;
};

/** URL changes within a city pin its release. A new inventory starts with a clean search. */
export function useExplorerNavigation(
  { manifest, dataset, current, view, invalid, navigate }: ExplorerProps,
  detailOpen: boolean,
) {
  const controller = useAtlasController();
  // A record from another inventory is never loaded here; the visitor chooses where to go.
  const ownerId = view.tree === null ? null : treeDataset(view.tree);
  const foreignTree = ownerId !== dataset.id ? view.tree : null;
  const foreignOwner =
    foreignTree === null ? undefined : manifest.datasets.find((item) => item.id === ownerId);
  const archived = dataset.release !== current?.release;
  function update(changes: Partial<ViewState>): Promise<void> {
    return navigate({ ...view, release: dataset.release, ...changes });
  }
  const opener = useRef<{ id: string; source: Activation; reveal: boolean } | null>(null);
  // The panel may remount while its record stays open (exact details replace early ones), so the
  // opener is kept until another record opens; only the first mount may animate.
  const takeOrigin = useCallback((id: string): Activation | null => {
    const selected = opener.current;
    if (selected?.id !== id || !selected.reveal) return null;
    opener.current = { ...selected, reveal: false };
    return selected.source;
  }, []);
  function changeCity(next: Place): Promise<void> {
    return navigate({
      city: next.id,
      release: next.release,
      q: "",
      area: null,
      tree: null,
      canopy: view.canopy,
    });
  }
  const handleSelectCity = useEffectEvent(
    async (cityId: Dataset["id"]): Promise<AtlasHandlerOutcome> => {
      const next = manifest.datasets.find((item) => item.id === cityId);
      if (next === undefined) {
        return {
          ok: false,
          code: "not_found",
          message: `Inventory "${cityId}" is not available.`,
        };
      }
      await changeCity(next);
      return { ok: true, waitForRender: true };
    },
  );

  const handleOpenCurrentRelease = useEffectEvent(async (): Promise<AtlasHandlerOutcome> => {
    if (current === undefined)
      return {
        ok: false,
        code: "unavailable",
        message: "This inventory is absent from the current catalogue.",
      };
    if (!archived) {
      return {
        ok: false,
        code: "unavailable",
        message: "You are already viewing the current release.",
      };
    }
    await changeCity(current);
    return { ok: true, waitForRender: true };
  });

  const handleUpdate = useEffectEvent(
    async (changes: Partial<ViewState>, focus = false): Promise<AtlasHandlerOutcome> => {
      await update(changes);
      if (focus) focusResults();
      return { ok: true, waitForRender: true };
    },
  );

  const handleSelectTree = useEffectEvent(
    async (id: string, source: Activation | undefined): Promise<AtlasHandlerOutcome> => {
      const targetCity = treeDataset(id);
      if (targetCity === null) {
        return {
          ok: false,
          code: "invalid_action",
          message: `"${id}" is not a valid dataset:sourceId tree key.`,
        };
      }
      if (targetCity !== dataset.id) {
        const owner = manifest.datasets.find((item) => item.id === targetCity);
        if (owner === undefined) {
          return {
            ok: false,
            code: "not_found",
            message: `Inventory "${targetCity}" is not available.`,
          };
        }
        await navigate({
          city: owner.id,
          release: owner.release,
          q: "",
          area: null,
          tree: id,
          canopy: view.canopy,
        });
        return { ok: true, waitForRender: true };
      }
      if (id === view.tree) {
        // Already open: show it again without navigation or motion.
        document.getElementById(`detail-${id}`)?.focus();
        return { ok: true, waitForRender: true };
      }
      // Only a pointer opening a closed panel animates; switching records stays immediate.
      opener.current =
        source === undefined ? null : { id, source, reveal: source.pointer && view.tree === null };
      await update({ tree: id });
      return { ok: true, waitForRender: true };
    },
  );

  const handleOpenForeignOwner = useEffectEvent(async (): Promise<AtlasHandlerOutcome> => {
    if (foreignTree === null || foreignOwner === undefined) {
      return {
        ok: false,
        code: "unavailable",
        message: "No cross-city record is currently selected.",
      };
    }
    await navigate({
      city: foreignOwner.id,
      release: null,
      q: "",
      area: null,
      tree: foreignTree,
      canopy: view.canopy,
    });
    return { ok: true, waitForRender: true };
  });

  const handleCloseDetail = useEffectEvent(async (): Promise<AtlasHandlerOutcome> => {
    if (view.tree === null && invalid.tree === undefined) {
      return {
        ok: false,
        code: "unavailable",
        message: "No tree detail panel is currently open.",
      };
    }
    // Clearing a broken link focuses results. A visible panel returns to its list or map opener.
    const source = opener.current?.id === view.tree ? opener.current.source.element : null;
    await update({ tree: null });
    if (!detailOpen) focusResults();
    else
      requestAnimationFrame(() => {
        const row = document.getElementById(`record-${view.tree}`);
        returnFocus(source?.isConnected ? source : (row ?? document.getElementById("tree-search")));
      });
    return { ok: true, waitForRender: true };
  });

  useEffect(
    () =>
      controller.registerHandlers({
        "city.select": (action) => handleSelectCity(action.city),
        ...(archived && current !== undefined
          ? { "release.openCurrent": () => handleOpenCurrentRelease() }
          : {}),
        "canopy.set": (action) => handleUpdate({ canopy: action.enabled }),
        "filters.clear": () => handleUpdate({ q: "", area: null, tree: null }, true),
        "filters.clearSearch": () => handleUpdate({ q: "", tree: null }, true),
        "filters.clearArea": () => handleUpdate({ area: null, tree: null }, true),
        "tree.select": (action, meta) => handleSelectTree(action.treeKey, meta.activation),
        ...(foreignTree !== null && foreignOwner !== undefined
          ? { "tree.openForeignOwner": () => handleOpenForeignOwner() }
          : {}),
        "detail.close": () => handleCloseDetail(),
        "map.setArea": (action) => handleUpdate({ area: action.area, tree: null }),
      }),
    [archived, controller, current, foreignOwner, foreignTree],
  );

  return { archived, foreignTree, foreignOwner, update, changeCity, takeOrigin };
}
