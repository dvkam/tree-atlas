# Tree Atlas

Explore **52 public tree inventories across Europe, Asia and North America**, with **8,109,666 source records** and an optional **Copernicus 2021 tree-cover overlay**. Choose a country and inventory in the location picker. These records describe what each publisher supplies, not every physical tree in those places.

[Open Tree Atlas](https://dvkam.github.io/tree-atlas/)

This is a new project by David Kaminski. It builds on the search and map work in [Baumkataster Wien](https://github.com/dvkam/baumkataster-wien), which remains a separate application. This repository starts with new history; no earlier commits have been imported.

## Start

Use Node.js 26 LTS (`.nvmrc`) and pnpm 12.29.0 (`packageManager`):

```sh
git clone https://github.com/dvkam/tree-atlas.git
cd tree-atlas
pnpm install --frozen-lockfile
pnpm dev
```

The checked-in data makes the app usable without running imports, registering for an API key or starting a backend. Open the local URL printed by Vite.

## Explore

Choose a country and inventory, then type a species, recorded street label, tag or city name in the single search field. City search also accepts local names such as København and Helsingfors. When the catalogue exceeds 100 inventories or 20 countries, the country menu narrows the choices without changing the map. Search starts when the page opens and never waits for the map. Until the complete index answers, the map shows early markers that are not filtered by your query, and you can already open tree details. For London and 37 other inventories, complete text search becomes available before all geometry has loaded. Suggestions and text totals cover every source record. Exact area filtering waits for geometry and shows a pending state without a partial count. Selecting a text result loads its detail record; pending coordinates are not labelled as missing. A geometry failure leaves text search available and offers a retry. If the map itself cannot load, the record list keeps working and the map region offers a retry. Full address and landmark geocoding is not included. Porto's source has no street-label field.

Matching ignores letter case, accents and the browser language. It also treats `ß` as `ss`, `æ` as `ae`, `ø` as `o`, `ł` as `l` and the hybrid sign `×` as `x`; the rules and test cases are in [`tests/fixtures/normalize-golden.json`](tests/fixtures/normalize-golden.json). Suggestions list exact and prefix matches first, then values used by more records, and say whether a value is a species, location or tag.

Select a numbered cluster to zoom in. A group that no zoom can separate lists exactly its records; **Show all results** returns to the full list. Select a dot or a list item to read its details; on touch screens a tap within 22 px of a dot (a 44 px target) selects it. Closing details keeps the map and search. Move the map and select **Search this area** to filter to the visible bounds. Mouse-wheel, trackpad, touch and button zoom work. Results are paged in groups of 30 for keyboard access. Unlocated records remain searchable but cannot appear on the map. Without a map-area filter, search covers the entire selected inventory.

**Near me** requests location once and searches the surrounding area when it falls within an inventory's extent. An answer that arrives after you have changed city, searched or asked again is ignored. The dashed rectangle is the extent of the published coordinates, not an administrative boundary or a guarantee of coverage at every point. Geneva includes its canton, not only the city.

Links retain the city, filters, selected record, layer choice and source release. Old release assets are retained in the repository; removing them would break saved links. Original study-area links still open their original records and offer **Open full inventory**. A missing or malformed release produces an explicit message rather than substituting new records. A link with an unknown city, an unreadable area or record, or a record from another inventory names the problem and offers a way to continue.

## Sources

The inventories come from 18 countries; the interface is in English and source names stay in their original languages. Downloads span October to December 2026. Retrieval dates are not survey dates. The [source register](docs/source-apis/index.md) lists every inventory with its record count, licence, retrieval date and current release, and links one page per source with its interface, fields, identity rules, terms and limits.

Luxembourg City, Gdańsk, Wrocław, Poznań and Warsaw remain unpublished. [Nottingham](docs/source-apis/nottingham.md) uses the separate openly licensed council inventory. The restricted map service is excluded.

The [European capital register](docs/expansion/europe.md) tracks 44 core capitals and seven additional cases. The [Asia and Americas survey](docs/expansion/world.md) records publisher access, licensing and language checks. Only inventories with a release appear in the picker.

Exact attribution and licence for every inventory are in [NOTICE](NOTICE). The [manifest](public/data/manifest.json) points to immutable provenance with requests, licences, transformations and limitations.

The Copernicus overlay is a live image service, separate from the pinned inventory snapshots. It shows tree-covered patches and rows with reference year 2021, not current individual trees or species. Official vector download requires a Copernicus account. The optional local vector importer has fixture tests but has **not** been validated with the official Vienna file or connected to the map. See [Copernicus](docs/copernicus.md).

## Checks

```sh
pnpm check       # pnpm typecheck, pnpm lint, pnpm format:check and pnpm test
pnpm build       # Data-budget check, type check and production build with the React Compiler
pnpm test:e2e    # Run after build; journeys use the production preview
pnpm benchmark   # Local engine measurements, excluding network and browser startup
```

Install the test browser with `pnpm exec playwright install chromium`. Every pull request and every push to `main` runs type checking, linting, formatting, unit tests, and the build with browser tests as separate GitHub Actions jobs, plus a backend job. A push to `main` deploys to GitHub Pages only after the five site jobs pass. To refresh data, follow the [operations guide](docs/operations.md).

Dependencies were checked against npm's stable `latest` tags on 15 December 2026 and pinned exactly. pnpm refuses versions published less than 24 hours earlier (`minimumReleaseAge` in `pnpm-workspace.yaml`). Oxlint runs type-aware, React Compiler, React and JSX accessibility rules from `oxlint.config.ts`, which records why each disabled rule is off; its type-aware rules run on [tsrs](https://oxc.rs/blog/2026-11-17-faster-type-aware-linting-with-tsrs) 7.1.0-rc.4, a release candidate, while `tsc` uses stable TypeScript 7.0.2. The React Compiler transform is `oxc-transform-react` 0.156.0, which [Oxc marks experimental](https://oxc.rs/docs/guide/usage/transformer/react-compiler); `@vitejs/plugin-react` 6.3.1 accepts only versions below 0.157. React Strict Mode stays on to catch leaked workers and stale map sessions in development. Node.js runs the TypeScript data scripts directly (`node scripts/prepare.ts`).

## Documentation

| Document                                     | Use it for                                                  |
| -------------------------------------------- | ----------------------------------------------------------- |
| [Release criteria](docs/release-criteria.md) | What v1 means and what is still open                        |
| [Source register](docs/source-apis/index.md) | Every source, its terms and limits                          |
| [Operations](docs/operations.md)             | Refresh, publish, deploy and roll back                      |
| [Architecture](docs/architecture.md)         | How releases are built and loaded                           |
| [Backend](backend/README.md)                 | The Rust and PostgreSQL service (not used by the site yet)  |
| [Verification](docs/verification.md)         | What the current releases contain and what the checks prove |
| [All documents](docs/README.md)              | Full index, including dated history                         |

## Architecture

A preparation pipeline validates each source and publishes immutable, hash-addressed releases; the manifest switches to them last. In the browser, React renders the interface, TanStack Router keeps city, filters, selection and release in the URL, and a dedicated worker loads the selected inventory's complete search index, searches it and clusters the results. A small spatial catalogue opens the map first and loads at most 16 bounded leaves for the viewport, so trees can be opened before complete search is ready. The map draws at most 1,000 markers or clusters and the list returns 30 records per page; clusters change presentation, not which records match. Details load in 512-record shards. Release files use opaque `.bin` names so static hosts do not treat stored gzip bytes as content encoding, and hashes are checked before decompression. A browser cache keeps verified bytes up to 32 MiB and 18 entries, but never stores an asset above 8 MiB: the geometry of London (13.0 MB), Berlin (9.9 MB) and Madrid (9.4 MB) is downloaded again on each cold visit once the 10-minute HTTP cache expires. Everything is served as static files from GitHub Pages without an application server. See [architecture](docs/architecture.md) and [search performance](docs/search-performance.md).

The long-term backend is Rust with PostgreSQL. [`backend/`](backend/README.md) contains that service: it imports the published releases, verifying each against its release ID, and answers the same searches, suggestions and record details as the browser engine; CI compares the two on every pull request. **The public site still runs entirely from static files and does not use the service.** A frontend client and a hosting decision will follow separately; see [ADR 0002](docs/adr/0002-rust-postgresql-backend.md).

## Privacy and map services

There are no analytics or application accounts. Location stays in browser state and may appear in a copied area link. Opening the map sends tile-area requests to OpenStreetMap; enabling canopy sends them to Copernicus. Public services have no availability guarantee. Follow their terms and choose an appropriate tile provider before wider deployment.

## Licence

Code is MIT licensed ([LICENSE](LICENSE)). Dataset licences and attribution remain separate; see [NOTICE](NOTICE).
