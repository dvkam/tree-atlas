# Recovery examples for the Tree Atlas client

These executable examples reconstruct selected behaviours from the world catalogue work. They are isolated from the shipped app. Treat them as starting points for a port. They omit the full UI, original catalogue, transport, browser worker and backend. They do not claim byte identity with the original implementation.

Run from the repository root with its pinned Node version.

```sh
node tools/canopy-recovery/check.mjs
```

The check uses synthetic place labels, local simulated responses and the existing TypeScript normalizer. It never requests an external service. No dependencies are required beyond the repository's Node version. The recovery work exercised the function bodies and assertions together in a V8 harness. The actual Node module entry point still needs a local run.

## How to use the pieces

- [places.mjs](places.mjs) decodes nine-field compact rows and checks that a deep link receives its own release. Supply validated manifests and authenticate assets using the existing release validation code. During rollout retain the full manifest as a fallback. Never silently replace a missing archived selection with the active version.
- [directory.mjs](directory.mjs) indexes local names, aliases and qualified searches. Pass a map of canonical countries to aliases, plus the same normalizeText used by the app. A label suffix can describe coverage without matching a partial query. Keep the full label visible on every choice. Search returns at most three places and preserves the total number of hits. The full country list is available without changing the map.
- [requests.mjs](requests.mjs) illustrates a pending-request guard, marker reuse across pages, sharing in-flight loads and contiguous ordinal reads. Validate input and response schemas outside these helpers. Use a distinct pane per independent view. Clear state on unmount or catalogue replacement. If new filter dimensions are introduced, add them to the map key and the tests together.
- [latency.mjs](latency.mjs) calculates nearest-rank percentiles and paired changes. Pass monotonic milliseconds. Capture end after the complete body and validate content afterward. This example treats a complete, verified HTTP 200 as success. Record all scheduled requests, including failures. Analyse 304 revalidations separately. Do not compare successful-request percentiles without the failure counts.

The [reconstructed public base](https://github.com/dvkam/tree-atlas/tree/d4424013e620125bebe5d75ade94a1bbacc1ff08) preserves reviewed source from four branches. The [Git recovery procedure](https://github.com/dvkam/tree-atlas/blob/37886e5a6deaafee3db9a1bfc03bfad684f0a20a/docs/canopy/RECONSTRUCT.md) explains how to verify it and rebuild a small fixture.
