# Apply the public Tree Atlas recovery locally

This set reproduces the **48 text file changes** in [dvkam/canopy-public-combined](https://github.com/dvkam/tree-atlas/tree/dvkam/canopy-public-combined) against main at the pinned baseline. There are 26 modifications and 22 new files. It contains four earlier reviews and the independently recovered documentation, adapters, examples, tests and public ledger. It cannot supply any unpublished local commits, full database or later catalogue.

| Object | Expected Git ID |
| --- | --- |
| Starting commit | `bc97fffe4fa13ee0d294e553830cd0ebe14a5204` |
| After patches 01–04 | Tree `d74d24a7c492fb7b27f302779999235cbe11127c` |
| After patches 01–10 | Tree `f516e8a9a68a1ecfd3b1f3a02177f7aa3be0d568` |
| Same content on GitHub | Commit `dd9c2a1723f2eaacf61011e8bee830d24f40af46` |

## Option 1 · Fetch the exact combined commit

Use this route if GitHub is available. Run from your existing clone. It creates a separate worktree and a new local branch. If the branch or destination already exists, choose another unused name. Keep the existing checkout intact.

```sh
(
  set -eu
  git fetch --no-tags https://github.com/dvkam/tree-atlas.git refs/heads/dvkam/canopy-public-combined
  test "$(git rev-parse FETCH_HEAD)" = dd9c2a1723f2eaacf61011e8bee830d24f40af46
  test "$(git rev-parse 'FETCH_HEAD^{tree}')" = f516e8a9a68a1ecfd3b1f3a02177f7aa3be0d568
  git worktree add -b recover/canopy-public ../tree-atlas-public FETCH_HEAD
  git -C ../tree-atlas-public diff --stat bc97fffe4fa13ee0d294e553830cd0ebe14a5204 HEAD
)
```

Generate your own canonical Git patch, including full Git blob IDs, from that local branch with the following command.

```sh
git diff --binary --full-index bc97fffe4fa13ee0d294e553830cd0ebe14a5204 dd9c2a1723f2eaacf61011e8bee830d24f40af46 > "$HOME/tree-atlas-public.diff"
```

## Option 2 · Apply the included patches without a network connection

Only the pinned original base is needed. Skip this section if you fetched the combined commit above. Run inside the extracted ZIP folder and edit the first repository path if needed. The scripts leave changes staged for review. They do not commit, push or change main.

```sh
(
  set -eu
  repo="$HOME/tree-atlas"
  kit="$PWD"
  dest="$HOME/tree-atlas-patches"
  base=bc97fffe4fa13ee0d294e553830cd0ebe14a5204
  git -C "$repo" cat-file -e "$base^{commit}"
  test ! -e "$dest"
  git -C "$repo" worktree add -b recover/canopy-patches "$dest" "$base"
  cd "$dest"
  for patch in "$kit"/patches/0[1-4]-*.patch; do
    git apply --check --index "$patch"
    git apply --index "$patch"
  done
  test "$(git write-tree)" = d74d24a7c492fb7b27f302779999235cbe11127c
  for patch in "$kit"/patches/0[5-9]-*.patch "$kit"/patches/10-*.patch; do
    git apply --check --index "$patch"
    git apply --index "$patch"
  done
  test "$(git write-tree)" = f516e8a9a68a1ecfd3b1f3a02177f7aa3be0d568
  git diff --cached --stat
)
```

Stop on any mismatch. Review the base, file modes, line endings and Git attributes before trying again. Use a fresh checkout for a repeat. After verification and review, to create a local commit under your own GitHub identity, run inside the new patches worktree.

```sh
git -c user.name=dvkam -c user.email=82422481+dvkam@users.noreply.github.com commit -m "Restore the reviewed public Tree Atlas source and recovery tools"
```

## Verification and release

- See FILE-CHANGES.md for the purpose of each path, OBJECTS.tsv for old and new blob IDs and PUBLIC-REFS.tsv for the public inputs. Patches were constructed from entire before and after files. A separate parser replayed 153 hunks and compared all 48 outputs byte for byte with GitHub. All 48 combined commit outputs were independently fetched and verified. This is a content-equivalent diff. It does not preserve the original authorship or hunk choices when applied as one new local commit.
- Native git apply, the full production build and PostgreSQL/browser regression suites still need to run in a usable environment. In the recovered tree see docs/canopy/RECONSTRUCT.md and tools/canopy-recovery/README.md. Run the new examples, the application checks and the backend differential tests. Do not infer a hosted CI pass from the object verification.
- Keep download ZIPs and this delivery on separate branches. If you also need the exact two binary delivery diffs, fetch the two delivery heads into your clone and run git diff --binary --full-index against the baseline. The files are linked in FILE-CHANGES.md. Avoid using the public baseline to roll back a larger served catalogue.
