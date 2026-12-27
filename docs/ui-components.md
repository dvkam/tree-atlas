# Atlas controls

Use one city and release for the field, map, list and record details. A search changes the list and map filters. Panning changes the map. **Search this area** is the explicit action that also filters the list.

## Driving the interface

Use `window.treeAtlas` in the loaded page. `describe()` returns the full action list and JSON input schemas. `getState().availableActions` lists the registered handlers for this view. A handler can still reject a missing target or a page beyond the results. Check `ok` on each response and use `waitFor` for asynchronous inventory results.

```js
const atlas = window.treeAtlas;
await atlas.waitFor((state) => state.session.ready);
const result = await atlas.dispatch({ type: "search.submit", query: "Acer" });
if (!result.ok) throw new Error(result.message);
const { results } = await atlas.waitFor(
  (state) => state.view.q === "Acer" && !state.results.loading,
);
const tree = results.items[0];
if (tree) await atlas.actions.selectTree(`${tree.dataset}:${tree.sourceId}`);
```

- Search choices have stable keys. Use `moveSearchHighlight("next")` for Arrow Down, `chooseSearchOption` for the highlighted choice and `closeSuggestions()` for Escape.
- Use `panMapBy(80, 0)` for Arrow Right or `zoomIn(3)` for Shift-click on the plus button. `zoomMapAround(x, y, zoom)` anchors the zoom at a point in CSS pixels from the map's top left. The map snapshot includes its pixel size and visible markers. `hoverTree(key)` shows a dot's tooltip and `hoverTree(null)` hides it.
- `setSourceNotesOpen(true)` expands Source notes. `openLink(target)` follows a named destination from `getState().links` in the current tab.
- `subscribe(listener)` reports state changes and dispatched actions with their source. Native Leaflet gestures update the viewport when the movement settles. Native links and browser history keep their normal behaviour. Use `history.back()` and `history.forward()` for history traversal.

## Search and navigation

Native buttons use Tab to focus and Enter or Space to activate. Links use Enter. Each control uses the shared `--color-focus` ring.

| Control                                        | Props and states                                                                                                                         | Interaction and visual roles                                                                                                                                                              |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [LocationPicker](../src/location-picker.tsx)   | Pass `directory` and a catalogue ID as `selected`. A null ID invites a choice.                                                           | The native select uses `--color-field-border` and platform keys. Up to 12 choices use buttons with the selected city in `--color-action`.                                                 |
| [InventorySearch](../src/inventory-search.tsx) | `scope` identifies the session. `query` is committed. Pass `directory`, a suggestion `client` or null, `help` and `busy` during loading. | `onCity` receives a dataset, `onSearch` a string. The popup opens toward available space from the field’s edge. `--color-option-active` marks the active choice.                          |
| [LocationButton](../src/location-button.tsx)   | `manifest`, `view` and `navigate` define where **Near me** can search.                                                                   | Announces progress, success, denial or missing coverage in `--color-text-secondary`. The current search survives failure.                                                                 |
| [SearchResults](../src/search-results.tsx)     | `view`, `bounds` and `inGroup` explain the scope. `error` offers retry. An undefined `page` means searching.                             | `TreeList` uses the displayed page’s items, offset and exact total. Selected rows use `--color-surface-selected`. Page controls appear only for multiple pages.                           |
| [TreeDetails](../src/tree-details.tsx)         | Pass the full `tree`, its `dataset` and `takeOrigin`. Loading, missing records and failures appear in the explorer.                      | The panel uses `--color-surface-muted`. Its first pointer opening starts at the edge nearest the row or map press. Keyboard activation, direct links and switching records are immediate. |
| [SourceFooter](../src/source-footer.tsx)       | `dataset` supplies coverage, provenance and licence.                                                                                     | Enter or Space toggles **Source notes** from its summary. The body opens below it. Summary and links use `--color-action`.                                                                |
| [Notice](../src/notice.tsx)                    | Pass `title`, `text`, `tone` and optional `children`, `retryAction` and `actions`.                                                       | `info`, `recovery` and `error` use the muted, warning and error surface tokens. Retry comes first. The first button uses `--color-action` and `--color-on-action`.                        |

[MapRegion](../src/map-region.tsx) takes `city` and a render callback. Its loading and retry states leave the list usable. [TreeMap](../src/map.tsx) takes `dataset`, `markers`, `aggregated`, `selectedTree`, `canopy` and `area`. Flags `loading`, `updating`, `preview` and `earlyMapError` distinguish progress from failure. Retry calls `onRetryEarlyMap`. Hints use `--layer-map-hint` below `--layer-map-controls`.

Arrow keys move the camera. `onViewport` reports its settled bounds and zoom. **Search this area** calls `onArea`. Round badges zoom, square badges call `onGroup` to list inseparable records until **Show all results**. Use the list for keyboard access to individual trees, including those without coordinates. Dot tooltips appear without animation.

