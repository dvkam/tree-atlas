import { contains, datasetSchema, treeSchema } from "./domain.ts";
import type { Dataset } from "./domain.ts";
import type { InventoryClient } from "./inventory-client.ts";
import { inventoryQuerySchema, searchProfileSchema } from "./inventory-protocol.ts";
import { createApiQuery, UnavailableGroupError } from "./inventory-api-query.ts";
import { z } from "./validation.ts";

const profileSchema = z.object({
  release: z.string(),
  sha256: z.string(),
  profile: searchProfileSchema,
});
const suggestionsSchema = z.object({
  values: z
    .array(z.object({ text: z.string(), field: z.enum(["species", "location", "tag"]) }))
    .check(z.maxLength(8)),
});
const detailSchema = z.object({ tree: z.nullable(treeSchema) });

async function readJson(url: URL, signal: AbortSignal, body?: object): Promise<unknown> {
  const response = await fetch(url, {
    signal,
    mode: "same-origin",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    ...(body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
  if (!response.ok) throw new Error(`Inventory service unavailable (${response.status}).`);
  const data: unknown = await response.json();
  signal.throwIfAborted();
  return data;
}

// One cancelled request must not stop a worker being opened for the rest of the session.
function waitForWorker(pending: Promise<InventoryClient>, signal: AbortSignal) {
  return new Promise<InventoryClient>((resolve, reject) => {
    const cancel = () => reject(new DOMException("Inventory request cancelled", "AbortError"));
    if (signal.aborted) cancel();
    else signal.addEventListener("abort", cancel, { once: true });
    void pending.then(resolve, reject).finally(() => signal.removeEventListener("abort", cancel));
  });
}

// A short return visit can reuse only the verified descriptors. The query client,
// cluster tokens, abort signals and any worker still belong to one visit.
const validated = new WeakMap<
  Dataset,
  { key: string; until: number; sidecar: z.infer<typeof profileSchema> }
>();

async function verifyRelease(base: string, api: URL, dataset: Dataset, startup: AbortSignal) {
  const [metadata, profileData] = await Promise.all([
    readJson(new URL(`datasets/${dataset.id}/${dataset.release}`, api), startup),
    readJson(new URL(`profiles-v1/${dataset.release}.json`, base), startup),
  ]);
  const published = datasetSchema.parse(metadata);
  const sidecar = profileSchema.parse(profileData);
  if (
    published.id !== dataset.id ||
    published.release !== dataset.release ||
    published.sha256 !== dataset.sha256 ||
    published.count !== dataset.count ||
    published.locatedCount !== dataset.locatedCount ||
    sidecar.release !== dataset.release ||
    sidecar.sha256 !== dataset.sha256 ||
    Object.values(sidecar.profile).some((field) => field.records > dataset.count)
  )
    throw new Error("Inventory service does not match the published release.");

  return sidecar;
}

/** A session serves one immutable static catalogue entry. Never substitute the API's latest release. */
export async function openApiInventory(
  base: string,
  dataset: Dataset,
  startWorker: (signal: AbortSignal) => Promise<InventoryClient>,
  parent?: AbortSignal,
  mode: "verify" | "reuse" = "verify",
): Promise<InventoryClient> {
  const controller = new AbortController();
  const lifetime = parent ? AbortSignal.any([parent, controller.signal]) : controller.signal;
  lifetime.throwIfAborted();
  const remote = new AbortController();
  const api = new URL("/api/v1/", base);
  const pin = { dataset: dataset.id, release: dataset.release };
  // Allow the server's own ten-second request timeout to fire first.
  function requestSignal(active: AbortSignal) {
    return AbortSignal.any([active, remote.signal, AbortSignal.timeout(12_000)]);
  }
  const pinKey = JSON.stringify([
    base,
    dataset.id,
    dataset.release,
    dataset.sha256,
    dataset.count,
    dataset.locatedCount,
  ]);
  const cached = mode === "reuse" ? validated.get(dataset) : undefined;
  const sidecar =
    cached?.key === pinKey && cached.until > performance.now()
      ? cached.sidecar
      : await verifyRelease(base, api, dataset, requestSignal(lifetime))
          .then((verified) => {
            lifetime.throwIfAborted();
            if (mode === "reuse")
              validated.set(dataset, {
                key: pinKey,
                until: performance.now() + 60000,
                sidecar: verified,
              });
            return verified;
          })
          .catch((error: unknown) => {
            remote.abort();
            throw error;
          });

  async function post(path: string, body: object, signal: AbortSignal) {
    const data = await readJson(new URL(path, api), signal, { ...body, ...pin });
    // The v1 query echoes both identifiers. Check them on other replies if supplied.
    if (
      typeof data === "object" &&
      data !== null &&
      (("dataset" in data && data.dataset !== pin.dataset) ||
        ("release" in data && data.release !== pin.release))
    )
      throw new Error("Inventory response does not match the requested release.");
    return data;
  }
  const query = createApiQuery(dataset, post);
  const listeners = new Set<() => void>();
  const spatial = new Set<(error: string | null) => void>();
  let status: { error: string | null } | null = { error: null };
  let local: Promise<InventoryClient> | undefined;

  function fallback() {
    validated.delete(dataset);
    if (local !== undefined) return local;
    status = null;
    local = startWorker(lifetime).then(
      (worker) => {
        worker.subscribeSpatial((error) => {
          status = { error };
          for (const listener of spatial) listener(error);
        });
        return worker;
      },
      (error: unknown) => {
        // Retry can reopen a failed static load without switching back to the service.
        local = undefined;
        throw error;
      },
    );
    if (!remote.signal.aborted) {
      remote.abort();
      for (const listener of listeners) listener();
      listeners.clear();
    }
    return local;
  }

  async function run<T>(
    signal: AbortSignal | undefined,
    service: (active: AbortSignal) => Promise<T>,
    worker: (client: InventoryClient, active: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const active = signal ? AbortSignal.any([lifetime, signal]) : lifetime;
    active.throwIfAborted();
    if (!remote.signal.aborted) {
      const request = requestSignal(active);
      try {
        const value = await service(request);
        request.throwIfAborted();
        return value;
      } catch (error) {
        active.throwIfAborted();
        if (error instanceof UnavailableGroupError) throw error;
      }
    }
    const client = await waitForWorker(fallback(), active);
    active.throwIfAborted();
    return worker(client, active);
  }

  return {
    profile: sidecar.profile,
    async query(input, signal) {
      const request = inventoryQuerySchema.parse(input);
      return run(
        signal,
        (active) => query(request, active),
        (client, active) => {
          // API part tokens never denote rows in a local Supercluster index.
          if (request.group?.part != null && request.group.part >= dataset.count)
            throw new UnavailableGroupError();
          return client.query(request, active);
        },
      );
    },
    suggest(text, signal) {
      return run(
        signal,
        async (active) =>
          suggestionsSchema.parse(await post("suggest", { q: text }, active)).values,
        (client, active) => client.suggest(text, active),
      );
    },
    detail(sourceId, signal) {
      return run(
        signal,
        async (active) => {
          const { tree } = detailSchema.parse(await post("detail", { sourceId }, active));
          if (
            tree !== null &&
            (tree.dataset !== dataset.id ||
              tree.sourceId !== sourceId ||
              (tree.position !== null && !contains(dataset.bounds, tree.position)))
          )
            throw new Error("Record does not match the request.");
          return tree;
        },
        (client, active) => client.detail(sourceId, active),
      );
    },
    subscribeSpatial(listener) {
      spatial.add(listener);
      if (status !== null) listener(status.error);
      return () => spatial.delete(listener);
    },
    subscribeFallback(listener) {
      if (!remote.signal.aborted) listeners.add(listener);
      else listener();
      return () => listeners.delete(listener);
    },
    dispose() {
      controller.abort();
      spatial.clear();
      listeners.clear();
    },
  };
}
