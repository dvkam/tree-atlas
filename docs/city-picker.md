# Choosing a tree inventory at world scale

## Recommendation

Keep two ways in. Type a known city in **Find a tree or place**, or choose **Country** and then **Inventory location**. A country or territory filters the list. Only an explicit inventory choice changes the map and clears the previous search. This distinction matters even with a single result. Someone exploring another country may still need the old map.

On a test list of 745 places, 165 of the 244 country and territory labels had a single place. China had 111 and India had 85. Alphabetical browsing alone asks visitors to do a lot of scrolling in these two groups. Conversely, 212 groups had at most three choices, so a short country search could usually show the entire group without an extra step.

An exact country search offers **Browse** if any member of that group is missing from the first three city shortcuts. It focuses the native inventory selector. The number in that option is the group size. The count of _matching_ inventories can differ. For example, “France” can also match Fort-de-France in Martinique. Neither the number nor the country shortcut promises coverage beyond the catalogue.

## Comparison

| Approach                                                  | What works                                                                   | What breaks down at this scale                                                                                                                                            |
| --------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One native menu grouped by country                        | Simple interaction and familiar device controls                              | A long menu with hundreds of options is difficult to scan. A city’s country must be known to find its group. Native type-ahead for alternative scripts varies.            |
| Search alone                                              | Fast when the visitor knows how to spell a name                              | A short list can hide namesakes. The visitor needs a way to discover available areas without guessing a spelling. Custom comboboxes also have screen-reader support gaps. |
| A second city search or modal with a virtual list         | Could show every partial match and group large result sets                   | Another input would compete with tree search. Windowing the list requires careful focus and accessibility management, including when a highlighted row leaves the DOM.    |
| Shared search plus native country and inventory selectors | Local aliases, a short keyboard path, full browsing and explicit map changes | A country can still have a long platform menu. Partial matches across countries show only three cities. Type more letters or include a country to narrow them.            |

This is a design recommendation backed by source review and automated checks. A comparative usability study would be needed to establish which pattern visitors prefer. A useful next test would ask people to open a known city, find an unfamiliar place by country and return to a filtered tree query on a real phone. Record successful choices, wrong map changes, time to completion and whether the person noticed the sample label.

## What informed the changes

