# Choosing a tree inventory at world scale

**Design proposal.** This branch contains research and a test plan. The picker prototype, automation changes and test data are outside this branch. Examples describe the proposed behaviour and make no claim about which cities have published inventories.

## Recommendation

Offer two ways in. Type a known city in **Find a tree or place**, or choose **Country** and then **Inventory location**. Changing country filters the available inventories. Only an explicit inventory choice changes the map and clears the previous search. This distinction matters even with a single result. Someone exploring another country may still need the old map.

Consider someone looking for Hangzhou in a catalogue of several hundred cities. If they know the name, they should be able to type “Hangzhou, China” or “中国杭州” and see the matching inventory first, ahead of Changzhou. If they only know the country, typing “China” should offer **Browse China** whenever the three visible shortcuts omit any Chinese inventories. Choosing that option should focus the full native inventory selector. The visitor can still search the old map until they choose a new inventory.

The count on **Browse** should give the size of the country group. The number of matching inventories can differ. For example, “France” could also match Fort-de-France in Martinique. Label each global shortcut with its country or territory so visitors can see the distinction.

## Alternatives

| Approach | What works | What breaks down at this scale |
| --- | --- | --- |
| One native menu grouped by country | Familiar platform controls | Hundreds of options are difficult to scan. The visitor needs to know the country to find its group. Native type-ahead for alternative scripts varies. |
| Search alone | Fast when the visitor knows a spelling | A short list can hide namesakes. The visitor needs a way to discover available areas without guessing a spelling. Custom comboboxes also have screen-reader support gaps. |
| A second city search or a dialog with a virtual list | Could show every partial match and group large result sets | Another input would compete with tree search. Rendering only visible rows requires careful focus management when a highlighted row leaves the page. |
| Shared search plus native country and inventory selectors | Local aliases, a short keyboard path, full browsing and explicit map changes | A country can still have a long platform menu. Partial matches across countries show only three cities. The visitor can type more letters or include a country to narrow them. |

The combined approach is the starting recommendation. A comparative usability study would be needed to establish which pattern visitors prefer. If people frequently fail to find places from partial names, test a full list of matching inventories against the proposed country shortcut.

## What informed the proposal

