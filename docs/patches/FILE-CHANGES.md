# Public file changes

The reference is [the original main commit](https://github.com/dvkam/tree-atlas/commit/bc97fffe4fa13ee0d294e553830cd0ebe14a5204). These 48 text paths match the [combined recovery commit](https://github.com/dvkam/tree-atlas/commit/dd9c2a1723f2eaacf61011e8bee830d24f40af46). Additions and deletions refer to the supplied patches. A different diff algorithm can choose different context lines. The final bytes and tree are the verification target.

| Patch | File | State | Added | Deleted | Purpose |
| --- | --- | --- | ---: | ---: | --- |
| 01 | `docs/ui-components.md` | Changed | 29 | 8 | Document the typed controller and how to operate the interface. |
| 01 | `src/app.tsx` | Changed | 766 | 203 | Bind application actions, state and navigation to the controller. |
| 01 | `src/interaction-api.ts` | New | 1124 | 0 | Add typed dispatch, action schemas, snapshots and convenience methods. |
| 01 | `src/inventory-search.tsx` | Changed | 256 | 48 | Route draft text, suggestions, choices and keyboard input through shared state. |
| 01 | `src/location-picker.tsx` | Changed | 15 | 4 | Make inventory selection available to the controller. |
| 01 | `src/main.tsx` | Changed | 42 | 8 | Initialize the controller and expose it to the application. |
| 01 | `src/map-region.tsx` | Changed | 31 | 4 | Connect map readiness, load failures and retry actions. |
| 01 | `src/map.tsx` | Changed | 344 | 48 | Share gestures, zoom, hover, cluster and viewport actions with automation. |
| 01 | `src/navigation.ts` | Changed | 3 | 4 | Allow navigation callers to observe completion. |
| 01 | `tests/browser/interaction-api.spec.ts` | New | 266 | 0 | Exercise the end-to-end public controller alongside human input. |
| 01 | `tests/browser/map-dots.spec.ts` | Changed | 23 | 0 | Check pointer and machine tooltip behaviour without opening a record. |
| 01 | `tests/interaction-api-parity.test.ts` | New | 364 | 0 | Check that interactive controls remain represented in the action layer. |
| 02 | `backend/README.md` | Changed | 20 | 0 | Document marker suppression, negotiation and compressed byte measurements. |
| 02 | `backend/src/api.rs` | Changed | 93 | 11 | Revalidate metadata with HTTP validators and handle cache headers. |
| 02 | `backend/src/db.rs` | Changed | 47 | 2 | Support list paging without recomputing unchanged map markers. |
| 02 | `backend/src/types.rs` | Changed | 10 | 1 | Type the includeMarkers request and optional response markers. |
| 02 | `backend/tests/api.rs` | Changed | 244 | 2 | Exercise compression, cache validation, counts and pagination byte limits. |
| 03 | `scripts/map-pack.ts` | Changed | 2 | 2 | Validate prepared releases before map packing. |
| 03 | `scripts/pack.ts` | Changed | 2 | 2 | Validate prepared releases before index and detail packing. |
| 03 | `scripts/prepare.ts` | Changed | 7 | 2 | Check observation dates against acquisition evidence before publication. |
| 03 | `src/domain.ts` | Changed | 15 | 0 | Separate prepared-data checks from historical release compatibility. |
| 03 | `src/import-additional.ts` | Changed | 4 | 4 | Use the prepared tree schema for additional inventory imports. |
| 03 | `src/import-uk.ts` | Changed | 5 | 5 | Validate UK imports through the prepared tree schema. |
| 03 | `src/import.ts` | Changed | 11 | 8 | Apply the observation-year and preparation rules to the common import path. |
| 03 | `src/verified-asset.test.ts` | Changed | 20 | 3 | Test the oversized verified asset cache policy. |
| 03 | `tests/catalogue-quality.test.ts` | Changed | 2 | 9 | Apply shared observation rules in catalogue checks. |
| 03 | `tests/import-expansion.test.ts` | Changed | 61 | 1 | Cover invalid source observation dates in import fixtures. |
| 03 | `tests/prepare.test.ts` | Changed | 18 | 1 | Test acquisition cutoff and preparation behaviour. |
| 03 | `tests/repo-invariants.test.ts` | New | 90 | 0 | Test repository invariants against active configuration and source layout. |
| 04 | `docs/README.md` | Changed | 16 | 17 | Link the map and imagery evaluation from documentation. |
| 04 | `docs/map-imagery-evaluation.md` | New | 171 | 0 | Compare Leaflet, MapLibre and progressive street imagery options. |
| 05 | `scripts/civic/__init__.py` | New | 141 | 0 | Recover shared download checks, source hashes and GeoJSON staging. |
| 05 | `scripts/civic/montreal.py` | New | 167 | 0 | Recover the Montréal adapter and its location masking rules. |
| 06 | `scripts/osm-samples/README.md` | New | 31 | 0 | Explain sample limits, licence, acquisition and ledger format. |
| 06 | `scripts/osm-samples/receipts.py` | New | 57 | 0 | Export staged review receipts with reconciliation checks. |
| 06 | `scripts/osm-samples/test_receipts.py` | New | 69 | 0 | Test counts, missing windows, duplicates and repeat writes with synthetic input. |
| 07 | `docs/city-picker.md` | New | 93 | 0 | Record the picker design proposal and evaluation protocol. |
| 08 | `tools/canopy-recovery/README.md` | New | 20 | 0 | Explain the runnable examples, omissions and assumptions. |
| 08 | `tools/canopy-recovery/check.mjs` | New | 140 | 0 | Run synthetic directory, concurrency, pagination and timing assertions. |
| 08 | `tools/canopy-recovery/directory.mjs` | New | 101 | 0 | Reconstruct local alias matching, qualification and country browsing. |
| 08 | `tools/canopy-recovery/latency.mjs` | New | 43 | 0 | Compute nearest-rank distributions and matched p99 differences. |
| 08 | `tools/canopy-recovery/places.mjs` | New | 41 | 0 | Decode compact rows and validate active or archived routing. |
| 08 | `tools/canopy-recovery/requests.mjs` | New | 83 | 0 | Guard against late responses, share outstanding work and group ordinal reads. |
| 09 | `docs/canopy/CHINA-REQUEST.md` | New | 68 | 0 | Provide a Chinese application template and English reference. |
| 09 | `docs/canopy/README.md` | New | 34 | 0 | Explain coverage labels, permission review and accessible selection. |
| 09 | `docs/canopy/RECONSTRUCT.md` | New | 97 | 0 | Pin Git objects and document how to verify the public base. |
| 10 | `docs/recovery/RELEASES.tsv` | New | 62 | 0 | Record 61 public release identities, counts and hashes. |
| 10 | `docs/recovery/public-releases.md` | New | 100 | 0 | Provide the public publication index, archive checks and restore procedure. |

## Binary deliveries

The two optional download packages stay on separate branches. Neither is required to build the public source tree. No GitHub workflow, secret or database dump is included.

- [tree-atlas-public-recovery.zip](https://raw.githubusercontent.com/dvkam/tree-atlas/2401fd45da0348737b5f0fc45f61825def0816fd/tree-atlas-public-recovery.zip) — 560,949 bytes, Git blob b410089e6f9222eac2b7a2568557098f8d840087. Includes 48 original files with the licence and normalizer plus helper instructions and file verification.
- [tree-atlas-public-data-register.zip](https://raw.githubusercontent.com/dvkam/tree-atlas/e3c443186bad73cf6e2997a5dfd057d2ec3ea9a6/tree-atlas-public-data-register.zip) — 386,831 bytes, Git blob 46e3caca9c7807e6e402fbe5ca1dce100e935437. Includes the public registry and source evidence. The 48 paths in the patch set replace the unchanged licence and normalizer in the source ZIP's file list with two additional registry documents.
