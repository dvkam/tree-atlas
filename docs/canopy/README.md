# Reviewing new places in Tree Atlas

This branch holds reusable review guidance and a [bilingual request for municipal data in China](CHINA-REQUEST.md). It contains no tree records or application release.

## What counts as coverage?

A place in the picker should describe the records a visitor will actually find. A capital name, population threshold or match on coordinates identifies a research target. None of these proves citywide coverage.

| Source | Example label | Explain to the visitor |
| --- | --- | --- |
| Municipal inventory | Street trees · City | Managing agency, stated scope, inventory date and omissions such as private land |
| Regional agency | Parks · Regional authority | Jurisdiction and included parks, with city and region selectable independently |
| Research survey | Study sites · Survey year | Spatial extent, sampling method, repeat visits and the unit of observation |
| Community mapping | Mapped trees near [place] | Centre, search radius, attribution, snapshot date and that an empty area may be unmapped |

Keep the scope visible when searching, selecting, opening a shared link and viewing a record. Report mapped and total records separately. A study observation can describe a repeat visit to a tree. A nearby sample can cross a municipal boundary. Neither supports estimating the city's total tree population.

## Before publishing

1. Confirm the publisher, licence version, redistribution and archive permissions. Check each layer separately. If a term is unclear, record the question and hold the source outside public Git history.
2. Keep the source name and script. Add translated names as aliases. Record the coordinate reference system, axis order, conversion and known precision. Verify examples against the source map. Distinguish planting dates, observation dates and publication dates.
3. Reconcile source, rejected, duplicate, retained and mapped counts. Verify stable identifiers and explain each exclusion. Preserve records with unknown position when the source and schema allow it. Never fill gaps using a city centroid.
4. Stage the API catalogue, PostgreSQL records and matching immutable files together. Compare sample names, positions, units and IDs from the publisher through to the user interface. Reload saved links from both current and archived releases.
5. For a software rollback, keep compatible inventory IDs and archived releases addressable. An older catalogue can cause the client to reject a saved link before it requests the archived file. Test that case explicitly. A rights withdrawal needs a separate plan covering the public catalogue, API, files and caches.

## Finding places on a small screen

Keep one place search with a browsable country list. Match local scripts, aliases and qualified names. Show the country and jurisdiction beside ambiguous results. Selecting a country should narrow the choices without silently switching the map. A city and its county can share a name and have very different records.

Compare native controls with a searchable sheet for large groups. Test copy-pasted labels, namesakes, accent variants, local scripts, a borough and its parent city, an empty result and returning to a saved tree. Measure selection time, wrong-area rate, recovery and whether the visitor can describe the coverage correctly.

Repeat with keyboard, touch, VoiceOver and TalkBack. Test at 320 CSS pixels with enlarged text and an open software keyboard. Preserve visible focus, restore it on dismissal, announce changes to the result count and prevent a slow previous request from replacing the new choice. Use the same state transitions for human input and machine actions.

Useful references include [GOV.UK select guidance](https://design-system.service.gov.uk/components/select/), [WAI-ARIA combobox examples](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-autocomplete-list/), [USWDS combo box testing](https://designsystem.digital.gov/components/combo-box/) and [React Aria's mobile and assistive technology lessons](https://react-spectrum.adobe.com/blog/building-a-combobox.html).
