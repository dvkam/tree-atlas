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

| Use                               | Component and contract                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Choose a source                   | `LocationPicker` takes the published dataset list, selected ID and dispatches `city.select`. Use the catalogue ID as the value. A translated city name can appear in several sources.                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Find a record or switch inventory | `InventorySearch` takes `scope`, `query`, `datasets`, `client`, `onCity`, `onSearch`, `help` and `busy`. Pass a client with the release's `suggest(text, signal)` method. Pass `null` while opening the inventory. City choices and free text still work. `help` is the line under the field: what this release can match (`searchHelp` in `src/search-profile.ts`), or its progress while it opens, with `busy` set.                                                                                                                                                                                                                        |
| Read matching records             | `TreeList` uses the exact result count, ordered page and dataset-qualified IDs. Its paper list is available to keyboard users and to records without coordinates. Pagination appears only when results exceed one page.                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Inspect one record                | `TreeDetails` receives the selected record and its release. List and map actions supply the activator. Opening moves focus to the heading. Close returns focus to the activator if it still exists. A direct link opens immediately.                                                                                                                                                                                                                                                                                                                                                                                                         |
| Show the position of matches      | `MapRegion` loads `TreeMap` separately, behind its own error boundary, so a failed map leaves search usable. `TreeMap` receives the viewport, markers, selection, area-filter and group callbacks. A group that no zoom separates calls `onGroup`; the list then shows exactly its records until **Show all results**. The group is component state, not part of the link.                                                                                                                                                                                                                                                                   |
| Explain a state or failure        | `Notice` takes a specific title, message, `tone` and optional `retryAction`, `actions` and children. Tones: `info` explains a state (empty result, saved release), `recovery` offers a way out of a link the atlas could not follow, `error` reports a failure. The first action (Try again when `retryAction` is given) is the filled primary button. Every invalid link value names the value and offers an action (open the current release, choose an inventory, open the record in its inventory, clear the selection or area). An empty result is an `info` notice that says what search covers and offers Clear search or Clear area. |

`InventorySearch` has one instance per explorer and is never remounted, so it keeps focus. The parent owns the committed URL query. The field owns the unsubmitted draft. A new `scope` (the inventory session) discards the draft and stale suggestions.

```tsx
<InventorySearch
  scope={session.key}
  query={view.q}
  client={session.client}
  datasets={manifest.datasets}
  onSearch={(q) => update({ q, tree: null })}
  onCity={changeCity}
/>
```

Do not use a species string as a city identifier or pass the submit callback as the city handler. TypeScript checks the two callback signatures. Use the real city object from the manifest. Keep the raw typed query available even when the suggestion request fails.

Suggestions are ranked exact, prefix, word start, then inner substring, and within each by record count; each names its field (species, location or tag). Arrow keys move the active listbox choice. Enter accepts it, or submits the field when no choice is active. Escape closes suggestions and keeps edit focus. Tab leaves the field. A pointer outside dismisses the popup. Text composition must finish before Enter accepts a choice. The field's accessible role is `combobox` and its name is `Find a tree or place`. The popup has role `listbox`; each choice has role `option`.

## Focus and announcements

Focus stays on the control used, or moves to the heading of the content that replaced it. Submitting a search keeps focus in the field on a fine pointer; on a touch screen it moves to the results heading so the on-screen keyboard closes. Clear filters, Clear selection and Show all results focus the results heading. Next and Previous focus the first row of the new page. Closing a record returns focus to its activator; the map shows a focus ring when it receives focus back. One polite status region announces result counts, query, area, page and failures; map movement does not change it. Notices do not carry their own live regions. After Back or Forward removes the focused element, focus moves to an open record's heading, a notice heading or the results heading, once it renders.

On the map, a tap within 22 px (touch, pen; a 44 px target) or a click within 6 px (mouse) opens the nearest tree dot. The selected tree is drawn above cluster badges.

## Search help

Choose examples from the actual inventory. The [field profile](../src/search-profile.ts) owns the selection rules. The [catalogue checks](../tests/search-profile.test.ts) verify that examples find records. Avoid promising an address search when the publisher only supplies site categories or tags.

## Visual system

Use [the CSS tokens](../src/style.css) for typography, colour, spacing and layers. The [visual checks](../tests/browser/visual-floor.spec.ts) measure contrast over composited backgrounds, type scale, target sizes and phone layout. Preserve a visible difference between a cluster that zooms and a group that opens a list.

## Motion

Motion should identify which control opened a panel. Keep keyboard activation immediate and respect reduced motion. The [trigger helper](../src/trigger-motion.ts) and [motion checks](../tests/browser/motion.spec.ts) cover origins and timing.

## Checks

See the [component type contracts](../tests/component-contract.test-d.ts), [search interactions](../tests/browser/search-interaction.spec.ts), [history focus](../tests/browser/history-focus.spec.ts) and [announcements](../tests/browser/live-status.spec.ts). A valid ARIA attribute can still point at the wrong node. Verify the spoken result on a phone.
