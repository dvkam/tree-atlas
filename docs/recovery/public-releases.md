# Tree Atlas · Public release recovery register

The pinned [baseline revision](https://github.com/dvkam/tree-atlas/tree/bc97fffe4fa13ee0d294e553830cd0ebe14a5204) contains **44 active inventories and 17 historical snapshots**. Its 7,613,318 active records include 7,613,045 mapped entries. Historical versions have 3,433,458 additional rows. The total of 11,046,776 counts rows across time. The same tree may appear repeatedly.

Use the **[full GitHub archive](https://codeload.github.com/dvkam/tree-atlas/zip/bc97fffe4fa13ee0d294e553830cd0ebe14a5204)** or a full clone for the original public records and assets. The small register ZIP contains metadata, source documentation, licences, counts and file identifiers. The full baseline includes the binary shards, data provenance and static application. It predates the subsequent world expansion.

## Recover the original publication

Run these commands from the register ZIP's extracted directory. The first verification checks only the register and files supplied here. The last step compares the full baseline's data against the registry, content pins and declared counts. It requires a full download. Use Git and Python 3.11 or later.

```sh
(
  set -eu
  python3 verify-data.py
  git clone --no-checkout https://github.com/dvkam/tree-atlas.git tree-atlas-baseline
  git -C tree-atlas-baseline switch --detach bc97fffe4fa13ee0d294e553830cd0ebe14a5204
  python3 verify-data.py tree-atlas-baseline
)
```

The register comes from direct reads of manifest.json, 61 dataset.json files and their 61 release descriptors at the pinned revision. For version 1 the count is the length of the embedded trees array. For versions 2 and 3 the index count and sum of all detail shard counts equal the declared record count. There are 21,579 referenced detail shards. The Python verifier is a new recovery aid. It has not been run against the full file set. Its hash checks do not replace importer validation of row identity or browser testing of saved links.

## What to keep

- RELEASES.tsv includes the catalogue and descriptor Git blob identifiers and the descriptor SHA-256. A blank locatedCountIfDeclared means the older entry omitted that field.
- GIT-BLOBS.tsv records original Git object identifiers for the included snapshot files. The snapshot directory mirrors their repository paths. Keep the licence, NOTICE and publisher documentation together. Linked paths outside this subset resolve in the full repository.
- Keep historical descriptors and their referenced files even when a new release is active. Eight earlier browser cases were not the entire archive. Discover all historical directories as in the [archive test](https://github.com/dvkam/tree-atlas/blob/70b43dfd7b104859250a83f09021d4e2808c8d3c/tests/browser/archives.spec.ts).
- Build a new database from a matching checkout and compare the importer results and API responses to the original snapshot. Three version-one histories predate the normal identity check. Inspect them separately before accepting the importer's legacy option.
- Only restore the baseline into its own directory. Do not copy its manifest over a newer deployment. That can hide cities and break saved links even if their files survive.

## Active on the pinned main revision

| Inventory | Registry | Rows | Descriptor version | Release |
| --- | --- | ---: | ---: | --- |
| Vienna | vienna | 233,102 | 2 | [vienna-2925984ab1dd6276](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/vienna-2925984ab1dd6276/dataset.json) |
| Geneva | geneva | 240,827 | 3 | [geneva-663e5b8b85115d98](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/geneva-663e5b8b85115d98/dataset.json) |
| Porto | porto | 71,634 | 2 | [porto-6be0471b6c303ac2](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/porto-6be0471b6c303ac2/dataset.json) |
| Amsterdam | amsterdam | 326,518 | 2 | [amsterdam-4385e89d7cd9ab11](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/amsterdam-4385e89d7cd9ab11/dataset.json) |
| Hamburg | hamburg | 229,876 | 2 | [hamburg-1f7ef54a6439fefb](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/hamburg-1f7ef54a6439fefb/dataset.json) |
| Zürich | zurich | 81,142 | 2 | [zurich-d13ddfe9777cc198](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/zurich-d13ddfe9777cc198/dataset.json) |
| Camden | camden | 28,128 | 2 | [camden-d53cf4a979a41bd9](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/camden-d53cf4a979a41bd9/dataset.json) |
| London | london | 1,111,784 | 3 | [london-316fa121a19059da](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/london-316fa121a19059da/dataset.json) |
| Edinburgh | edinburgh | 50,400 | 2 | [edinburgh-b920f1d895a04bc5](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/edinburgh-b920f1d895a04bc5/dataset.json) |
| Belfast | belfast | 56,521 | 3 | [belfast-50cd2dbb7797f8b5](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/belfast-50cd2dbb7797f8b5/dataset.json) |
| Basel-Stadt | basel | 32,435 | 3 | [basel-1a1c54215dc317c6](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/basel-1a1c54215dc317c6/dataset.json) |
| Bologna | bologna | 87,285 | 3 | [bologna-5dc92bf5233c95ac](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/bologna-5dc92bf5233c95ac/dataset.json) |
| Strasbourg | strasbourg | 83,399 | 3 | [strasbourg-2bca6a7cf5380727](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/strasbourg-2bca6a7cf5380727/dataset.json) |
| Bordeaux Métropole | bordeaux | 84,718 | 3 | [bordeaux-e67ded524023a45c](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/bordeaux-e67ded524023a45c/dataset.json) |
| Rennes | rennes | 192,000 | 3 | [rennes-a80321e4cfab58e2](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/rennes-a80321e4cfab58e2/dataset.json) |
| Cascais | cascais | 37,944 | 3 | [cascais-3862d056075d460e](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/cascais-3862d056075d460e/dataset.json) |
| Toulouse | toulouse | 124,214 | 3 | [toulouse-274c431bab064d0b](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/toulouse-274c431bab064d0b/dataset.json) |
| Montpellier | montpellier | 60,882 | 3 | [montpellier-2c22345854081d69](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/montpellier-2c22345854081d69/dataset.json) |
| Bern | bern | 23,984 | 3 | [bern-c3e05d85f1483695](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/bern-c3e05d85f1483695/dataset.json) |
| Valencia | valencia | 157,649 | 3 | [valencia-03ff89a4e5877bc5](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/valencia-03ff89a4e5877bc5/dataset.json) |
| Barcelona | barcelona | 222,476 | 3 | [barcelona-827f75c8127a8478](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/barcelona-827f75c8127a8478/dataset.json) |
| Lyon Métropole | lyon | 112,425 | 3 | [lyon-8319810b2dca26ba](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/lyon-8319810b2dca26ba/dataset.json) |
| Lisbon | lisbon | 80,957 | 3 | [lisbon-98fd8de08edbd175](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/lisbon-98fd8de08edbd175/dataset.json) |
| Turin | turin | 105,476 | 3 | [turin-5d51413a6cacbca1](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/turin-5d51413a6cacbca1/dataset.json) |
| Madrid | madrid | 799,110 | 3 | [madrid-a6c3adb89d4d037e](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/madrid-a6c3adb89d4d037e/dataset.json) |
| Paris | paris | 220,112 | 3 | [paris-13cda4e16741ed2f](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/paris-13cda4e16741ed2f/dataset.json) |
| Florence | florence | 82,269 | 3 | [florence-47ebe6da106bc6ce](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/florence-47ebe6da106bc6ce/dataset.json) |
| Milan | milan | 247,779 | 3 | [milan-6af52df30bb51e47](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/milan-6af52df30bb51e47/dataset.json) |
| Liège | liege | 28,473 | 3 | [liege-3248e2d5896ad1db](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/liege-3248e2d5896ad1db/dataset.json) |
| Eindhoven | eindhoven | 128,034 | 3 | [eindhoven-4d5c74beb56bedb3](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/eindhoven-4d5c74beb56bedb3/dataset.json) |
| Arnhem | arnhem | 47,423 | 3 | [arnhem-8c88ace1a83bb94d](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/arnhem-8c88ace1a83bb94d/dataset.json) |
| Leipzig | leipzig | 187,989 | 3 | [leipzig-cb8ac9aa628ea1e7](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/leipzig-cb8ac9aa628ea1e7/dataset.json) |
| Berlin | berlin | 962,545 | 3 | [berlin-941581530feccafb](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/berlin-941581530feccafb/dataset.json) |
| Rostock | rostock | 70,590 | 3 | [rostock-f0e060805c21535a](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/rostock-f0e060805c21535a/dataset.json) |
| Luxembourg remarkable trees | luxembourgnational | 238 | 3 | [luxembourgnational-bb25f2eb9611f7ab](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/luxembourgnational-bb25f2eb9611f7ab/dataset.json) |
| Nantes | nantes | 124,583 | 3 | [nantes-291e4746892a17f3](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/nantes-291e4746892a17f3/dataset.json) |
| Ghent | ghent | 68,240 | 3 | [ghent-05f2236164f3f745](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/ghent-05f2236164f3f745/dataset.json) |
| Delft | delft | 36,763 | 3 | [delft-c4d2485981bc345f](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/delft-c4d2485981bc345f/dataset.json) |
| Utrecht | utrecht | 162,653 | 3 | [utrecht-cf0b5e7e62814f02](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/utrecht-cf0b5e7e62814f02/dataset.json) |
| Cologne | cologne | 108,071 | 3 | [cologne-1568b96b8b8b7b00](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/cologne-1568b96b8b8b7b00/dataset.json) |
| Antwerp | antwerp | 135,017 | 3 | [antwerp-731afa9f745f2fc7](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/antwerp-731afa9f745f2fc7/dataset.json) |
| Rotterdam | rotterdam | 199,295 | 3 | [rotterdam-6a039527b63a309c](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/rotterdam-6a039527b63a309c/dataset.json) |
| Brussels remarkable trees | brussels | 4,789 | 3 | [brussels-b79c097eeb2858a8](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/brussels-b79c097eeb2858a8/dataset.json) |
| Frankfurt | frankfurt | 163,569 | 3 | [frankfurt-101a04e5457168ec](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/frankfurt-101a04e5457168ec/dataset.json) |

## Historical, retained for saved links

| Inventory | Registry | Rows | Descriptor version | Release |
| --- | --- | ---: | ---: | --- |
| Geneva | geneva | 240,827 | 2 | [geneva-a3456b2d943dc57d](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/geneva-a3456b2d943dc57d/dataset.json) |
| Belfast | belfast | 56,521 | 2 | [belfast-6002ead22edbb8db](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/belfast-6002ead22edbb8db/dataset.json) |
| Bordeaux Métropole | bordeaux | 84,718 | 3 | [bordeaux-081ecf92c51d9738](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/bordeaux-081ecf92c51d9738/dataset.json) |
| Rotterdam | rotterdam | 199,558 | 3 | [rotterdam-c7e7373fa32c6b81](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/rotterdam-c7e7373fa32c6b81/dataset.json) |
| London | london | 1,111,784 | 2 | [london-86ff32ebf1c1ca1f](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/london-86ff32ebf1c1ca1f/dataset.json) |
| Vienna | vienna | 233,102 | 2 | [vienna-48cade6b5cfba9ce](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/vienna-48cade6b5cfba9ce/dataset.json) |
| Geneva | geneva | 240,827 | 2 | [geneva-0e78b7755592354c](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/geneva-0e78b7755592354c/dataset.json) |
| Porto | porto | 71,634 | 2 | [porto-cf3a80e876ac8824](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/porto-cf3a80e876ac8824/dataset.json) |
| Vienna | vienna | 233,102 | 2 | [vienna-c490f766666cec1f](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/vienna-c490f766666cec1f/dataset.json) |
| Geneva | geneva | 240,827 | 2 | [geneva-2fa84782d851f6e7](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/geneva-2fa84782d851f6e7/dataset.json) |
| Porto | porto | 71,634 | 2 | [porto-79f29c963812b6f6](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/porto-79f29c963812b6f6/dataset.json) |
| Amsterdam | amsterdam | 326,518 | 2 | [amsterdam-efcd0dfbc18ae394](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/amsterdam-efcd0dfbc18ae394/dataset.json) |
| Hamburg | hamburg | 229,876 | 2 | [hamburg-0aed29769c6162c9](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/hamburg-0aed29769c6162c9/dataset.json) |
| Zürich | zurich | 81,142 | 2 | [zurich-6c7f8697835d1982](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/zurich-6c7f8697835d1982/dataset.json) |
| Vienna | vienna | 4,375 | 1 | [vienna-e4fc6f34cf3af532](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/vienna-e4fc6f34cf3af532/dataset.json) |
| Geneva | geneva | 4,685 | 1 | [geneva-d4250459b8e3aba6](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/geneva-d4250459b8e3aba6/dataset.json) |
| Porto | porto | 2,328 | 1 | [porto-ac49bc8ef867a843](https://github.com/dvkam/tree-atlas/blob/bc97fffe4fa13ee0d294e553830cd0ebe14a5204/public/data/releases/porto-ac49bc8ef867a843/dataset.json) |
