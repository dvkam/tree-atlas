import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ATLAS_ACTION_SCHEMAS,
  ATLAS_ACTION_SUMMARIES,
  ATLAS_ACTION_TYPES,
  createAtlasController,
  describeAtlasActions,
} from "../src/interaction-api.ts";
import type { AtlasAction, AtlasEvent } from "../src/interaction-api.ts";

const SRC_DIR = resolve(import.meta.dirname, "../src");

interface FoundJsxHandler {
  tagName: string;
  attrName: string;
  expression: string;
  line: number;
}

function lineAt(source: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (source[i] === "\n") line += 1;
  }
  return line;
}

function readBalancedBraces(source: string, openIndex: number): { text: string; end: number } {
  let depth = 0;
  let quote: '"' | "'" | "`" | null = null;
  let escaped = false;
  let i = openIndex;

  while (i < source.length) {
    const ch = source[i];
    if (quote !== null) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === "/" && source[i + 1] === "/") {
      const nl = source.indexOf("\n", i + 2);
      i = nl === -1 ? source.length : nl + 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      const endComment = source.indexOf("*/", i + 2);
      i = endComment === -1 ? source.length : endComment + 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      i += 1;
      continue;
    }
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return { text: source.slice(openIndex, i + 1), end: i + 1 };
      }
    }
    i += 1;
  }

  return { text: source.slice(openIndex), end: source.length };
}

