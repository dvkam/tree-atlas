# Data operations

How to refresh sources, publish releases, deploy them and undo a bad publication. The [release criteria](release-criteria.md) list what a v1 release must pass; the [source register](source-apis/index.md) has the per-source endpoints and evidence.

## Rules

- **Releases are immutable.** Never overwrite a published release path and never delete a release as routine cleanup: saved links reference them. To repair data, publish a new release.
- **The manifest is the only pointer.** `public/data/manifest.json` selects the current release of each inventory. Preparation writes it last, so a failure leaves the previous manifest in force.
- **A push to `main` deploys.** Everything on `main` goes live once CI passes.
- **The data budget is 995 MB** of public assets, below the GitHub Pages limit of 1 GB per site. The build fails above it. The 47-inventory candidate uses 966,779,463 bytes, leaving 28,220,537. Move larger additions to separate data hosting before publishing them.
- **Refresh is manual.** Review the adapters monthly. Acquisition, staging and activation require separate decisions. No timer downloads or publishes data.

## Procedure

Use the Node.js and pnpm versions pinned in `.nvmrc` and `package.json`. Steps 1–2 need the raw files in ignored `data/raw/` on the maintainer's machine; they are not in Git.

### 1. Acquire

Run `pnpm data:download` for every source, or one downloader for one group or source (see [acquisition groups](source-apis/index.md#acquisition-groups)). Downloads go to `data/raw/` with request URLs, response hashes and counts. The combined `data/raw/provenance.json` is replaced only after all 52 locations are accounted for. There are 47 inventories and five explicit blockers. Nottingham uses only the licensed layer 63.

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
2. With a complete local acquisition, run `pnpm data:refresh --stage`. This offline command checks the active inventory and blocker sets, scope, retrieval order and London/Camden counts. It copies `public/` into a fresh ignored `.tmp/refresh-*` directory, runs preparation there with reuse enabled, and verifies the search, geometry, map and detail files and coverage cards. Allow disk space for the copy, new assets and temporary ID comparisons. A failure during preparation discards only this attempt.
3. Read `changes.json` in the printed workspace. If the Pages budget is exceeded, the report remains available and the command exits nonzero. Stop before activation. Run `node scripts/refresh.ts --compare <workspace>` to repeat the comparison against the active manifest. Use `--compare . --baseline <saved-manifest.json>` for a historical comparison when both sets of immutable files and cards are present.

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

Run `pnpm check`, then `pnpm build` (includes the data-budget check), then `pnpm test:e2e`. Browser journeys use the production preview, so rebuild after any change. In the preview, open a changed inventory, select a known record, search for a record outside the first view, and check that text search works while geometry is still loading and the area filter afterwards.

Commit each new release directory with its matching coverage card, then the manifest, provenance and test changes last in one commit, so every commit leaves a valid manifest.

### 5. Deploy

Open a pull request; CI runs type check, lint, format, unit tests, and build with browser tests, plus the backend job (Rust checks and the differential test against the static engine). Merge to `main`. The deploy job publishes to GitHub Pages only after the first five jobs pass on `main`; it does not wait for the backend job.

Then verify the live site. A local build does not prove the deployment.

1. The workflow run on `main` shows the deploy job succeeded.
2. `https://dvkam.github.io/tree-atlas/data/manifest.json` has the new `publishedAt` and release IDs.
3. Open each changed inventory, select a record, and check the release ID in its link and the retrieval date in the footer. The location picker lists exactly the manifest's inventories.
4. Open a saved link to the previous release; it must show the saved-release notice and the old records.

### 6. Roll back

- **Application code:** revert the faulty commit on a branch and merge it; it passes the same workflow and deploys.
- **Data selection:** restore a previously verified manifest compatible with the current application and data checks (`git checkout <commit> -- public/data/manifest.json`), commit on a branch and rerun the full checks before merging. The [December rehearsal](verification.md#rollback-rehearsal) rejected the pre-correction catalogue. Keep every release directory and provenance file; the old manifest's files are still present because nothing is deleted.
- Never create a second version of an existing release path. A corrected release always gets a new release ID.
