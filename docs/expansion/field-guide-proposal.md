# A field guide for Tree Atlas

**Design proposal · separate branch · 93 inventories.** Start by asking which inventory is open, where to search, and how to get back to the same record tomorrow. A city name alone is ambiguous for a heritage register, a roads programme, a volunteer sample or a county.

## What changes

The masthead uses a tree-ring mark. The open place appears as the title on a plum panel with a hand-drawn ginkgo motif in gold. Both the country and title are the existing native selectors. The leaf is part of the site's identity. It makes no claim about which species is present. The ink and paper colours continue into list rows and map counts. The small vector, local typefaces and existing Leaflet layer need no font service, tracking or new tile provider.

On desktop, the map stays in place while the left column scrolls. On phones the place, search and location controls precede the map. A search still moves focus to the results on touch devices. Keyboard order follows the document flow. The unfiltered inventory size sits with the place, and the number under the map or search follows the query. A saved release keeps its own notices, IDs and data. A record without a reliable position stays accessible from the list.

The unfiltered London search field on the old 390 × 844 phone capture touched the bottom of the first screen. In the new 320 px check it occupied y = 240–289. At 390 px with forced colours it occupied y = 247–296. In the enlarged 320 px stress case it ended at y = 412. A long label can consume another line. No name is clipped to fit a fixed-height panel.

The map uses a muted basemap to reduce competition with the inventory. Round markers with fewer than 1,000 records have light centres, 1,000–9,999 use plum, and 10,000 or more use gold. The text is still a compact rounded count, so adjacent values can look identical around a threshold. The accessible name retains the exact count. Size and colour are secondary cues. The same 44 px hit area stays in place for small marks. A square group opens a list of inseparable records. Test whether readers mistake gold for selection before promoting the proposal.

## Why these controls

| Evidence                                                                                                                                                                                                     | Decision and limitation                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [GOV.UK select guidance](https://design-system.service.gov.uk/components/select/) and [USWDS combo box guidance](https://designsystem.digital.gov/components/combo-box/)                                     | Long menus and custom comboboxes both create usability risks. Keep country then inventory for browsing. Typing in the existing search field remains a second path. A user study should measure whether people discover city shortcuts. |
| [W3C reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) and [target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)                                                | Let text wrap, check a 320 CSS px viewport and retain the atlas's 44 px target checks. Keep readable text outside the two-dimensional map.                                                                                             |
| [Leaflet accessibility](https://leafletjs.com/examples/accessibility/) and [OSM attribution](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines)                                                  | Keep keyboard activation, live attribution and a matching searchable list. Separate the action strip from attribution on phones.                                                                                                       |
| [Motion from interactions](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html) and [Emil Kowalski’s mobile and UI stress-testing guidance](https://github.com/emilkowalski/skills) | Keep motion optional, preserve native inputs, test narrow screens, large text, forced colours and long names in the running app.                                                                                                       |

## When the catalogue grows

Use the same entry points for a larger catalogue. Keep original script, publisher scope and local identifiers at import. Use explicit aliases for alternate names and transliteration. For two coverage areas sharing a place, show the publisher's scope and record count before switching. County community labels select exact source categories. A rectangular extent or a search hit cannot establish municipal boundaries.

A next experiment would compare the current country picker with a searchable location index for a 500-entry fixture. Show a short local list of recent inventories only with a clear device-storage choice. Use the same interaction controller for any new command and test deep links, Back, late replies and an empty index before considering it. No such history storage or ranking change ships here.

## What was checked

The design is a working branch. It preserves the interaction API and adds no new control that requires a separate pointer-only action. Seven existing visual checks passed after naming the two added type sizes and keeping search help in flow. Forty browser scenarios exercised London, Bogotá, Los Angeles County, Dún Laoghaire–Rathdown, Seoul, San José de Mayo, Repentigny and Hachiōji. They covered 320, 390, 768 and 1,366 CSS pixels and an enlarged 320 px case. Six axe runs at 320 and 1,366 px found no violations in the selected WCAG A/AA rule sets. This is a technical review in Chromium. It does not certify screen-reader operation or performance on a real phone.

## Decision before merging

Ask people using a phone, keyboard and screen reader to find a city by local spelling, distinguish an incomplete survey from complete coverage, search within a community, select a cluster, open an unlocated record, and recover a previous version with Back. Record completion, incorrect jurisdiction choices, focus losses, abandonment, and time to the first correct record. Compare the same tasks against the standard branch in counterbalanced order. Run VoiceOver with Safari and TalkBack with Chrome. Review the additional application bytes and actual mobile timings. Keep this proposal separate until those checks support the change.
