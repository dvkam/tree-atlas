# Verification

What the current releases contain and which checks guard them. Earlier checkpoints are in [verification, October 2026](history/verification-2026-10.md).

## Current catalogue

The manifest published on 15 December 2026 lists **44 inventories and 7,613,318 source records**. 7,613,045 have coordinates. 273 have none and stay searchable: Amsterdam 24, Camden 245, Frankfurt 3 and Strasbourg 1. Counts describe source records, not physical trees.

`public/data/releases` holds 61 releases: the 44 current ones and 17 archived ones kept for saved links. Public assets occupy 953.4 MB of the 995 MB data budget. Six registered locations are not published; see the [source register](source-apis/index.md#not-published).

Per-inventory counts, licences and retrieval dates are in the [source register](source-apis/index.md). The [manifest](../public/data/manifest.json) is the machine-readable source of truth.

## Data corrections — 15 December 2026

Four new releases replace defective ones; the old releases stay published for saved links.

- **Rotterdam** `rotterdam-6a039527b63a309c`: downloaded again and decoded as windows-1252. 199,295 records (publisher: 578 removed, 315 added since 26 October). Zero records contain U+FFFD, down from 42,455. Search for `platanus × hispanica` returns 12,654 records.
- **Bordeaux** `bordeaux-e67ded524023a45c`: same 84,718 IDs and positions. Status 78,666 existing, 4,930 removed (stumps), 1,122 unknown (900 dead, 28 planned, 194 living with a disappearance date), each with the publisher value in `sourceStatus`.
- **Geneva** `geneva-663e5b8b85115d98`: only records 392600 and 390745 change. Their observation dates (years 0202 and 0224) become unknown with a note.
- **Belfast** `belfast-50cd2dbb7797f8b5`: opens on the council district (53,618 of 56,521 records inside). The 28 rows about 500 km away keep their position, with notes.

Checks on 15 December: TypeScript, Oxlint and Oxfmt passed; 252 Vitest tests passed across 22 files; the production build passed at 953.4 MB; 23 Chromium journeys passed, including the 44-inventory tour. Releases of the other 40 inventories are byte-identical.

## What the automated checks cover

Every pull request and every push to `main` runs these as separate CI jobs; a push to `main` deploys only when all pass. With the catalogue, documentation and schema checks, `pnpm check` runs 273 tests in 25 files.

| Check                    | What it proves                                                                                                                                                                                                                                                          |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Type check, lint, format | Strict TypeScript, type-aware Oxlint (`--deny-warnings`) and Oxfmt                                                                                                                                                                                                      |
| Unit tests               | Provider conformance on fixtures; complete counts, pagination and cluster totals for all 44 published inventories; a scan of all 61 releases for U+FFFD, mojibake and implausible observation dates (`tests/catalogue-quality.test.ts`); immutable publication; caching |
| Catalogue agreement      | NOTICE carries each inventory's exact attribution, licence and licence URL; the six withheld sources are absent from the manifest and releases; release files keep opaque names; the source register equals the manifest (`tests/catalogue-attribution.test.ts`)        |
| Documentation            | Every relative link and heading anchor in README and docs/ resolves, as do paths named in NOTICE and docs paths in code comments (`tests/docs-links.test.ts`)                                                                                                           |
| Schema                   | Range measurements have min ≤ max (`tests/measurement-schema.test.ts`); all 1,818,199 published ranges pass                                                                                                                                                             |
| Build                    | Public assets stay within the 995 MB data budget (`scripts/check-data-budget.mjs`)                                                                                                                                                                                      |
| Browser tests            | Production-preview journeys in Chromium, including the 44-inventory tour, saved releases, geometry failure and retry                                                                                                                                                    |

## Known limits

- Hashes, counts and ID checks prove which bytes were processed and that an acquisition was not truncated. They do not prove upstream accuracy or physical completeness, and no source offers a transactional snapshot.
- Internal agreement between search index, details and map leaves cannot detect a decoding error that happened before both were written; the release scan above exists for that reason.
- Turin: the export has 105,476 unique IDs, the WFS hit count reports 105,439. Not reconciled.
- Frankfurt: three records with invalid UTM northings are published without a position.
- Browser tests block external map tiles; they do not test OpenStreetMap or Copernicus availability. Emulated timings are not physical-phone results.
