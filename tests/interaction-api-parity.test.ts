import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseSync, Visitor } from "vite";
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
  const parsed = parseSync(fileName, source);
  expect(parsed.errors).toEqual([]);
  new Visitor({
    JSXOpeningElement(node) {
      if (node.name.type !== "JSXIdentifier" || !/^[a-z]/u.test(node.name.name)) return;
      const tag = node.name.name;
      for (const attribute of node.attributes) {
        if (attribute.type !== "JSXAttribute" || attribute.name.type !== "JSXIdentifier") continue;
        const attr = attribute.name.name;
        if (!/^on[A-Z]/u.test(attr) || attribute.value?.type !== "JSXExpressionContainer") continue;
        const expression = attribute.value.expression;
        findings.push({
          file: fileName,
          line: lineNumberAt(source, attribute.start),
          tag,
          attr,
          body: source.slice(expression.start, expression.end).trim(),
        });
      }
    },
  }).visit(parsed.program);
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

  it("checks all handlers even after the first arrow on a control", () => {
    const source = "<input onFocus={() => open()} onKeyDown={() => bypass()} />";
    expect(scanIntrinsicJsxHandlers("sample.tsx", source).map((handler) => handler.attr)).toEqual([
      "onFocus",
      "onKeyDown",
    ]);
  });

  it("routes Leaflet clicks and pointer tooltips through controller.dispatch", () => {
    const source = readFileSync(path.join(SRC_DIR, "map.tsx"), "utf8");
    const events: string[] = [];
    const declarations = new Map<string, string[]>();
    new Visitor({
      FunctionDeclaration(node) {
        if (!node.id || !node.body) return;
        const bodies = declarations.get(node.id.name) ?? [];
        bodies.push(source.slice(node.body.start, node.body.end));
        declarations.set(node.id.name, bodies);
      },
      CallExpression(node) {
        if (
          node.callee.type !== "MemberExpression" ||
          node.callee.property.type !== "Identifier" ||
          !["on", "addEventListener"].includes(node.callee.property.name)
        )
          return;
        const event = node.arguments.at(-2);
        const handler = node.arguments.at(-1);
        if (
          event?.type !== "Literal" ||
          typeof event.value !== "string" ||
          !["click", "mousemove", "mouseout", "pointerleave", "pointercancel"].includes(event.value)
        )
          return;
        events.push(event.value);
        const bodies =
          handler?.type === "Identifier"
            ? declarations.get(handler.name)
            : [source.slice(handler?.start, handler?.end)];
        expect(bodies).toHaveLength(1);
        expect(bodies?.[0]).toContain("controller.dispatch(");
      },
    }).visit(parseSync("map.tsx", source).program);
    expect(events.toSorted()).toEqual([
      "click",
      "click",
      "click",
      "click",
      "mousemove",
      "mouseout",
      "pointercancel",
      "pointerleave",
    ]);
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
      expect(descriptor.inputSchema).toMatchObject({
        type: "object",
        properties: { type: { const: descriptor.type } },
      });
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

  it("defaults the map group part, strips extra keys and reports invalid nested values", async () => {
    const controller = createAtlasController();
    const open = vi.fn<() => void>();
    controller.registerHandlers({ "group.open": open });
    const result = await controller.dispatch({
      type: "group.open",
      group: { id: 7, extra: true },
      extra: true,
    });
    expect(result.action).toStrictEqual({ type: "group.open", group: { id: 7, part: null } });
    expect(open).toHaveBeenCalledWith(result.action, expect.anything());
    const invalid = await controller.dispatch({ type: "group.open", group: { id: 0.1 } });
    expect(invalid).toMatchObject({ ok: false, code: "invalid_action" });
    expect(!invalid.ok && invalid.message).toMatch(/^group\.id: .*expected int/u);
    expect(open).toHaveBeenCalledTimes(1);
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

  it("unregisters only its own entry when separate mounts use the same handler", async () => {
    const controller = createAtlasController();
    const calls: string[] = [];
    const shared = () => {
      calls.push("shared");
    };
    const unregisterFirst = controller.registerHandlers({ "detail.close": shared });
    controller.registerHandlers({
      "detail.close": () => {
        calls.push("middle");
      },
    });
    const unregisterLast = controller.registerHandlers({ "detail.close": shared });
    unregisterFirst();
    unregisterFirst();
    await controller.actions.closeDetail();
    unregisterLast();
    await controller.actions.closeDetail();
    expect(calls).toEqual(["shared", "middle"]);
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
      "city.browseCountry": (a) => seen(a.type),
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
      "sourceNotes.set": (a) => seen(a.type),
      "link.open": (a) => seen(a.type),
      "map.hoverTree": (a) => seen(a.type),
      "map.panBy": (a) => seen(a.type),
      "map.zoomAround": (a) => seen(a.type),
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
    await a.browseCountry("Austria");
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
    await a.setSourceNotesOpen(true);
    await a.openLink("source");
    await a.hoverTree("vienna:1");
    await a.panMapBy(80, 0);
    await a.zoomMapAround(100, 200, 15);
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
