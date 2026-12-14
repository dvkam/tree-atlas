import { z } from "zod";
import { datasetIdSchema, datasetSchema, manifestSchema, treeSchema } from "./domain.ts";
import type { Dataset, Manifest, Tree } from "./domain.ts";
import { loadDataset, loadManifest } from "./catalog.ts";
import type { InventoryClient } from "./inventory-client.ts";
import type { InventoryQuery, InventoryResult, MapItem, Summary } from "./index-format.ts";

const summarySchema: z.ZodType<Summary> = z.object({
  dataset: datasetIdSchema,
  sourceId: z.string().min(1),
  position: z.tuple([z.number(), z.number()]).nullable(),
  tag: z.string().nullable(),
  scientificName: z.string().nullable(),
  commonName: z.string().nullable(),
  location: z.string().nullable(),
});

const markerSchema: z.ZodType<MapItem> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("tree"), tree: summarySchema }),
  z.object({
    kind: z.literal("cluster"),
    id: z.number().int(),
    position: z.tuple([z.number(), z.number()]),
    count: z.number().int().positive(),
    zoom: z.number(),
  }),
]);

const queryResponseSchema = z.object({
  total: z.number().int().nonnegative(),
  items: z.array(summarySchema),
  markers: z.array(markerSchema),
  mapAggregated: z.boolean(),
  spatialReady: z.boolean().optional(),
  elapsedMs: z.number().nonnegative(),
});

const suggestResponseSchema = z.object({
  values: z.array(z.string()),
});

const detailResponseSchema = z.object({
  tree: treeSchema.nullable(),
});

function configuredApiBase(): string {
  const configured: unknown = import.meta.env["VITE_API_BASE"];
  return typeof configured === "string" ? configured.replace(/\/+$/u, "") : "";
}

export async function loadManifestWithApi(
  dataBase: string,
  signal?: AbortSignal,
): Promise<{ manifest: Manifest; apiBase: string | null }> {
  const apiBase = configuredApiBase();
  try {
    const response = await fetch(`${apiBase}/api/v1/manifest`, signal ? { signal } : {});
    const contentType = response.headers.get("content-type") ?? "";
    if (response.ok && contentType.includes("application/json")) {
      const manifest = manifestSchema.parse(await response.json());
      if (manifest.datasets.length > 0) return { manifest, apiBase };
    }
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  return { manifest: await loadManifest(dataBase, signal), apiBase: null };
}

export async function loadDatasetWithApi(
  apiBase: string | null,
  dataBase: string,
  id: string,
  release: string,
  signal?: AbortSignal,
): Promise<Dataset> {
  if (apiBase === null) return loadDataset(dataBase, id, release, signal);
  const response = await fetch(
    `${apiBase}/api/v1/datasets/${encodeURIComponent(id)}/${encodeURIComponent(release)}`,
    signal ? { signal } : {},
  );
  if (!response.ok)
    throw new Error("This saved release is unavailable. Open the latest catalogue to continue.");
  const dataset = datasetSchema.parse(await response.json());
  if (dataset.id !== id || dataset.release !== release)
    throw new Error("Saved release identity mismatch");
  return dataset;
}

export function createRemoteInventorySession(
  apiBase: string,
  dataset: Dataset,
  signal?: AbortSignal,
): InventoryClient {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });

  async function postJson(path: string, body: unknown): Promise<unknown> {
    const response = await fetch(`${apiBase}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Inventory API request failed (${response.status}).`);
    return response.json();
  }

  return {
    subscribeSpatial(listener) {
      listener(null);
      return () => {};
    },
    async query(query: InventoryQuery): Promise<InventoryResult> {
      const parsed = queryResponseSchema.parse(
        await postJson("/api/v1/query", {
          dataset: dataset.id,
          release: dataset.release,
          q: query.q,
          area: query.area,
          viewport: query.viewport,
          zoom: query.zoom,
          offset: query.offset,
          limit: query.limit,
        }),
      );
      return {
        total: parsed.total,
        items: parsed.items,
        markers: parsed.markers,
        mapAggregated: parsed.mapAggregated,
        elapsedMs: parsed.elapsedMs,
        spatialReady: parsed.spatialReady ?? true,
      };
    },
    async suggest(text: string): Promise<string[]> {
      const parsed = suggestResponseSchema.parse(
        await postJson("/api/v1/suggest", {
          dataset: dataset.id,
          release: dataset.release,
          q: text,
        }),
      );
      return parsed.values;
    },
    async detail(sourceId: string): Promise<Tree | null> {
      const parsed = detailResponseSchema.parse(
        await postJson("/api/v1/detail", {
          dataset: dataset.id,
          release: dataset.release,
          sourceId,
        }),
      );
      return parsed.tree;
    },
    dispose() {
      signal?.removeEventListener("abort", onAbort);
      controller.abort();
    },
  };
}
