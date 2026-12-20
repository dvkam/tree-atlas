import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  ATLAS_ACTION_SCHEMAS,
  ATLAS_ACTION_TYPES,
  atlasActionSchema,
  createAtlasController,
  createInitialSnapshot,
  describeAtlasActions,
} from "../src/interaction-api.ts";
import type { AtlasEvent } from "../src/interaction-api.ts";

const SRC_DIR = path.resolve(import.meta.dirname, "../src");

const INTERACTION_EVENT_ATTRS = new Set([
  "onClick",
  "onChange",
  "onSubmit",
  "onKeyDown",
  "onKeyUp",
  "onInput",
  "onFocus",
  "onBlur",
  "onMouseDown",
  "onPointerDown",
  "onPointerDownCapture",
  "onDoubleClick",
]);

function extractBalancedBraces(source: string, openIndex: number): { body: string; end: number } {
  let depth = 0;
  let quote: '"' | "'" | "`" | null = null;
  let escaped = false;
  for (let i = openIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === undefined) break;
    if (quote !== null) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return { body: source.slice(openIndex + 1, i), end: i + 1 };
      }
    }
  }
  return { body: source.slice(openIndex + 1), end: source.length };
}

function lineNumberAt(source: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset; i += 1) {
    if (source[i] === "\n") line += 1;
  }
  return line;
}

type HandlerFinding = {
  file: string;
  line: number;
  tag: string;
  attr: string;
  body: string;
};

