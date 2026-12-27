# Data operations

How to refresh sources, publish releases, deploy them and undo a bad publication. The [release criteria](release-criteria.md) list what a v1 release must pass; the [source register](source-apis/index.md) has the per-source endpoints and evidence.

## Rules

- **Releases are immutable.** Never overwrite a published release path and never delete a release as routine cleanup: saved links reference them. To repair data, publish a new release.
- **The manifest is the only pointer.** `public/data/manifest.json` selects the current release of each inventory. Preparation writes it last, so a failure leaves the previous manifest in force.
- **A push to `main` deploys.** Everything on `main` goes live once CI passes.
- **Pages** pins active releases, archives and evidence in `scripts/pages-v1.json`. Its build checks the manifest hash, 995 MB data limit and 1 GB site limit. The full catalogue exceeds the data limit. Keep the two outputs separate. The [primary service](../backend/README.md#production-frontend) mounts immutable releases outside its 5 MB application build.
- **Refresh is manual.** Review the adapters monthly. Acquisition, staging and activation require separate decisions. No timer downloads or publishes data.

## Procedure

Use the Node.js and pnpm versions pinned in `.nvmrc` and `package.json`. Steps 1–2 need the raw files in ignored `data/raw/` on the maintainer's machine; they are not in Git.

### 1. Acquire

The Wuhan downloader needs Python 3.10 or later. The [Asian city downloader](expansion/asia.md#reproduce-the-acquisition) uses Python 3.12 and Shapely 2.2.0. Run `pnpm data:download` for every source, or one downloader for one group or source (see [acquisition groups](source-apis/index.md#acquisition-groups)). Downloads go to `data/raw/` with request URLs, response hashes and counts. The combined `data/raw/provenance.json` is replaced only after all inventories and five explicit blockers are accounted for. Nottingham uses only the licensed layer 63.

A count, ID or decoding check that fails stops the download. Nothing published changes; fix the cause or wait for the provider, then run it again.

London keeps its original CSV in `data/raw/london-original.csv`. Rename or remove that cache to fetch a fresh export, and do not treat a cached import as a new survey date.

### Adding a municipal group

On a checkout where the three inventories are still absent, `node scripts/download-municipal.ts` acquires Nottingham, Copenhagen and Helsinki. Review the counts, terms and changes in `data/raw/municipal-provenance.json`. To stage only these additions in a disposable checkout, run `node scripts/prepare.ts --append municipal-provenance.json`. Run the quality, attribution, budget and browser checks before activation. Once the inventories exist, use the regular refresh procedure.

Append rejects an existing or blocked ID. It verifies the current manifest’s acquisition evidence, release metadata, descriptor hashes and quality cards before adding sources. It never needs the historical raw downloads. Where a previous request list exceeds 4,096 JSON characters, `requestsFile` gives the immutable release evidence path relative to `public/data/` and the SHA-256 of that file. Read its `requests` array. The reference is verified on every later append.

### Character sets

Downloaders hash the response bytes as received, then decode them with `scripts/http-body.ts`. The decoder uses the charset in the `Content-Type` header or XML prolog, or an explicit per-source override; without either it uses UTF-8. Invalid bytes, ISO-8859-1 bodies with bytes 0x80–0x9F, and single-byte labels on valid multi-byte UTF-8 stop the download. Do not read a response with `Response.text()` or `Buffer.toString()`: both replace bad bytes with U+FFFD before the checksum. Confirm a new override with accented sample bytes and note it beside the source definition. Rotterdam uses windows-1252. Turin declares ISO-8859-1 but sends UTF-8.

### Re-normalise stored sources

Use this instead of step 1 when only a field mapping changes. The 34 expansion downloaders store a normalised `atlas` object beside the raw publisher properties. A prepare-time adapter in `src/import-status.ts` re-derives fields from the stored properties, so a mapping fix needs no new download; Bordeaux status uses this path. Register the adapter's source in `scripts/source-settings.ts` and bump its `normalization` revision. Opening views (`view`) and distant-position notes (`outlierDistanceKm`) live in the same settings. Preparation records the settings in the release `provenance.json` and in the release identity, so a changed setting produces a new release.

### Monthly staging

1. Check publisher terms, fields, coverage and ID policy before acquisition. For file exports retain the original response hash and source vintage. For APIs retain request evidence and reconcile paging, IDs and totals. Follow the [adapter notes](source-apis/index.md). A failed download can leave the last successful provenance file in place. Stop on any failed adapter, even if that file exists.
2. With a complete local acquisition, run `pnpm data:refresh --target api --stage`. This offline command checks the active inventory and blocker sets, scope, retrieval order and London/Camden counts. It copies `public/` into a fresh ignored `.tmp/refresh-*` directory, runs preparation there with reuse enabled, and verifies the search, geometry, map and detail files and coverage cards. Allow disk space for the copy, new assets and temporary ID comparisons. A failure during preparation discards only this attempt.
3. Read `changes.json` in the printed workspace. The default `--target pages` rejects oversized candidates. For the full catalogue use `--target api` on both staging and comparison. It reports the same budget with a warning and keeps all source and identity checks. Run `node scripts/refresh.ts --target api --compare <workspace>` to repeat the comparison against the active manifest. Use `--compare . --baseline <saved-manifest.json>` for a historical comparison when both sets of immutable files and cards are present.

The report counts published source records. A group or planting site remains one record. The independent canopy layer never enters these totals. Compare the SHA-256 of each stored input, source vintage when available, retrieval date, extent, coverage card and deltas. The acquisition evidence retains the original response hashes. A new retrieval can produce a new release with identical content. For changed releases the report verifies detail shards and hashes the ordered normalised records. Reused releases skip row comparison.

Only stable IDs within one inventory qualify for additions, changes or disappearances. A disappearance means absence from the next publication. It does not establish a physical removal. Release-scoped rows contribute to aggregate counts only. Geneva IDs that become object-qualified or regain stable status are ambiguous. Each category lists up to ten example IDs. A null `stableIds` means at least one version had no stable IDs.

### 2. Prepare

For a reviewed monthly candidate, work in a clean checkout of the reviewed base. Use the same raw files and settings. Stop and restage if the active manifest, acquisition evidence or adapter code has changed.

Run `node --max-old-space-size=8192 scripts/prepare.ts --reuse-unchanged`. It rebuilds only sources whose evidence or settings changed; every other release stays byte-identical. Reuse needs identical source evidence and settings, matching immutable metadata and a valid raw checksum, so all raw files must be present. London is rebuilt unless it already uses the text-column encoding. Without `--reuse-unchanged` (`pnpm data:prepare`) every source is rebuilt and the older version-2 releases are re-encoded as new releases, which costs budget; avoid that unless intended.

Preparing London needs several gigabytes of memory. Preparation validates every record, writes each source's immutable files before starting the next one, and replaces the manifest only after every source succeeds. Identical files at an existing path are accepted; different bytes at an existing path stop preparation.

Compare the resulting manifest with the staged copy before committing. Only `publishedAt` may differ. The final same-filesystem rename activates the complete manifest in the checkout. The live catalogue changes only at deployment.

**If preparation fails**, the previous manifest stays active and the new, unreferenced release files are harmless. Fix the input or the error and run preparation again.

### 3. Review

Run `node scripts/quality-cards.ts --check` to recompute the coverage cards against the published detail hashes. The cards in `public/data/quality-v1/` are separate from the published releases. Their dimension flags preserve the original measurements and screen only values known to exceed 100 m for height or crown diameter, or 3,000 cm for circumference.

For each new release, read `report.json`, `dataset.json` and `provenance.json`. Compare upstream counts, exclusions, rows without positions, identity rules and outliers with the previous release. Reports give the number of records with quality notes and at most 1,000 examples; the full notes are in the detail assets. London excludes rows whose maintainer is exactly `LB Camden`; that is the only cross-source partition.

`git status` and `git diff --name-status -- public/data` must show only added files plus a modified `manifest.json`. Any other modification under `public/data` is a defect. Update the [source register](source-apis/index.md) and [NOTICE](../NOTICE) for changed counts, licences or attribution; unit tests compare both with the manifest.

### 4. Check

Run `pnpm check`, `pnpm build`, then test the [service](../backend/README.md#production-frontend). Run `pnpm build:pages` before `pnpm test:e2e`. Changing the service manifest alone leaves Pages pinned. A Pages update requires reviewed entries in `scripts/pages-v1.json`, including every archived release, and must pass both size checks. In each build open a known record and a saved release. Check exact area filtering and worker recovery.

Commit each new release directory with its matching coverage card, then the manifest, provenance and test changes last in one commit, so every commit leaves a valid manifest.

### 5. Deploy

Open a pull request; CI runs type check, lint, format, unit tests, and build with browser tests, plus the backend job (Rust checks and the differential test against the static engine). Merge to `main`. The deploy job publishes to GitHub Pages only after the first five jobs pass on `main`; it does not wait for the backend job.

Then verify the live site. A local build does not prove the deployment.

1. The workflow run on `main` shows the deploy job succeeded.
2. `https://dvkam.github.io/tree-atlas/data/manifest.json` has the new `publishedAt` and release IDs.
3. Open each changed inventory, select a record, and check the release ID in its link and the retrieval date in the footer. The location picker lists exactly the manifest's inventories.
4. Open a saved link to the previous release; it must show the saved-release notice and the old records.

### 6. Roll back

- **Application code.** Roll back to a compatible application. Keep the expanded catalogue, release profiles, cards, provenance and archive mounted. The earlier 44-inventory app and catalogue cannot resolve newer cities. This app can recover a registered city from its explicit release link when its descriptor and files remain available. A city-only URL still needs a catalogue entry. For a database version change, restore the matching service and database as a pair.
- **Data selection.** Restore a compatible reviewed manifest and activate its matching database releases. For Pages change the pinned snapshot too. Rehearse direct record URLs, archived releases and the current picker before switching traffic. Keep all immutable files.
- Never create a second version of an existing release path. A corrected release always gets a new release ID.

## Smaller fallback downloads

API builds use the release-pinned Rust service first. Mount the matching archive with its `accelerators` directory alongside `releases` and `provenance`. Optional smaller files are named by content. The worker checks the source release hash, verifies the downloaded file and checks the reconstructed data before displaying it. Older mounts and failed checks return to the immutable release files. Keep those originals available.

Run `node scripts/pack-decimals.mjs` after adding releases to refresh the optional coordinate encodings. The packer skips small files and only accepts a candidate when it reproduces all binary64 values in order and saves at least 15%. Review the generated index and new files together. The London predictors and dense text representation apply only to the original London release identified by hash.

`pnpm build:pages` retains the pinned 52-inventory catalogue with the smaller London search file. `pnpm build:offline` adds the London geometry file for a separate mirror under 1 GB. Neither target includes the expanded catalogue or general decimal files. A full catalogue needs the service and a separately mounted archive.
