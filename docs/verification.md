# Verification

What the current releases contain and which checks guard them. Earlier checkpoints are in [verification, October 2026](history/verification-2026-10.md).

## Current catalogue

The local candidate prepared on 26 December 2026 has **47 inventories and 7,748,187 source records**. 7,747,914 have coordinates. 273 have none and stay searchable: Amsterdam 24, Camden 245, Frankfurt 3 and Strasbourg 1. Counts describe source records, not physical trees.

`public/data/releases` holds 64 releases, including 47 current ones and 17 archived ones kept for saved links. Public assets occupy 966.8 MB of the 995 MB data budget. Five registered locations are not published; see the [source register](source-apis/index.md#not-published).

Per-inventory counts, licences and retrieval dates are in the [source register](source-apis/index.md). The [manifest](../public/data/manifest.json) is the machine-readable source of truth.

## Additions on 26 December 2026

The 44 original selections and all their immutable assets are unchanged. An independent Python check read all 265 new compressed detail files and compared 134,869 records with the original CSV and ArcGIS records. It verified IDs, names, locations, measurement and year handling, publisher statuses and positions. The largest distance between the JavaScript projection and offline PROJ 9.8.1 was under 0.001 m. Both use the same datum transformation. This measures implementation agreement only.

- [Nottingham](source-apis/nottingham.md) adds 45,810 records from the licensed inventory, including 804 potential planting pits and 119 rows tagged as stumps in the age field.
- [Copenhagen](source-apis/copenhagen.md) adds 20,747 street-tree records. Forty-seven rows share one of ten repeated tags.
- [Helsinki](source-apis/helsinki.md) adds 68,312 street and park records. Two registrations share tag K-49811. A Finnish-language check keeps unidentified labels out of the name count.

## Data corrections — 15 December 2026

Four new releases replace defective ones; the old releases stay published for saved links.

- **Rotterdam** `rotterdam-6a039527b63a309c`: downloaded again and decoded as windows-1252. 199,295 records (publisher: 578 removed, 315 added since 26 October). Zero records contain U+FFFD, down from 42,455. Search for `platanus × hispanica` returns 12,654 records.
- **Bordeaux** `bordeaux-e67ded524023a45c`: same 84,718 IDs and positions. Status 78,666 existing, 4,930 removed (stumps), 1,122 unknown (900 dead, 28 planned, 194 living with a disappearance date), each with the publisher value in `sourceStatus`.
- **Geneva** `geneva-663e5b8b85115d98`: only records 392600 and 390745 change. Their observation dates (years 0202 and 0224) become unknown with a note.
- **Belfast** `belfast-50cd2dbb7797f8b5`: opens on the council district (53,618 of 56,521 records inside). The 28 rows about 500 km away keep their position, with notes.

## What the automated checks cover

The [workflow](../.github/workflows/check.yml) runs on pull requests and pushes to `main`. Five site jobs gate deployment. Backend runs independently and checks Rust against PostgreSQL and the browser engine. See the [green baseline run](https://github.com/dvkam/tree-atlas/actions/runs/49611507586) for results. Use the candidate's CI log for test counts.

| Check                    | What it proves                                                                                                                                                                                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Type check, lint, format | Strict TypeScript, type-aware Oxlint (`--deny-warnings`) and Oxfmt                                                                                                                                                                                                |
| Unit tests               | Provider conformance on fixtures; complete counts, pagination and cluster totals for all 47 inventories; a scan of all 64 releases for U+FFFD, mojibake and implausible observation dates (`tests/catalogue-quality.test.ts`); immutable publication; caching     |
| Catalogue agreement      | NOTICE carries each inventory's exact attribution, licence and licence URL; the five withheld sources are absent from the manifest and releases; release files keep opaque names; the source register equals the manifest (`tests/catalogue-attribution.test.ts`) |
| Documentation            | Every relative link and heading anchor in README and docs/ resolves, as do paths named in NOTICE and docs paths in code comments (`tests/docs-links.test.ts`)                                                                                                     |
| Schema                   | Range measurements have min ≤ max (`tests/measurement-schema.test.ts`); all 1,818,199 published ranges pass                                                                                                                                                       |
| Build                    | Public assets stay within the 995 MB data budget (`scripts/check-data-budget.mjs`)                                                                                                                                                                                |
| Browser tests            | Production-preview journeys in Chromium, including the inventory tour, saved releases, geometry failure and retry                                                                                                                                                 |

## Live release check

On 26 December 2026, Chromium fetched the [Pages manifest](https://dvkam.github.io/tree-atlas/data/manifest.json) and compared its bytes with `bc97fffe4`. Both had SHA-256 `1365266454184635c3f10194567a0b05ab8b23e971a54344f3f2644f7587b2b1`. The picker offered 44 inventories. Opening a list record and expanding Source notes confirmed the release in both the URL and footer and the retrieval date in the footer.

| Inventory | Source ID            | Retrieved        |
| --------- | -------------------- | ---------------- |
| Belfast   | 1                    | 26 October 2026  |
| Bordeaux  | 10000                | 26 October 2026  |
| Geneva    | 1                    | 26 October 2026  |
| Rotterdam | ms:obs_bmn_alg:row:1 | 15 December 2026 |

The [saved Rotterdam link](https://dvkam.github.io/tree-atlas/?city=rotterdam&release=rotterdam-c7e7373fa32c6b81&tree=rotterdam%3Ams%3Aobs_bmn_alg%3Arow%3A199296) displayed the saved-release notice and the original source ID. External tiles were blocked for this check.

The [archive suite](../tests/browser/archives.spec.ts) passed locally on `c2c4ffa61` for all 17 snapshots in 10 inventories. It checks the count and selected record, reloads the URL and rejects requests for a different release.

## Rollback rehearsal

On 26 December 2026 a local branch based on `bc97fffe4` restored only `public/data/manifest.json` from `8dc740117`, the parent of the December catalogue switch. The build passed. Of 66 browser tests, 60 passed initially and three more passed on a serial rerun. Three failures reproduced.

- `record-details.spec.ts` could no longer show Bordeaux 8422’s publisher status.
- `show-all-records.spec.ts` found no Belfast opening view.
- `saved-links.spec.ts` correctly found no archive notice when the saved Rotterdam release became current.

**Do not promote this downgrade.** The old manifest also selects releases with known text and observation-date defects. Test the target against today's data rules before promotion. Preserve every immutable asset and use the [operations procedure](operations.md#6-roll-back). Production stayed on the corrected releases.

Restoring the green manifest from `bc97fffe4` on the same local branch recovered the site. With the new archive journeys, the tree matched `c2c4ffa61`. The production build and **83 of 83 Chromium tests** passed together. This demonstrates recovery to the corrected catalogue. The older data still fails qualification.

## Physical devices

Still open. On the candidate, complete a saved link, species or street search, inventory switch, cluster selection and Near me in both iOS Safari with VoiceOver and Android Chrome with TalkBack. Record the commit, date, phone, OS, browser, assistive technology, focus and announcements, failures and recovery for each route. Record the [phone timing baseline](release-criteria.md#gate-5--measured-phone-performance) separately.

## Known limits

- Hashes, counts and ID checks prove which bytes were processed and that an acquisition was not truncated. They do not prove upstream accuracy or physical completeness, and no source offers a transactional snapshot.
- Internal agreement between search index, details and map leaves cannot detect a decoding error that happened before both were written; the release scan above exists for that reason.
- Turin: the export has 105,476 unique IDs, the WFS hit count reports 105,439. Not reconciled.
- Frankfurt: three records with invalid UTM northings are published without a position.
- Browser tests block external map tiles; they do not test OpenStreetMap or Copernicus availability. Emulated timings are not physical-phone results.
