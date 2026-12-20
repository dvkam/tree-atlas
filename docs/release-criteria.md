# v1 release criteria

Status as of 15 December 2026. Update the status lines as work lands; keep the gates and thresholds stable unless the owner changes them.

## What v1 is

v1 is the static atlas that is live today: 44 public inventories, 7,613,318 records, published as immutable releases on GitHub Pages, with no backend. The Rust + PostgreSQL service is a separate track and does not block v1.

v1 is done when all six gates below are met on one commit of `main`, the release procedure at the end has been followed, and that commit is tagged `v1.0.0`. Thresholds marked **proposal** wait for a physical-device baseline and must be confirmed or changed by the owner before the tag.

Issue-by-issue status is in [issue status](issue-status.md).

## Gate 1 — Saved links recover

**Promise.** A shared or saved link opens the inventory, release and tree it names, or says what could not be opened and offers a way on.

| Check                                                         | Threshold                                                                                      | Verified by                                                         |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Unknown or misspelt `city` (`notacity`, `VIENNA`)             | Notice names the value; picker offered; URL replaced, no silent switch to Vienna               | Browser test                                                        |
| Malformed `release` (`bad!!release`)                          | Notice with "Open the current release"                                                         | Browser test                                                        |
| Well-formed but missing release                               | Explicit message, never substituted (already true)                                             | `journeys.spec.ts` "a missing saved release is explicit…"           |
| `tree` from another inventory (`?city=porto&tree=vienna:123`) | No loading state left once requests settle; "Open in Vienna" and "Clear selection"             | Browser test                                                        |
| `tree` not in the release                                     | Notice with a Close or Clear action                                                            | Browser test                                                        |
| Malformed or outside-extent `area`                            | Notice with "Clear area"                                                                       | Browser test                                                        |
| Location answer arrives after a city change                   | Ignored; the later choice stands                                                               | Browser test with delayed geolocation                               |
| Archived releases                                             | A saved link to an archived release opens it with the saved-release notice and its old records | Browser test over one archived link per inventory that has one (10) |
| Back and forward                                              | Screen and URL name the same city, release, area and tree                                      | Browser test                                                        |

**Closes** #9, and with Gate 3 #3.

**Status: met by the explorer fixes pull request**, except the archived-link sweep. Every bad-link case above names the value and offers its action, with browser tests (`saved-links.spec.ts`, `location.spec.ts`) and unit tests for link parsing (`navigation.test.ts`). `VIENNA` is corrected in place; `notacity` keeps its URL and shows the notice with the picker, so no city is substituted. Recovery writes only values the screen uses, and Back returns to the original link. Not done: the browser test over one archived link per inventory (only the Geneva study link is tested). On `main` none of the bad-link cases recover.

## Gate 2 — Search does not depend on the map

**Promise.** A visitor can search and read records when the map preview is slow, stalled or fails.

| Check                                             | Threshold                                                                                   | Verified by                                                                            |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `map.bin` held open indefinitely, Vienna `q=Acer` | Result count shown within 10 s on desktop, unthrottled (normal: 2.9 s; `main` today: never) | Browser test, stalled route                                                            |
| Map JavaScript chunk rejected                     | Search, list and details work; map region shows an error and a retry that recovers          | Browser test, aborted chunk                                                            |
| Map arrives late                                  | List membership, page and focus unchanged                                                   | Browser test                                                                           |
| Detail or geometry download fails                 | Text search stays usable; retry offered (already true)                                      | `progressive.spec.ts` "failed exact geometry…", "…does not depend on detail downloads" |
| Street tiles fail                                 | List usable; message shown (already true)                                                   | Manual check, tiles blocked                                                            |

**Closes** #5.

**Status: met by the explorer fixes pull request.** Search starts with the page; the map loads behind its own error boundary with a retry; early-map failures and retries stay in the map region (`map-failure.spec.ts`: stalled `map.bin` reaches results, rejected chunk, failed and late early map). Emulated Slow 4G with 4× CPU: London first complete result 26.6 s → 24.9 s, first map 6.7 s → 8.2 s; Vienna first result 30.3 s → 29.0 s. `main` fails the first check.