function scanIntrinsicJsxEventHandlers(source: string): FoundJsxHandler[] {
  const results: FoundJsxHandler[] = [];
  const tagPattern = /<([a-z][a-z0-9-]*)\b/gu;
  let match: RegExpExecArray | null = tagPattern.exec(source);

  while (match !== null) {
    const tagName = match[1] ?? "";
    let i = match.index + match[0].length;
    let quote: '"' | "'" | null = null;

    while (i < source.length) {
      const ch = source[i];
      if (quote !== null) {
        if (ch === quote) quote = null;
        i += 1;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        i += 1;
        continue;
      }
      if (ch === ">") {
        i += 1;
        break;
      }
      if (ch === "{") {
        i = readBalancedBraces(source, i).end;
        continue;
      }
      const attrMatch = /^(on[A-Z][A-Za-z0-9]*)\s*=\s*\{/u.exec(source.slice(i));
      if (attrMatch !== null) {
        const attrName = attrMatch[1] ?? "";
        const braceIndex = i + attrMatch[0].length - 1;
        const { text, end } = readBalancedBraces(source, braceIndex);
        results.push({
          tagName,
          attrName,
          expression: text,
          line: lineAt(source, i),
        });
        i = end;
        continue;
      }
      i += 1;
    }

    tagPattern.lastIndex = Math.max(i, match.index + 1);
    match = tagPattern.exec(source);
  }

  return results;
}

describe("human/machine interaction API parity", () => {
  it("routes every DOM event handler in src/*.tsx through AtlasController.dispatch", () => {
    const tsxFiles = readdirSync(SRC_DIR)
      .filter((name) => name.endsWith(".tsx"))
      .sort();
    expect(tsxFiles.length).toBeGreaterThan(0);

    const violations: string[] = [];
    let checkedHandlers = 0;

    for (const fileName of tsxFiles) {
      const fullPath = resolve(SRC_DIR, fileName);
      const sourceText = readFileSync(fullPath, "utf8");
      const handlers = scanIntrinsicJsxEventHandlers(sourceText);

      for (const handler of handlers) {
        // Allow purely visual CSS pointer-origin tracking and focus-retention preventDefault.
        if (
          handler.attrName === "onPointerDownCapture" &&
          handler.expression === "{pressFromPointer}"
        ) {
          continue;
        }
        if (
          handler.attrName === "onMouseDown" &&
          handler.expression.includes("preventDefault()") &&
          !handler.expression.includes("set")
        ) {
          continue;
        }

        checkedHandlers += 1;
        if (!handler.expression.includes(".dispatch(")) {
          violations.push(
            `${fileName}:${handler.line} <${handler.tagName} ${handler.attrName}=...>`,
          );
        }
      }
    }

    expect(checkedHandlers).toBeGreaterThanOrEqual(20);
    expect(violations).toEqual([]);
  });

  it("routes Leaflet map click handlers in src/map.tsx through AtlasController.dispatch", () => {
    const mapPath = resolve(SRC_DIR, "map.tsx");
    const sourceText = readFileSync(mapPath, "utf8");

    const clickBindings = [...sourceText.matchAll(/\.(?:on|addEventListener)\(\s*"click"\s*,/gu)];
    expect(clickBindings.length).toBeGreaterThanOrEqual(4);

    // Every Leaflet click handler in map.tsx must dispatch through AtlasController.
    const violations: string[] = [];
    for (const binding of clickBindings) {
      const start = binding.index ?? 0;
      const snippet = sourceText.slice(start, start + 260);
      const routesThroughDispatch =
        snippet.includes(".dispatch(") ||
        snippet.includes("handleZoomInClick") ||
        snippet.includes("handleZoomOutClick");
      if (!routesThroughDispatch) {
        violations.push(`map.tsx:${lineAt(sourceText, start)} click listener without dispatch`);
      }
    }
    expect(violations).toEqual([]);
  });
});

describe("AtlasController contract and runtime behavior", () => {
  it("exposes complete Zod schemas, summaries, JSON Schemas, and convenience methods for all actions", () => {
    const schemaKeys = Object.keys(ATLAS_ACTION_SCHEMAS).sort();
    const summaryKeys = Object.keys(ATLAS_ACTION_SUMMARIES).sort();
    const listKeys = [...ATLAS_ACTION_TYPES].sort();

    expect(schemaKeys).toEqual(listKeys);
    expect(summaryKeys).toEqual(listKeys);

    const descriptions = describeAtlasActions();
    expect(descriptions).toHaveLength(ATLAS_ACTION_TYPES.length);
    for (const item of descriptions) {
      expect(item.summary.length).toBeGreaterThan(5);
      expect(item.inputSchema["type"]).toBe("object");
    }

    const controller = createAtlasController();
    expect(Object.keys(controller.actions)).toHaveLength(ATLAS_ACTION_TYPES.length);
  });

  it("rejects invalid payloads and unavailable actions with structured error codes", async () => {
    const controller = createAtlasController();

    const invalid = await controller.dispatch({ type: "city.select", city: "atlantis" });
    expect(invalid).toMatchObject({ ok: false, code: "invalid_action" });

    const unknown = await controller.dispatch({ type: "nonexistent.action" });
    expect(unknown).toMatchObject({ ok: false, code: "invalid_action" });

    const unsupportedZoom = await controller.dispatch({
      type: "map.setCenterZoom",
      center: [16.3738, 48.2082],
      zoom: 20,
    });
    expect(unsupportedZoom).toMatchObject({ ok: false, code: "invalid_action" });

    const unavailable = await controller.actions.selectCity("porto");
    expect(unavailable).toMatchObject({ ok: false, code: "action_unavailable" });
  });

  it("executes all 38 typed actions, tracks availableActions, emits events, and supports waitFor", async () => {
    const controller = createAtlasController();
    const observed: AtlasAction["type"][] = [];
    const events: AtlasEvent[] = [];

    const unsubscribe = controller.subscribe((event) => {
      events.push(event);
    });

    const unregister = controller.registerHandlers({
      "app.reload": (a) => {
        observed.push(a.type);
      },
      "app.resetHome": (a) => {
        observed.push(a.type);
      },
      "catalogue.retry": (a) => {
        observed.push(a.type);
      },
      "release.openFrozen": (a) => {
        observed.push(a.type);
      },
      "city.select": (a) => {
        observed.push(a.type);
        controller.updateState({ phase: "ready" });
      },
      "mode.set": (a) => {
        observed.push(a.type);
        controller.updateState({ mode: a.mode });
      },
      "offline.downloadCity": (a) => {
        observed.push(a.type);
      },
      "offline.cancelDownload": (a) => {
        observed.push(a.type);
      },
      "search.setDraft": (a) => {
        observed.push(a.type);
      },
      "search.openSuggestions": (a) => {
        observed.push(a.type);
      },
      "search.closeSuggestions": (a) => {
        observed.push(a.type);
      },
      "search.moveHighlight": (a) => {
        observed.push(a.type);
      },
      "search.highlightChoice": (a) => {
        observed.push(a.type);
      },
      "search.choose": (a) => {
        observed.push(a.type);
      },
      "search.submit": (a) => {
        observed.push(a.type);
      },
      "location.nearMe": (a) => {
        observed.push(a.type);
      },
      "canopy.set": (a) => {
        observed.push(a.type);
      },
      "session.retry": (a) => {
        observed.push(a.type);
      },
      "results.retry": (a) => {
        observed.push(a.type);
      },
      "results.setPage": (a) => {
        observed.push(a.type);
      },
      "results.nextPage": (a) => {
        observed.push(a.type);
      },
      "results.previousPage": (a) => {
        observed.push(a.type);
      },
      "filters.clear": (a) => {
        observed.push(a.type);
      },
      "tree.select": (a) => {
        observed.push(a.type);
      },
      "detail.close": (a) => {
        observed.push(a.type);
      },
      "detail.retry": (a) => {
        observed.push(a.type);
      },
      "detail.saveOffline": (a) => {
        observed.push(a.type);
      },
      "cluster.open": (a) => {
        observed.push(a.type);
      },
      "cluster.close": (a) => {
        observed.push(a.type);
      },
      "cluster.setPage": (a) => {
        observed.push(a.type);
      },
      "cluster.nextPage": (a) => {
        observed.push(a.type);
      },
      "cluster.previousPage": (a) => {
        observed.push(a.type);
      },
      "map.zoomIn": (a) => {
        observed.push(a.type);
      },
      "map.zoomOut": (a) => {
        observed.push(a.type);
      },
      "map.setViewport": (a) => {
        observed.push(a.type);
      },
      "map.setCenterZoom": (a) => {
        observed.push(a.type);
      },
      "map.searchThisArea": (a) => {
        observed.push(a.type);
      },
      "map.setArea": (a) => {
        observed.push(a.type);
      },
    });

    expect(controller.getState().availableActions).toEqual(ATLAS_ACTION_TYPES);

    const readyPromise = controller.waitFor((s) => s.phase === "ready", 1000);

    const calls = [
      controller.actions.reload(),
      controller.actions.resetHome(),
      controller.actions.retryCatalogue(),
      controller.actions.openFrozenRelease(),
      controller.actions.selectCity("porto"),
      controller.actions.setMode("offline"),
      controller.actions.downloadCity(),
      controller.actions.cancelDownload(),
      controller.actions.setSearchDraft("Tilia"),
      controller.actions.openSuggestions(),
      controller.actions.closeSuggestions(),
      controller.actions.moveSearchHighlight("next"),
      controller.actions.highlightSearchChoice("term:Tilia"),
      controller.actions.chooseSearchOption({ index: 0 }),
      controller.actions.submitSearch("Tilia"),
      controller.actions.locateNearMe([16.3738, 48.2082]),
      controller.actions.setCanopy(true),
      controller.actions.retrySession(),
      controller.actions.retryResults(),
      controller.actions.setResultsPage(30),
      controller.actions.nextResultsPage(),
      controller.actions.previousResultsPage(),
      controller.actions.clearFilters(),
      controller.actions.selectTree("porto:1"),
      controller.actions.closeDetail(),
      controller.actions.retryDetail(),
      controller.actions.saveDetailOffline(),
      controller.actions.openCluster("c1"),
      controller.actions.closeCluster(),
      controller.actions.setClusterPage(30),
      controller.actions.nextClusterPage(),
      controller.actions.previousClusterPage(),
      controller.actions.zoomIn(),
      controller.actions.zoomOut(),
      controller.actions.setMapViewport([16.3, 48.1, 16.5, 48.3], 13),
      controller.actions.setMapCenterZoom([16.3738, 48.2082], 14),
      controller.actions.searchThisArea(),
      controller.actions.setArea([16.3, 48.1, 16.5, 48.3]),
    ];

    const results = await Promise.all(calls);
    expect(results.every((item) => item.ok)).toBe(true);
    expect(observed).toEqual(ATLAS_ACTION_TYPES);

    const readyState = await readyPromise;
    expect(readyState.phase).toBe("ready");
    expect(events.some((event) => event.kind === "action" && event.source === "machine")).toBe(
      true,
    );
    expect(events.some((event) => event.kind === "state")).toBe(true);

    unregister();
    unsubscribe();
    expect(controller.getState().availableActions).toEqual([]);
  });

  it("propagates handler-level disabled/not_found errors and thrown failures", async () => {
    const controller = createAtlasController();
    controller.registerHandlers({
      "mode.set": () => ({
        ok: false,
        code: "action_disabled",
        message: "Offline pack not ready",
      }),
      "cluster.open": () => {
        throw new Error("boom");
      },
    });

    const disabled = await controller.actions.setMode("offline");
    expect(disabled).toMatchObject({
      ok: false,
      code: "action_disabled",
      message: "Offline pack not ready",
    });

    const failed = await controller.actions.openCluster(1);
    expect(failed).toMatchObject({
      ok: false,
      code: "execution_failed",
      message: "boom",
    });
  });
});
