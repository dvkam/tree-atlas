# Tree Atlas

Explore **766 tree inventories and local studies**, with **14,551,680 source records** and an optional **Copernicus 2021 tree-cover overlay**. Choose a country and inventory in the location picker. These records describe what each publisher supplies, not every physical tree in those places.

[Open the public Pages site](https://dvkam.github.io/tree-atlas/). Its deployed catalogue can differ from this branch.

This is a new project by David Kaminski. It builds on the search and map work in [Baumkataster Wien](https://github.com/dvkam/baumkataster-wien), which remains a separate application. This repository starts with new history; no earlier commits have been imported.

## Start

Use Node.js 26 LTS (`.nvmrc`) and pnpm 12.29.0 (`packageManager`):

```sh
git clone https://github.com/dvkam/tree-atlas.git
cd tree-atlas
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL printed by Vite. Development uses the checked-in snapshots and a worker. For the full production app run `pnpm build` and follow the [Rust and PostgreSQL setup](backend/README.md#production-frontend). The independent `pnpm build:pages` target pins the previous 52-inventory selection. It excludes later additions.

## Explore

Choose a country and inventory, then type a species, recorded street label, tag or city name in the single search field. City search also accepts local names such as København and Helsingfors. When the catalogue exceeds 100 inventories or 20 countries, the country menu narrows the choices without changing the map. Search starts when the page opens and never waits for the map. In worker mode, until the complete index answers, the map shows early markers that are not filtered by your query, and you can already open tree details. For London and other split inventories, complete text search becomes available before all geometry has loaded. Suggestions and text totals cover every source record. Exact area filtering waits for geometry and shows a pending state without a partial count. Selecting a text result loads its detail record; pending coordinates are not labelled as missing. A geometry failure leaves text search available and offers a retry. If the map itself cannot load, the record list keeps working and the map region offers a retry. Full address and landmark geocoding is not included. Porto's source has no street-label field.

Matching folds case and accents independently of the browser language. Japanese voicing marks remain distinct. It also treats `ß` as `ss`, `æ` as `ae`, `ø` as `o`, `ł` as `l` and the hybrid sign `×` as `x`; the rules and test cases are in [`tests/fixtures/normalize-golden.json`](tests/fixtures/normalize-golden.json). Suggestions list exact and prefix matches first, then values used by more records, and say whether a value is a species, location or tag.

Select a numbered cluster to zoom in. A group that no zoom can separate lists exactly its records; **Show all results** returns to the full list. Select a dot or a list item to read its details; on touch screens a tap within 22 px of a dot (a 44 px target) selects it. Closing details keeps the map and search. Move the map and select **Search this area** to filter to the visible bounds. Mouse-wheel, trackpad, touch and button zoom work. Results are paged in groups of 30 for keyboard access. Unlocated records remain searchable but cannot appear on the map. Without a map-area filter, search covers the entire selected inventory.

**Near me** requests location once and searches the surrounding area when it falls within an inventory's extent. An answer that arrives after you have changed city, searched or asked again is ignored. The dashed rectangle is the extent of the published coordinates, not an administrative boundary or a guarantee of coverage at every point. Geneva includes its canton, not only the city.

Links retain the city, filters, selected record, layer choice and source release. Old release assets are retained in the repository; removing them would break saved links. Original study-area links still open their original records and offer **Open full inventory**. A missing or malformed release produces an explicit message rather than substituting new records. A link with an unknown city, an unreadable area or record, or a record from another inventory names the problem and offers a way to continue.

## Sources

The inventories come from 237 countries and territories. The interface is in English and source names stay in their original languages. Downloads span October to December 2026. Retrieval dates are not survey dates. The [source register](docs/source-apis/index.md) lists every inventory with its record count, licence, retrieval date and current release, and links one page per source with its interface, fields, identity rules, terms and limits.

The original municipal sources for Luxembourg City, Gdańsk, Wrocław, Poznań and Warsaw remain withheld. Separate licensed studies can cover the same places. [Nottingham](docs/source-apis/nottingham.md) uses the separate openly licensed council inventory. The restricted map service is excluded.

The [China source review](docs/expansion/china.md) covers the Wuhan study, Beijing and Guangzhou community samples and candidates for broader coverage. The [European capital register](docs/expansion/europe.md) tracks 44 core capitals and seven additional cases. The [Asia and Americas survey](docs/expansion/world.md) records publisher access, licensing and language checks. The [Asian city acquisition](docs/expansion/asia.md) details ten municipal, protected-tree and field-study inventories. Only inventories with a release appear in the picker.

Exact attribution and licence for every inventory are in [NOTICE](NOTICE). The [manifest](public/data/manifest.json) points to immutable provenance with requests, licences, transformations and limitations.

The Copernicus overlay is a live image service, separate from the pinned inventory snapshots. It shows tree-covered patches and rows with reference year 2021, not current individual trees or species. Official vector download requires a Copernicus account. The optional local vector importer has fixture tests but has **not** been validated with the official Vienna file or connected to the map. See [Copernicus](docs/copernicus.md).

## Checks

```sh
pnpm check       # pnpm typecheck, pnpm lint, pnpm format:check and pnpm test
pnpm build       # Production service frontend in dist
pnpm build:pages # Pinned static site in .tmp/pages, with budget checks
pnpm test:e2e    # Run after build:pages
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

The default frontend uses [Rust and PostgreSQL](backend/README.md#production-frontend) for the selected immutable release. It requests a page of 30 records and exact marker counts for the viewport. The browser sends the service search text, areas (including a Near me box), map bounds and record selections. It can reuse markers while paging. The list and the map use the same release and filters.

The [adapter](src/inventory-api.ts) falls back to the same snapshot in a worker on failure. Pages uses that worker directly. It verifies compressed assets before decoding and keeps up to 32 MiB and 18 entries in browser storage. A large geometry file up to 13 MiB can wait behind the text index without queuing a second large geometry buffer. Clearing or denying storage can make the next visit slower. See [architecture](docs/architecture.md) and [operations](docs/operations.md).

## Privacy and map services

There are no analytics or application accounts. Location stays in browser state and may appear in a copied area link. Opening the map sends tile-area requests to OpenStreetMap; enabling canopy sends them to Copernicus. Public services have no availability guarantee. Follow their terms and choose an appropriate tile provider before wider deployment.

## Licence

Code is MIT licensed ([LICENSE](LICENSE)). Dataset licences and attribution remain separate; see [NOTICE](NOTICE).