## Gate 3 — Accessible journeys

**Promise.** Every route to a tree (saved link, species or street search, city switch, map cluster, Near me) works by touch, mouse, keyboard and screen reader, on a phone and a desktop.

| Check             | Threshold                                                                                                                                   | Verified by                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Touch targets     | ≥ 44 × 44 CSS px for every control, including the tap area of a map dot, zoom buttons, detail close, Clear filters, summaries, footer links | Browser test measuring hit areas at 390 × 844                                     |
| Text contrast     | ≥ 4.5:1 for all text; ≥ 3:1 for field borders and the focus ring                                                                            | Browser test computing contrast over composited backgrounds                       |
| Focus             | Never on `<body>` after search, Clear filters, city change, page change, closing details, Back                                              | Browser test asserting `document.activeElement` after each action                 |
| Search combobox   | ARIA combobox pattern: arrows, Enter, Escape, Tab, outside tap (already true, PR #19)                                                       | `search-interaction.spec.ts`                                                      |
| Announcements     | One persistent `role="status"` region states the result count after every search                                                            | Browser test                                                                      |
| Phone layout      | Search field fully visible without scrolling at 360 × 740                                                                                   | Browser test                                                                      |
| Selected tree     | Highlight drawn above clusters; visible after opening from the list                                                                         | Browser test                                                                      |
| Max-zoom groups   | Records that no zoom separates are listed exactly, paginated, reachable by keyboard                                                         | Unit and browser tests                                                            |
| Small text        | **Proposal:** ≥ 13 px for body text and captions, ≥ 12 px only for uppercase labels                                                         | CSS review                                                                        |
| Screen readers    | VoiceOver on iOS Safari and TalkBack on Android Chrome complete all five routes                                                             | Manual pass, recorded with date, device and OS in [verification](verification.md) |
| Search scope copy | Help text names what the selected release can match, with examples present in it; no address lookup promised                                | Manual review against the release                                                 |

**Closes** #3 (with Gate 1), #18, and the v1 part of #17.

**Status: partly met.** PR #19 (merged) fixed the combobox. The explorer fixes pull request adds: max-zoom groups listed exactly and paginated (keyboard-reachable badges); map bounds clamped as a pair, with antimeridian and polar tests; badges that no longer overlap (Vienna zoom 11: 97 overlapping pairs → 0); a 44 px tap target for map dots (was 9 px); the selected tree drawn above clusters; focus on the control used or the results heading after search, Clear filters, city change, page change and closing details; and one persistent status region (`focus.spec.ts`, `map-dots.spec.ts`, `map-groups.spec.ts`, `live-status.spec.ts`). The visual polish pull request meets the touch-target, text-contrast, phone-layout and small-text thresholds and enforces them with `visual-floor.spec.ts` on a desktop and a phone: every control is at least 44 × 44 px at 390 × 844 (zoom buttons were 36 px, record close 32 × 38, Clear filters and the source-notes summary 32 px high, footer links 11 px high); all text is at least 4.5:1 (eyebrows were 4.36:1 and 4.47:1), the field border 3.4:1 (was 1.72:1) and the focus ring 4.3–5.0:1; text is 13 px or more, 12 px only for uppercase labels, on a six-step scale (was 14 sizes down to 9 px); at 360 × 740 the search field ends at 683 px (was below the fold at 750–796). Focus after Back and Forward goes to what replaced the content (`history-focus.spec.ts`). The search help names what the selected release can match, with examples drawn from it, and promises no address lookup (`search-profile.test.ts`). Still open: the screen-reader pass on real devices.

## Gate 4 — Catalogue and source accuracy

**Promise.** Every record is the publisher's record, correctly decoded and labelled, credited with the publisher's exact attribution and terms, and only published where reuse is permitted.

| Check              | Threshold                                                                                                        | Verified by                                                        |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Decoding           | 0 records with U+FFFD in current releases; mojibake only in the allow-listed publisher record (Valencia 4844209) | `tests/catalogue-quality.test.ts`                                  |
| Dates              | 0 observation dates outside 1900–2100 or after retrieval in current releases                                     | `tests/catalogue-quality.test.ts`                                  |
| Counts             | Exact totals, pagination and cluster counts for all 44 inventories                                               | `tests/full-inventory.test.ts`, `tests/expanded-inventory.test.ts` |
| Status             | Bordeaux shows the publisher status (`MORT`, `SOUCHE`, …); dead trees are never "removed"                        | Catalogue test (counts); browser test on `tree=bordeaux:8422`      |
| Opening view       | Belfast opens on the council district; all positions stay published; an explicit "show all records" view exists  | `tests/prepare.test.ts`; browser test                              |
| Measurement ranges | 0 ranges with min > max                                                                                          | `measurementSchema` and its unit test                              |
| Attribution        | NOTICE has each inventory's exact manifest attribution, licence and licence URL                                  | `tests/catalogue-attribution.test.ts`                              |
| Register           | Source register counts and licences equal the manifest                                                           | `tests/catalogue-attribution.test.ts`                              |
| Withheld sources   | Luxembourg City, Gdańsk, Wrocław, Poznań, Warsaw and Nottingham absent from manifest and releases                | `tests/catalogue-attribution.test.ts`                              |
| Search folding     | `strasse` finds `straße`; `x` finds `×`                                                                          | Golden normaliser cases                                            |

**Closes** #6; the v1 parts of #7 and #8.

**Status: mostly met on branches.** PR #25 `fix/data-quality-releases` publishes corrected Rotterdam, Bordeaux, Geneva and Belfast releases (U+FFFD 42,455 → 0) and adds the catalogue scan. This branch adds the attribution, register, withheld-source and range checks. The explorer fixes pull request folds ß and × (Hamburg `strasse`: 668 → 83,676 records; Rotterdam `platanus x hispanica` finds all 12,654 `PLATANUS × HISPANICA` records), shows `statusLabel` in the detail panel (Bordeaux 8422: "Publisher status: MORT", `record-details.spec.ts`) and adds a "Show all records" map control for inventories with an opening view (`show-all-records.spec.ts`: every Belfast record on the map).

## Gate 5 — Measured phone performance

**Promise.** On named phones, a visitor gets a usable map and a complete first result within published times, and every search finishes.

| Check                 | Threshold                                                                                                                                                                                                                            | Verified by                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Baseline exists       | Android Chrome on a 4 GB RAM mid-range phone and Safari on an iPhone, each on 4G; Vienna, Geneva, Porto and London; cold load, city switch, typed query, pan; ≥ 30 cold sessions per device and city; p50, p95, worst, bytes, errors | Manual procedure in [search performance](search-performance.md), results added there |
| First usable map      | **Proposal:** p95 ≤ 5 s for Vienna, Geneva, Porto; ≤ 8 s for London                                                                                                                                                                  | Same runs                                                                            |
| First complete result | **Proposal:** p50 ≤ 8 s and p95 ≤ 15 s for Vienna, Geneva, Porto; London p50 ≤ 25 s with a visible status until ready. The 3 s target of #2 belongs to the backend track                                                             | Same runs                                                                            |
| Failures              | 0 searches that never finish; 0 tab crashes in the London sessions                                                                                                                                                                   | Same runs                                                                            |
| No regression         | Each release candidate within 10 % of the recorded baseline in the emulated run (390 × 844, Fast 4G, 4× CPU)                                                                                                                         | `node scripts/mobile-benchmark.mjs`                                                  |

Emulated reference on `main` (UI review, n = 1, 15 December; not phone results): Vienna's first complete result takes 15.4 s on Fast 4G with 4× CPU and 49.0 s on Slow 4G; London's 23.7 s. In that run the search worker starts only once the map is ready (5.1 s); Gate 2 lets it start at once.

**Closes** the static-site part of #2.

**Status: not started.** No physical-device measurement exists. The explorer fixes pull request starts search without waiting for the map, withdraws superseded worker requests and keeps recent filters (London in Node: return to the unfiltered view 2.9 s → 2 ms).

## Gate 6 — Rehearsed deployment and rollback

**Promise.** A release is published, verified live and undone by following the written procedure, within the hosting limits.

| Check              | Threshold                                                                                                                          | Verified by                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Data budget        | Public assets ≤ 995 MB (Pages limit 1 GB per site)                                                                                 | `pnpm build` (`scripts/check-data-budget.mjs`)            |
| CI                 | Type check, lint, format, unit tests, build and browser tests pass; these five are required checks on `main`                       | GitHub branch protection                                  |
| Live check         | After deploy, the live manifest equals the committed one and one record per changed inventory opens                                | [Operations](operations.md#5-deploy) steps 1–4            |
| Rollback rehearsal | Restoring the previous manifest on a branch builds, passes browser tests and opens the previous releases; done once before the tag | Manual, recorded in [verification](verification.md)       |
| Failed publication | A failed manifest write leaves the previous publication unchanged                                                                  | `tests/prepare.test.ts` "a blocked final manifest write…" |

**Closes** the procedure part of #13.

**Status: partly met.** CI runs five jobs and deploys only after all pass (PR #24, merged); a sixth job checks the backend and does not gate the deployment. The procedure is written ([operations](operations.md)). Budget after PR #25: 953.4 of 995 MB. Not done: required-check names in branch protection (owner), rollback rehearsal, first live verification of PR #25's releases.

## Not in v1

- Backend or API mode (Rust + PostgreSQL), and its hosting (#11, #16). The service is in [`backend/`](../backend/README.md), but the site does not use it.
- New inventories, including the six withheld sources (#14) and international candidates (#15).
- Automated or monthly refresh, and the per-release coverage card (#13).
- Offline city packs and their memory limits (#10, #12; Carbon pilot only).
- Address or landmark geocoding (#17 beyond the scope copy).
- Screening of the 97 extreme Madrid, Florence and Vienna measurements (#7): it needs new releases, and Madrid's alone is 86 MB.
- Translated interface; countrywide search.

## Hosting constraint

GitHub Pages serves at most 1 GB per site. The build allows 995 MB of data; after PR #25 the data uses 953.4 MB, leaving 41.6 MB. Releases are never deleted, so every new release adds to this. One more Vienna-sized release (23 MB) fits; a Madrid (86 MB) or London (95 MB) release does not. v1 therefore ships the current data. Any data refresh after v1 needs object storage or the backend first.

## Release procedure

Every push to `main` deploys, so checks happen on the pull request and the tag follows the live check.

1. **Candidate.** The last pull request needed for the gates, or a release pull request that only updates the status lines here and in [verification](verification.md). Nothing else merges to `main` until the tag.
2. **Checks.** On the candidate's head: CI green; `pnpm check`, `pnpm build` and `pnpm test:e2e` locally; the manual checks of Gates 3, 5 and 6 run against `pnpm preview` and recorded in [verification](verification.md) with the commit hash.
3. **Promote.** Merge. The deploy job publishes after all five CI jobs pass on `main`.
4. **Verify live.** Follow [operations](operations.md#5-deploy): live manifest, one record per inventory changed since the last deploy, one archived saved link. Then tag the merge commit `v1.0.0` and publish release notes that link to [verification](verification.md).
5. **Rollback path.** Code: revert on a branch and merge. Data: restore the previous `manifest.json` from the last good commit and merge ([operations](operations.md#6-roll-back)). Never delete or overwrite a release. Move the tag only by tagging a new version.

## After v1

- Move release assets off GitHub Pages (object storage or the backend) and set a retention policy for archived releases.
- A frontend client for the Rust + PostgreSQL service ([`backend/`](../backend/README.md), with its CI differential test against the static engine) behind an explicit build flag, and its hosting; then the #2 3 s target on phones.
- Measurement screening and usable/unknown/suspect counts (#7); Turin coverage text; Berlin status decision.
- Coverage card and monthly refresh job (#13); withheld and international sources (#14, #15).
- Component ownership record and negative fixtures (#4); typed `.mjs` downloaders.