## Finding an inventory

[The directory](../src/city-directory.ts) uses only published manifest entries. The native picker groups inventories by country. With more than 20 countries, or more than 100 inventories across multiple countries, choose a country first. These thresholds keep today's single menu compact and avoid scrolling through hundreds of unrelated cities. Changing the country only filters the choices. The map, query and URL stay on the active inventory until the visitor chooses another. Back restores that inventory's country. Inventory names wrap on narrow screens.

In the Los Angeles and Dublin areas, related inventories appear together when the current catalogue contains both. The pressed button identifies the active jurisdiction. Switching uses `city.select` and clears filters. Near me keeps the chosen inventory when its opening extent contains the location. The extent alone cannot identify jurisdiction.

For the verified County release, `getState().communitySearches` lists the 117 publisher labels after the shortcuts load. Choose one via `actions.submitSearch(name)`. These are ordinary text searches and may also match streets or longer names. An unavailable shortcut list leaves manual search available.

Type a city or country in **Find a tree or place**. Local spellings such as “Wien”, “Genève” and “Firenze” are aliases for catalogue navigation. City and country can appear in either order. The first three matches appear before record suggestions. More matches show a total. If the typed country has any inventories outside the three shortcuts, **Browse** focuses its full inventory selector. The previous map and committed query remain until a city is chosen. Exact spellings outrank accent-folded names, then prefixes, substrings and country matches. Each shortcut includes the country. Give same-country namesakes a region in the catalogue label where possible. Identical labels fall back to the inventory ID.

`getState().search.cityMatches` counts all matching inventories. `availableCities` lists every published ID. When `countryBrowser` is present, `actions.browseCountry(name)` updates its `country` and `choices`. Use a name from `countryBrowser.countries`. To activate an offered country shortcut, call `actions.chooseSearchOption({kind: "country", country: name})`. See [the picker evaluation](city-picker.md) for aliases, measurements and accessibility checks. `actions.selectCity(id)` still opens any published inventory directly.

Keep one search field mounted across searches and city changes. A new `scope` clears the draft and stale suggestions. City choices and raw text submission still work if the suggestion client is unavailable.

Suggestions rank exact, prefix, word start, then inner substring matches. Each group sorts by count and each option names its field (species, location or tag). Arrow keys move the active listbox choice. Enter accepts it, or submits the field when no choice is active. Escape closes suggestions and keeps edit focus. Left, Right, Home and End return to editing. Tab leaves the field. Choosing a city shortcut on a touch screen focuses the inventory selector when present so the keyboard can close. A pointer outside dismisses the popup. Text composition must finish before Enter accepts a choice. The field's accessible role is `combobox` and its name is `Find a tree or place`. The popup has role `listbox` and each choice has role `option`.

## Focus and announcements

Focus stays on the control used, or moves to the heading of the content that replaced it. Submitting a search keeps focus in the field on a fine pointer. On a touch screen it moves to the results heading so the on-screen keyboard closes. Clear filters, Clear selection and Show all results focus the results heading. Next and Previous focus the first row of the new page. Closing a record returns focus to its activator. The map shows a focus ring when it receives focus back. One polite status region announces result counts, query, area, page and failures. Map movement leaves the announcement unchanged. Notices do not carry their own live regions. After Back or Forward removes the focused element, focus moves to an open record's heading, a notice heading or the results heading, once it renders.

On the map, a tap within 22 px (touch or pen, a 44 px target) or a click within 6 px (mouse) opens the nearest tree dot. The selected tree is drawn above cluster badges.

## Search help

Choose examples from the actual inventory. The [field profile](../src/search-profile.ts) owns the selection rules. The [catalogue checks](../tests/search-profile.test.ts) verify that examples find records. Avoid promising an address search when the publisher only supplies site categories or tags.

## Visual system

Use [the CSS tokens](../src/style.css) for typography, colour, spacing and layers. The [visual checks](../tests/browser/visual-floor.spec.ts) measure contrast over composited backgrounds, type scale, target sizes and phone layout. Preserve a visible difference between a cluster that zooms and a group that opens a list.

## Motion

Button presses in the explorer scale from the pointer position for `--motion-press-duration`. Result rows and suggestions change colour only. Reduced motion skips panel reveals. The [trigger helper](../src/trigger-motion.ts) and [motion checks](../tests/browser/motion.spec.ts) cover origins and timing.

## Checks

CI checks negative [prop fixtures](../tests/component-contract.test-d.ts) with `pnpm typecheck` and rejects mouse-only clickable divs with `pnpm lint`. See [search interactions](../tests/browser/search-interaction.spec.ts), [history focus](../tests/browser/history-focus.spec.ts) and [announcements](../tests/browser/live-status.spec.ts). A valid ARIA attribute can still point at the wrong node. Verify the spoken result on a phone.
