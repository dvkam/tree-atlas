# Issue status

Reviewed against [main at bc97fffe4](https://github.com/dvkam/tree-atlas/commit/bc97fffe4fa13ee0d294e553830cd0ebe14a5204) on 26 December 2026. PRs #25–#29 have merged. The [release gates](release-criteria.md) apply to the static site. The [issue tracker](https://github.com/dvkam/tree-atlas/issues) owns issue state.

## Static release

- **#2 and #3** need physical Android and iOS baselines, VoiceOver and TalkBack walkthroughs, and confirmation of the proposed thresholds. Record the [device evidence](verification.md#physical-devices).
- **#9** has recovery and location-race coverage on main. The [archive suite](../tests/browser/archives.spec.ts) adds the remaining saved-link sweep on this branch.
- **#13** has a refresh procedure and a failed-write test. The [rollback drill](verification.md#rollback-rehearsal) rejected the older catalogue. Verify a compatible target and required status checks before release.

## Completed public-site work

- **#5** separates search from the map. **#18** lists exact groups and tests wrapping, polar bounds and overlapping markers.
- **#6** repairs Rotterdam names. **#8** opens Belfast on the city and keeps distant records discoverable. Both passed the [live release check](verification.md#live-release-check).
- **#7** covers Bordeaux status and Geneva observation dates. Coverage cards flag 97 measurements across nine current inventories. Publisher confirmation remains open.
- **#17** explains actual searchable fields. Address lookup remains optional.

## Later work

- **#4** needs explicit state ownership and smaller explorer components. **#13** has a coverage card for each release. Scheduled refresh and change reporting remain open.
- **#11 and #16** need target-host query timings, storage sizing, a separate-host restore and operating costs for the [Rust and PostgreSQL service](../backend/README.md). The static frontend makes no API calls.
- **#14 and #15** require distribution-specific access, terms and coverage checks. See the [source register](source-apis/index.md) and [survey](source-research.md).
- **#10 and #12** concern the four-inventory Carbon pilot in draft #1. Pilot-specific acceptance cases in #3, #5, #9 and #18 remain separate from the public checks.
