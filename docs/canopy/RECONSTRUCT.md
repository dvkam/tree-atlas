# Tree Atlas recovery from public Git history

Use this route if the working copies disappear. It reconstructs the reviewed static application and Rust service from public Git objects. **It stops before the later API client, new inventories, benchmark harnesses and deployment.** A database dump, archive storage and Git history solve different parts of recovery.

## Start with the verified tree

The [reconstruction commit](https://github.com/dvkam/tree-atlas/commit/d4424013e620125bebe5d75ade94a1bbacc1ff08) combines four reviewed tips. They all descend from the [same main revision](https://github.com/dvkam/tree-atlas/commit/bc97fffe4fa13ee0d294e553830cd0ebe14a5204). No path occurs in two diffs. The merge has all four parents, 31 changed paths and 19 commits beyond the base. Each resulting file has the same Git blob ID as its source. Run the tests below before relying on the combination. File identity alone cannot check integration.

| Review branch | Commit | Changed paths |
| --- | --- | ---: |
| [codex/review-20](https://github.com/dvkam/tree-atlas/pull/20) | `41c035a125f55d1cbff8518ba58c35e0a421d577` | 12 |
| [codex/review-21](https://github.com/dvkam/tree-atlas/pull/21) | `6b8523ca9dc14c23d1d306cd5b4450c2a28c5785` | 5 |
| [codex/review-22](https://github.com/dvkam/tree-atlas/pull/22) | `667e38909cb4ea9db7d7202ae758da5540e11883` | 12 |
| [codex/review-30](https://github.com/dvkam/tree-atlas/pull/30) | `6b3c3668ff20a05f38692ff861228bff6779a502` | 2 |

The following commands run in a new directory. They leave existing checkouts and remote branches alone.

```sh
(
  set -eu
  git clone --no-checkout https://github.com/dvkam/tree-atlas.git atlas-rebuild
  cd atlas-rebuild
  base=bc97fffe4fa13ee0d294e553830cd0ebe14a5204
  tip=d4424013e620125bebe5d75ade94a1bbacc1ff08
  tree=d74d24a7c492fb7b27f302779999235cbe11127c
  git switch -c recover/review-base "$tip"
  test "$(git rev-parse 'HEAD^{tree}')" = "$tree"
  git merge-base --is-ancestor "$base" HEAD
  test "$(git diff --name-only "$base" HEAD | wc -l)" -eq 31
  git diff --stat "$base" HEAD
  git fsck --full
)
```

If only the four review tips survive, start in a clean clone and merge the pinned commits using the following alternative. A different commit timestamp changes the commit ID. The tree ID must match. Stop for inspection if any step fails.

```sh
(
  set -eu
  git switch -c recover/recombine 41c035a125f55d1cbff8518ba58c35e0a421d577
  git merge --no-ff --no-edit \
    6b8523ca9dc14c23d1d306cd5b4450c2a28c5785 \
    667e38909cb4ea9db7d7202ae758da5540e11883 \
    6b3c3668ff20a05f38692ff861228bff6779a502
  test "$(git rev-parse 'HEAD^{tree}')" = d74d24a7c492fb7b27f302779999235cbe11127c
)
```

## Bring up a small working system

Use the repository's Node, pnpm and Rust pins. PostgreSQL 19 needs pg_trgm. Use a disposable local cluster on the configured port with a role that can create databases. Integration tests create their own temporary databases. Use a fresh name for the demonstration database. No source database needs to be removed.

```sh
(
  set -eu
  pnpm install --frozen-lockfile
  pnpm exec playwright install chromium
  pnpm check
  pnpm build
  pnpm test:e2e
  export PGHOST=127.0.0.1 PGPORT=5432 PGUSER="$(id -un)"
  export TEST_DATABASE_URL="postgres://$PGUSER@$PGHOST:$PGPORT/postgres"
  export REQUIRE_TEST_DATABASE=1
  (
    cd backend
    cargo fmt --check
    cargo clippy --locked --all-targets -- -D warnings
    cargo test --locked
    cargo test --locked --test api pagination_wire_bytes -- --nocapture
    cargo build --locked --release
  )
  createdb --template=template0 --encoding=UTF8 tree_atlas_rebuild
  export DATABASE_URL="postgres://$PGUSER@$PGHOST:$PGPORT/tree_atlas_rebuild"
  backend/target/release/tree-atlas-import --init-schema --data-dir public/data \
    --dataset porto --dataset frankfurt
  backend/tests/differential/run.sh porto frankfurt
  export STATIC_DIR="$PWD/dist" ARCHIVE_DIR="$PWD/public/data"
  export BIND_ADDR=127.0.0.1:8080
  backend/target/release/tree-atlas-server
)
```

In another terminal request `curl -fsS http://127.0.0.1:8080/api/health` and `curl -fsS http://127.0.0.1:8080/api/v1/manifest`. Expect two active releases. The static client and the service run independently at this checkpoint. A health response does not demonstrate that the browser uses the API.

## What to preserve when rebuilding later layers

1. **One action path.** Inspect [the interaction controller](https://github.com/dvkam/tree-atlas/blob/d4424013e620125bebe5d75ade94a1bbacc1ff08/src/interaction-api.ts). Use the same typed operation for a keyboard, pointer or script. Compare visible state, focus, history, map bounds, tooltip and detail after equivalent inputs. Exercise Shift-click and cancellation. The parity tests cover controls with several handlers.
2. **Avoid repeating a map on every page.** Return markers on page one. When only the result offset changes send `includeMarkers=false`. Missing markers mean reuse the existing layer. An explicit empty list clears it. Refetch on a change of dataset, release, query, area, viewport or zoom. Check response bodies after compression over all pages together.
3. **Revalidate metadata.** Preserve the weak ETag across negotiated encodings. Return the cached body on an HTTP 304 at the client. Check the cache headers, an empty 304 response body, a changed validator and the case where the local body has been evicted.
4. **Protect release identity.** Apply `observedAtSchema` in the import and pack paths. Keep real dates, explicit unknowns and published IDs. Validate the final catalogue as well as input types. Add a malformed observation fixture that reaches each path. The earlier [data operations guide](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/docs/operations.md) explains the manifest-last publication order.
5. **Keep maps progressive.** Follow the [map evaluation](https://github.com/dvkam/tree-atlas/blob/d4424013e620125bebe5d75ade94a1bbacc1ff08/docs/map-imagery-evaluation.md). Keep record search available when the map cannot load. Distinguish pending coordinates from unknown coordinates. A spatial count is exact only once the relevant geometry is ready.
6. **Reconnect the client in a separate branch.** Implement the manifest, descriptor, query, suggestions, cluster members and detail operations against [the API contract](https://github.com/dvkam/tree-atlas/blob/d4424013e620125bebe5d75ade94a1bbacc1ff08/backend/README.md). Key responses by release and request. Discard stale work on navigation. Compare every response with the matching release in the local engine before increasing the catalogue.
7. **Recover sources separately.** The [Montréal adapter](https://github.com/dvkam/tree-atlas/tree/97c9ddf594964265d024edcf77882ec23a5a9cc1/scripts/civic), [sample receipt tool](https://github.com/dvkam/tree-atlas/tree/ff9c1d0ccdc78a062b52d6177360c3b98baee729/scripts/osm-samples) and [picker specification](https://github.com/dvkam/tree-atlas/blob/47062ef3446259f9e4afaa335866b2cdc3d8902d/docs/city-picker.md) live in separate commits. Review each independently. Retain the [coverage labels](README.md) and [permission request](CHINA-REQUEST.md).

## Close the recovery loop

Back up the matching Git refs, database, versioned release files, manifest, attribution and provenance together. Keep an independent second copy, record hashes, then restore into an empty database and fresh clone. Compare physical row counts and stable IDs. Reload at least one saved selection from each historical release. Simulate an application rollback while keeping compatible catalogue IDs available. A newly downloaded snapshot cannot reproduce the original archived link unless its identity and every required byte match.