- The [W3C listbox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/) uses country and city as its specific example of when to separate lists. Repeating the same country before every city slows spoken navigation. Lead with the city or inventory name. Follow it with the country in global suggestions.
- [GOV.UK’s select guidance](https://design-system.service.gov.uk/components/select/) reports difficulty using selects. The [US Web Design System](https://designsystem.digital.gov/components/combo-box/) recommends filtering long lists and describes assistive-technology issues found when testing its custom combo box. The two paths allow browsing without typing and typing without scanning a long list.
- The [W3C editable combobox example](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-autocomplete-list/) and [GOV.UK’s open-source accessible autocomplete](https://github.com/alphagov/accessible-autocomplete#readme) support manual selection, clear instructions and unambiguous active choices. With a mixed tree and place search, automatic selection could change cities when the visitor meant to search a street.
- [React Aria’s implementation account](https://react-spectrum.adobe.com/blog/building-a-combobox.html) describes onscreen keyboards changing the visible viewport, loss of screen-reader announcements when a caret moves with an active option, and navigation problems when the list is far from the field in the document. Keep the list beside the input and adapt it to the visual viewport. [MDN’s IME guidance](https://developer.mozilla.org/en-US/docs/Web/API/Element/keydown_event) explains how to guard against premature keyboard selection during composition.
- [Nominatim’s search manual](https://nominatim.org/release-docs/latest/api/Search/) documents a familiar place-search convention. A name and country can be typed in either order, with or without a comma. The proposed search would match the catalogue locally, without sending queries to a geocoder. [UN M49](https://unstats.un.org/unsd/methodology/m49/) and the [Unicode CLDR territory charts](https://unicode.org/cldr/charts/latest/by_type/index.html) illustrate why familiar display names can differ from formal statistical labels.
- [W3C direction guidance](https://www.w3.org/International/questions/qa-html-dir) and [inline isolation](https://www.w3.org/International/articles/inline-bidi-markup/) inform automatic input direction and the use of `bdi` around mixed-script labels. An Arabic query can be edited right-to-left while the surrounding English layout stays left-to-right.
- Emil Kowalski’s public [design engineering](https://aiforui.dev/skills/emil-design-eng), [mobile](https://aiforui.dev/skills/mobile-native) and [stress testing](https://aiforui.dev/skills/break-ui) notes suggest reviewing repeated motion, touch controls and extreme names. Use a short reveal anchored to the field, instant highlighting, reduced-motion support and 16 px input text. Test the longest place and territory names.
- [Material UI’s virtualization example](https://mui.com/material-ui/react-autocomplete/#virtualization) demonstrates a much longer list of 10,000 options. The proposed popup would render at most three cities, one country, eight record suggestions and raw submission. Grouped native menus would cover the rest. Measure this simpler version before adding a virtual-list dependency.

## Proposed interaction contract

### Names and coverage

Only published entries can supply choices. Imported aliases and local spellings help navigation. They must leave the release name, data ID, query URL, tree matching rules and results intact. Keep the visible coverage qualifier on every option, including an alias match. Exclude generic coverage suffixes from partial name matching so that “ma” does not return every inventory labeled “mapped sample”.

Prefer exact spellings, then folded names, prefixes and substrings. Do not silently substitute one location for a namesake. Display the country in each global shortcut and include the region or another stable qualifier for same-country namesakes. A full country name should resolve its own group even when it is a substring of another country’s name.

Test “Xi’an”, “Xian” and “西安” against an inventory with those spellings. Test “Hyderabad, Pakistan” and “India Hyderabad” against two namesakes. Include “Viet Nam”, “Ivory Coast” and “DRC” as alternate country queries. Check both “Republic of the Congo” and “Democratic Republic of the Congo” and allow a broad “Congo” search to surface both groups.

### Keyboard, touch and focus

- Keep the text field focused while Up and Down move the active suggestion. Expose that option through `aria-activedescendant` and scroll it into view after keyboard movement or a popup resize.
- Enter accepts the highlighted option. Without a highlight, Enter searches the selected inventory. Do not accept a suggestion while an input method editor is composing text.
- Escape closes the list, Tab leaves the field, and Left, Right, Home or End clear the active descendant so the visitor can edit the text. Keep standard platform editing behaviour.
- A new query should start the suggestion list at the top. An outside tap dismisses it. Keep an outline on the active choice in forced-colour mode.
- After **Browse**, restore the committed tree query and focus the inventory selector unless the visitor has moved on. Show the previous location while a different country is pending. Announce the number of available choices without repeatedly reading the entire list.
- On a touch screen, let the keyboard close after a city selection. Preserve the selected inventory, query and country when navigating back. Keep separate controls for overlapping jurisdictions when both are published.

### Automation

The proposed public interface would expose the same ordered options through `window.treeAtlas.getState().search.choices` and the listbox. A country choice would include its exact label, count and stable `country:` key. The following example illustrates the proposed contract. It requires a split picker and a query that yields a **Browse** option.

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

A stale country suggestion should fail with `not_found`. The direct action `actions.browseCountry(name)` would accept a value from `countryBrowser.countries`. Both paths should leave the active map and committed tree query unchanged. Use `actions.selectCity(id)` to commit a selection. Where the small-catalogue layout has no country selector, direct selection and city shortcuts should still work.

## Evaluation plan

### Test fixture

Build an isolated fixture of roughly 750 public place names, including capitals and large cities. Include many countries and territories with one place, several groups with more than three entries and at least one group with more than 100. Add known alternate spellings in Arabic, Chinese, Cyrillic, Japanese, Korean and other scripts. Include accents, apostrophes, hyphens, namesakes, long labels and an empty result. Give some labels a test-only coverage suffix. Keep the fixture out of the release catalogue. No tree records are needed for this component test.

Compare the same rows in the baseline and proposed pickers. For every intended inventory, record first-place and top-three success for its name, its name with the country in each order, each alternate spelling and the qualified alternate spelling. Count ambiguous cases separately. Report which aliases were supplied to the matcher. This measures the benefit of indexing known spellings and says nothing about translations missing from the list.

### Response time

Measure directory construction separately from individual lookups. Retain the directory between renders. Cycle through names, names with countries, two-character prefixes, alternate spellings, countries and missing terms. Compare compressed application size before and after the change.

Use production builds for the browser comparison. Start with a record-suggestion client disabled to isolate the picker, then repeat with real record suggestions and a city load in progress. Repeat the same queries on desktop and a 320 × 568 touch viewport with 4× CPU slowdown. Record time from the input event to the updated automation snapshot and to the subsequent animation-frame callback after reading popup bounds. Preserve per-input timings and inspect outliers alongside browser traces.

Report sample size, median, 95th and 99th percentiles and maximum for each condition. Browser scheduling affects frame timing. An animation-frame callback precedes final presentation to the screen. This component test cannot establish field [Interaction to Next Paint](https://web.dev/articles/inp) or a guaranteed frame rate. Recheck on a physical low-end device during a city load.

### Access and regression checks

Drive every country and city through the browser API. Compare the enabled inventory options with the IDs and order in `countryBrowser.choices`. Repeat representative journeys by keyboard and touch. Check narrow-screen wrapping, forced colours, Arabic input, Chinese composition, stale options and Back. Confirm that browsing another country leaves the current map and query intact.

Review [reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) at 320 CSS pixels, [enhanced target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html) at 44 × 44 CSS pixels, [visible focus](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) and [predictable changes](https://www.w3.org/WAI/WCAG22/Understanding/on-input.html). Check contrast in the open, closed and pending states, including text behind the popup once the popup closes. Automated checks cannot establish WCAG conformance or verify spoken output. Check VoiceOver with Safari, TalkBack with Chrome, NVDA with Firefox, magnification and IME candidate selection on real devices.

For a usability study, ask people to open a known city, find an unfamiliar place by country and return to a filtered tree query on a real phone. Compare successful choices, unintended map changes, time to completion and whether the person noticed the sample label.