function scanIntrinsicJsxHandlers(fileName: string, source: string): HandlerFinding[] {
  const findings: HandlerFinding[] = [];
  const tagPattern = /<([a-z][a-z0-9-]*)(\s[\s\S]*?)?>/gu;
  for (const match of source.matchAll(tagPattern)) {
    const tag = match[1];
    const attrs = match[2];
    const matchIndex = match.index;
    if (tag === undefined || attrs === undefined || matchIndex === undefined) continue;
    const attrPattern = /\b(on[A-Z][A-Za-z]+)\s*=\s*\{/gu;
    for (const attrMatch of attrs.matchAll(attrPattern)) {
      const attr = attrMatch[1];
      const attrOffset = attrMatch.index;
      if (attr === undefined || attrOffset === undefined) continue;
      if (!INTERACTION_EVENT_ATTRS.has(attr)) continue;
      const openBraceInSource = matchIndex + 1 + tag.length + attrOffset + attrMatch[0].length - 1;
      const { body } = extractBalancedBraces(source, openBraceInSource);
      findings.push({
        file: fileName,
        line: lineNumberAt(source, openBraceInSource),
        tag,
        attr,
        body: body.trim(),
      });
    }
  }
  return findings;
}

function isAllowedNonDispatchHandler(finding: HandlerFinding): boolean {
  // Pure focus preservation on suggestion option mousedown
  if (
    finding.attr === "onMouseDown" &&
    /^\(\s*event\s*\)\s*=>\s*event\.preventDefault\(\s*\)$/u.test(finding.body)
  ) {
    return true;
  }
  // Passive pointer origin capture for CSS press ripple animation
  if (finding.attr === "onPointerDownCapture" && finding.body === "pressFromPointer") {
    return true;
  }
  return false;
}

describe("UI interaction API static parity", () => {
  it("routes every intrinsic JSX user event handler in src/*.tsx through controller.dispatch", () => {
    const tsxFiles = readdirSync(SRC_DIR)
      .filter((name) => name.endsWith(".tsx"))
      .sort();
    expect(tsxFiles.length).toBeGreaterThan(0);

    const violations: string[] = [];
    let checkedCount = 0;

    for (const fileName of tsxFiles) {
      const source = readFileSync(path.join(SRC_DIR, fileName), "utf8");
      const handlers = scanIntrinsicJsxHandlers(fileName, source);
      for (const finding of handlers) {
        checkedCount += 1;
        if (isAllowedNonDispatchHandler(finding)) continue;
        if (!finding.body.includes("controller.dispatch(")) {
          violations.push(
            `${finding.file}:${finding.line} <${finding.tag} ${finding.attr}={${finding.body.slice(0, 80)}}>`,
          );
        }
      }
    }

    expect(checkedCount).toBeGreaterThan(15);
    expect(violations).toEqual([]);
  });

  it("routes every Leaflet click handler in src/map.tsx through controller.dispatch", () => {
    const source = readFileSync(path.join(SRC_DIR, "map.tsx"), "utf8");
    const clickRegistrations = [
      ...source.matchAll(/\.(?:on)\(\s*["']click["']\s*,/gu),
      ...source.matchAll(/L\.DomEvent\.on\([^,]+,\s*["']click["']\s*,/gu),
    ];
    expect(clickRegistrations.length).toBeGreaterThanOrEqual(4);

    for (const match of clickRegistrations) {
      const start = match.index ?? 0;
      const braceOpen = source.indexOf("{", start);
      expect(braceOpen).toBeGreaterThan(start);
      const { body } = extractBalancedBraces(source, braceOpen);
      expect(body).toContain("controller.dispatch(");
    }
  });

  it("exposes window.treeAtlas in src/main.tsx", () => {
    const source = readFileSync(path.join(SRC_DIR, "main.tsx"), "utf8");
    expect(source).toContain("window.treeAtlas =");
  });
});

describe("AtlasController runtime contract", () => {
  it("describes every declared action type with a valid JSON schema", () => {
    const descriptors = describeAtlasActions();
    expect(descriptors.map((d) => d.type)).toEqual([...ATLAS_ACTION_TYPES]);
    expect(Object.keys(ATLAS_ACTION_SCHEMAS).sort()).toEqual([...ATLAS_ACTION_TYPES].sort());
    for (const descriptor of descriptors) {
      expect(descriptor.description.length).toBeGreaterThan(5);
      expect(descriptor.inputSchema).toMatchObject({ type: "object" });
    }
  });

  it("rejects invalid actions and out-of-range map zooms with invalid_action", async () => {
    const controller = createAtlasController();
    const badType = await controller.dispatch({ type: "not.a.real.action" });
    expect(badType).toMatchObject({ ok: false, code: "invalid_action", action: null });

    const badZoom = await controller.dispatch({
      type: "map.setCenterZoom",
      center: [16.37, 48.2],
      zoom: 25,
    });
    expect(badZoom).toMatchObject({ ok: false, code: "invalid_action", action: null });

    const validZoom = atlasActionSchema.safeParse({
      type: "map.setCenterZoom",
      center: [16.37, 48.2],
      zoom: 19,
    });
    expect(validZoom.success).toBe(true);
  });

  it("returns unavailable when no handler is registered and supports LIFO handler stacking", async () => {
    const controller = createAtlasController();
    const missing = await controller.actions.closeDetail();
    expect(missing).toMatchObject({ ok: false, code: "unavailable" });

    const calls: string[] = [];
    const unregisterBase = controller.registerHandlers({
      "detail.close": () => {
        calls.push("base");
      },
    });
    const unregisterTop = controller.registerHandlers({
      "detail.close": () => {
        calls.push("top");
      },
    });

    expect(controller.getState().availableActions).toContain("detail.close");
    await controller.actions.closeDetail();
    expect(calls).toEqual(["top"]);

    unregisterTop();
    await controller.actions.closeDetail();
    expect(calls).toEqual(["top", "base"]);

    unregisterBase();
    expect(controller.getState().availableActions).not.toContain("detail.close");
  });

  it("propagates structured handler failures and thrown exceptions", async () => {
    const controller = createAtlasController();
    controller.registerHandlers({
      "results.retry": () => ({
        ok: false,
        code: "execution_failed",
        message: "Simulated query failure.",
      }),
      "detail.retry": () => {
        throw new Error("Boom");
      },
    });

    const failed = await controller.actions.retryResults();
    expect(failed).toMatchObject({
      ok: false,
      code: "execution_failed",
      message: "Simulated query failure.",
    });

    const thrown = await controller.actions.retryDetail();
    expect(thrown).toMatchObject({
      ok: false,
      code: "execution_failed",
      message: "Boom",
    });
  });

  it("emits state and action events with source metadata and resolves waitFor", async () => {
    const controller = createAtlasController(createInitialSnapshot());
    const events: AtlasEvent[] = [];
    const unsubscribe = controller.subscribe((event) => events.push(event));

    controller.registerHandlers({
      "canopy.set": (action) => {
        controller.updateState((state) => ({
          ...state,
          view: { ...state.view, canopy: action.enabled },
        }));
      },
    });

    const waiting = controller.waitFor((snapshot) => snapshot.view.canopy);
    const result = await controller.dispatch(
      { type: "canopy.set", enabled: true },
      { source: "human" },
    );
    expect(result).toMatchObject({ ok: true });
    const resolved = await waiting;
    expect(resolved.view.canopy).toBe(true);

    const actionEvents = events.filter((event) => event.kind === "action");
    expect(actionEvents).toHaveLength(1);
    expect(actionEvents[0]).toMatchObject({ kind: "action", source: "human" });
    unsubscribe();
  });

  it("routes all convenience methods to their matching action types", async () => {
    const controller = createAtlasController();
    const seen = vi.fn<(type: string) => void>();
    controller.registerHandlers({
      "app.reload": (a) => seen(a.type),
      "app.resetHome": (a) => seen(a.type),
      "catalogue.retry": (a) => seen(a.type),
      "release.openCurrent": (a) => seen(a.type),
      "release.openOwner": (a) => seen(a.type),
      "city.select": (a) => seen(a.type),
      "search.setDraft": (a) => seen(a.type),
      "search.openSuggestions": (a) => seen(a.type),
      "search.closeSuggestions": (a) => seen(a.type),
      "search.moveHighlight": (a) => seen(a.type),
      "search.highlightChoice": (a) => seen(a.type),
      "search.choose": (a) => seen(a.type),
      "search.submit": (a) => seen(a.type),
      "location.nearMe": (a) => seen(a.type),
      "canopy.set": (a) => seen(a.type),
      "session.retry": (a) => seen(a.type),
      "results.retry": (a) => seen(a.type),
      "results.setPage": (a) => seen(a.type),
      "results.nextPage": (a) => seen(a.type),
      "results.previousPage": (a) => seen(a.type),
      "filters.clear": (a) => seen(a.type),
      "filters.clearSearch": (a) => seen(a.type),
      "filters.clearArea": (a) => seen(a.type),
      "tree.select": (a) => seen(a.type),
      "tree.openForeignOwner": (a) => seen(a.type),
      "detail.close": (a) => seen(a.type),
      "detail.retry": (a) => seen(a.type),
      "group.open": (a) => seen(a.type),
      "group.close": (a) => seen(a.type),
      "map.zoomIn": (a) => seen(a.type),
      "map.zoomOut": (a) => seen(a.type),
      "map.setViewport": (a) => seen(a.type),
      "map.setCenterZoom": (a) => seen(a.type),
      "map.zoomCluster": (a) => seen(a.type),
      "map.searchThisArea": (a) => seen(a.type),
      "map.setArea": (a) => seen(a.type),
      "map.showAllRecords": (a) => seen(a.type),
      "map.retryLoad": (a) => seen(a.type),
      "map.retryEarlyMap": (a) => seen(a.type),
    });

    const a = controller.actions;
    await a.reload();
    await a.resetHome();
    await a.retryCatalogue();
    await a.openCurrentRelease();
    await a.openReleaseOwner();
    await a.selectCity("vienna");
    await a.setSearchDraft("Acer");
    await a.openSuggestions();
    await a.closeSuggestions();
    await a.moveSearchHighlight("next");
    await a.highlightSearchChoice(null);
    await a.chooseSearchOption({ index: 0 });
    await a.submitSearch("Acer");
    await a.locateNearMe([16.37, 48.2]);
    await a.setCanopy(true);
    await a.retrySession();
    await a.retryResults();
    await a.setResultsPage(30);
    await a.nextResultsPage();
    await a.previousResultsPage();
    await a.clearFilters();
    await a.clearSearch();
    await a.clearArea();
    await a.selectTree("vienna:1");
    await a.openForeignTreeOwner();
    await a.closeDetail();
    await a.retryDetail();
    await a.openGroup({ id: 1, part: null });
    await a.closeGroup();
    await a.zoomIn();
    await a.zoomOut();
    await a.setMapViewport([16.3, 48.1, 16.4, 48.25]);
    await a.setMapCenterZoom([16.37, 48.2], 15);
    await a.zoomCluster([16.37, 48.2], 16);
    await a.searchThisArea();
    await a.setArea([16.3, 48.1, 16.4, 48.25]);
    await a.showAllRecords();
    await a.retryMapLoad();
    await a.retryEarlyMap();

    expect(seen).toHaveBeenCalledTimes(ATLAS_ACTION_TYPES.length);
  });
});