- The [W3C listbox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/) uses country and city as its specific example of when to separate lists. Repeating the same country before every city slows spoken navigation. The city or inventory leads each option. The country follows in the global suggestions.
- [GOV.UK’s select guidance](https://design-system.service.gov.uk/components/select/) reports difficulty using selects. The [US Web Design System](https://designsystem.digital.gov/components/combo-box/) recommends filtering long lists and describes assistive-technology issues found when testing its custom combo box. The two paths allow browsing without typing and typing without scanning a long list.
- The [W3C editable combobox example](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-autocomplete-list/) and [GOV.UK’s open-source accessible autocomplete](https://github.com/alphagov/accessible-autocomplete#readme) support manual selection, clear instructions and unambiguous active choices. With a mixed tree and place search, automatic selection could change cities when the visitor meant to search a street. Pressing Enter without a highlight searches the selected inventory. The arrows move the highlight. Escape closes the list, and Tab leaves the field.
- [React Aria’s implementation account](https://react-spectrum.adobe.com/blog/building-a-combobox.html) describes onscreen keyboards changing the visible viewport, loss of screen-reader announcements when a caret moves with an active option, and navigation problems when the list is far from the field in the DOM. Keep the list beside the input, adapt it to the visual viewport, reveal the active option when the popup resizes, and clear the active descendant on Left, Right, Home or End. [MDN’s IME guidance](https://developer.mozilla.org/en-US/docs/Web/API/Element/keydown_event) explains the existing composition and key-code guards.
- [Nominatim’s search manual](https://nominatim.org/release-docs/latest/api/Search/) documents a familiar place-search convention. A name and country can be typed in either order, with or without a comma. Matching here runs locally against the catalogue. It sends no requests to a geocoder. [UN M49](https://unstats.un.org/unsd/methodology/m49/) and the [Unicode CLDR territory charts](https://unicode.org/cldr/charts/latest/by_type/index.html) illustrate why familiar display names can differ from formal statistical labels. Search terms such as “Viet Nam”, “Ivory Coast” and “DRC” resolve to the actual published labels.
- [W3C direction guidance](https://www.w3.org/International/questions/qa-html-dir) and [inline isolation](https://www.w3.org/International/articles/inline-bidi-markup/) inform automatic input direction and the use of `bdi` around mixed-script labels. An Arabic query can be edited right-to-left while the surrounding English layout stays left-to-right.
- Emil Kowalski’s public [design engineering](https://aiforui.dev/skills/emil-design-eng), [mobile](https://aiforui.dev/skills/mobile-native) and [stress testing](https://aiforui.dev/skills/break-ui) notes informed the review of repeated motion, touch controls and extreme names. Preserve the existing short reveal anchored to the field, instant highlighting, reduced-motion mode and 16 px input text. Keep the picker legible with the longest place and territory names.
- [Material UI’s virtualization example](https://mui.com/material-ui/react-autocomplete/#virtualization) demonstrates a much longer list of 10,000 options. Here the shared popup renders at most three cities, one country, eight record suggestions and raw submission. Grouped native menus cover the rest. We found no need for a new virtual-list dependency.

## Contract for humans and automation

The [directory](../src/city-directory.ts) uses published entries. It never makes a target city selectable from an alias alone. Imported aliases and local spellings help navigation. They do not change a release name, data ID, query URL, tree matching rules or results. The visible coverage qualifier stays on the option even if the alias is what matched. “Xi’an”, “Xian” and “西安” can find the same city when that inventory and spelling are available. “Hyderabad, Pakistan” and “India Hyderabad” distinguish namesakes. Entering “ma” does not return every inventory labeled “mapped sample”.

The same suggestions appear in `window.treeAtlas.getState().search.choices` and the listbox. A country choice includes its exact label, count and stable `country:` key. The following example makes no map change. It works when the catalogue has a split picker and the query yields a **Browse** option.

```js
const api = window.treeAtlas;
const { state } = await api.actions.setSearchDraft("China");
const group = state.search.choices.find((choice) => choice.kind === "country");
if (group) {
  const result = await api.actions.chooseSearchOption({ kind: "country", country: group.country });
  if (!result.ok) throw Error(result.message);
  console.log(result.state.countryBrowser.choices);
}
```

A stale country suggestion fails with `not_found`. Use `actions.browseCountry(name)` directly with a value from `countryBrowser.countries` to open a group independently of the search field. Use `actions.selectCity(id)` to commit a selection. Where the small-catalogue layout has no country selector, direct selection and city shortcuts still work. [Atlas controls](ui-components.md#finding-an-inventory) covers the related-area buttons and history.

## Evaluation

### Test data

The stress test used one label per place in the 745-target research roster. It reused 44 current public catalogue labels and assigned a test-only “(mapped sample)” suffix to the other names. It included 314 alternate spellings across 259 places. The fixture ran outside the application. These counts describe the experiment only. Actual coverage depends on the release catalogue. No sample tree records were invented or fetched.

Using the same input rows, the experiment compared the picker at `534d89154` with the revised picker. The baseline ignored supplied alias arrays and still had its original hand-written aliases. The revised picker reads both. The result measures the benefit of supplying and indexing those names. It says nothing about translations missing from the list.

| Query set                                                 |  Baseline |   Revised |
| --------------------------------------------------------- | --------: | --------: |
| Exact city name, intended inventory in first three        | 745 / 745 | 745 / 745 |
| Exact city name, intended inventory first                 | 740 / 745 | 741 / 745 |
| City then country, intended inventory first               | 743 / 745 | 745 / 745 |
| Country then city, intended inventory first               | 743 / 745 | 745 / 745 |
| Alternate spelling, intended inventory first              |  36 / 314 | 314 / 314 |
| Alternate spelling then country, intended inventory first |  35 / 314 | 314 / 314 |

The four remaining first-place ambiguities are real namesakes. The test list contains two places each called Georgetown, Hyderabad, Kingston and Valencia. Adding the country resolved each. A query for “Hangzhou, China” now ranks Hangzhou ahead of Changzhou. “Taipei, Taiwan” ranks Taipei ahead of New Taipei City. The number of matches for “map” fell from 703 to one, Maputo, because the coverage note no longer counts as part of a city name. Searching “DRC” returned six places. “Republic of the Congo” returned the two intended places without including the six in the Democratic Republic of the Congo.

### Response time

The isolated production builds used the prototype picker, search and interaction controller with the same test catalogue and a null record-suggestion client. One Node 26.15.0 run timed 32 directory builds and 2,980 in-memory lookups per version. Four passes over the roster cycled through the name, name with country, first two characters, last supplied spelling, country and a missing term. Median lookup rose from 0.11 to 0.18 ms. The revised 95th percentile was 0.41 ms. Directory construction cost 2.68 ms at the median and 3.98 ms at the 95th percentile. Retain the directory between renders. The isolated production JS and CSS grew by about 2.5 kB compressed with gzip. These timings preceded the final LA and Ísland ranking adjustments. The full-name and alias checks were repeated afterward.

The browser test ran 100 input changes per build and viewport in headless Chromium 160.0.8195.19. Each run repeated 20 queries five times, including Chinese, Japanese, Korean, Cyrillic and Arabic text. Times start at the input event. The first measure ends when the corresponding suggestions appear in the controller snapshot. The second ends after reading the popup bounds in the next animation-frame callback. Times are milliseconds, using nearest-rank percentiles.

| Viewport and measure                       | Baseline median / p95 | Revised median / p95 | Revised p99 / max |
| ------------------------------------------ | --------------------: | -------------------: | ----------------: |
| Desktop 1440 × 900, snapshot               |             0.5 / 1.5 |            0.6 / 1.9 |         3.4 / 8.7 |
| Desktop, next frame                        |           11.7 / 12.9 |          10.8 / 12.4 |       13.9 / 14.3 |
| Touch 320 × 568, 4× CPU slowdown, snapshot |             3.0 / 8.6 |           4.1 / 10.9 |      31.0 / 168.4 |
| Touch, next frame                          |            6.7 / 14.5 |           7.9 / 17.6 |      53.6 / 185.3 |

The richer search cost more at the mobile 95th percentile. One mobile input took 185.3 ms to the next frame, compared with a 29.3 ms baseline maximum. The run did not isolate the cause. The sample is small, browser scheduling affects frame timing, and the snapshot now updates during React’s layout phase. This is a local component test. It excludes network loads, record lookup, map drawing, real keyboards and actual presentation to the screen. It cannot establish field [Interaction to Next Paint](https://web.dev/articles/inp) or a guaranteed frame rate. Recheck on a physical low-end device during a city load.

### Access and regression checks

The test drove all 244 country changes and all 745 city choices through the same browser API at 320 CSS pixels. Every enabled inventory list matched the IDs and order in `countryBrowser.choices`. The largest group had 111 entries. No tested selection overflowed the page horizontally, and no measured control fell below 44 × 44 CSS pixels. The checks included the longest territory name, forced colours, Arabic input, Chinese search, a touch selection, and preserving the active map during country browsing.

Axe-core 4.14.1 reported no violations under its WCAG 2.0–2.2 A and AA tags in three isolated states. It could not determine the contrast of the help paragraph behind the open popup. The same paragraph passed when the popup closed. A separate calculation using computed colours gave a minimum of 5.17 to 1 for the visible popup text. Review [reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html), [enhanced target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html), [visible focus](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) and [predictable changes](https://www.w3.org/WAI/WCAG22/Understanding/on-input.html) when revising the controls. Automation cannot establish WCAG conformance or verify spoken output. Check VoiceOver with Safari, TalkBack with Chrome, NVDA with Firefox, magnification and IME candidate selection on real devices.

The [directory tests](../src/city-directory.test.ts) exercise ranking and namesakes independently of inventory availability. The [browser checks](../tests/browser/location-picker.spec.ts) cover keyboard and touch, automation, stale choices, pending country changes, history and wide labels. Run those alongside [search interactions](../tests/browser/search-interaction.spec.ts), [focus](../tests/browser/focus.spec.ts), [automation](../tests/browser/interaction-api.spec.ts) and the [visual checks](../tests/browser/visual-floor.spec.ts) on a production build. Keep the fixture separate from any release catalogue.

## Results with the expanded catalogue

The candidate has 766 inventories in 237 country and territory groups. Of those groups, 155 have one choice and 198 have at most three. China has 103 inventories and India has 71. These are counts of selectable sources, including limited studies. They cannot establish how many cities have an official register.

Pasting the complete label missed 14 inventories when the city began with the same word as the country. For example, stripping “Mexico” from the start of “Mexico City (nearby mapped sample), Mexico” changed the name. The matcher now checks the full label and strips a trailing country first. The London query also offers the borough separately below the London inventory.

Across all 766 displayed labels, all 766 appeared within the first three suggestions, and 764 were first. Adding the country put every inventory first. All 1,028 supplied alternative names found the expected inventory in the first three. Spelling collisions still require a clear country label. These are deterministic lookup checks, without measures of human task success.

Keep a short suggestion list and the keyboard-accessible country browser. Show the real coverage label and country with each choice. At enlarged font sizes the two location fields stack. For the next usability study, compare this with a searchable country sheet on an actual phone. Include people using a screen reader and people searching in local scripts. Ask them to find a namesake, identify the extent of the data and return to the last tree without losing their place. Count wrong-area selections, attempts, completion time and whether participants correctly understood the limits of a sample.
