# Atlas controls

Use one city and release for the field, map, list and record details. A search changes the list and map filters. Panning changes the map. **Search this area** is the explicit action that also filters the list.

## Search and navigation

| Use                               | Component and contract                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Choose a source                   | `LocationPicker` takes the published dataset list, selected ID and an `onChange(dataset)` handler. Use the catalogue ID as the value. A translated city name can appear in several sources.                                                                                                                                                                                |
| Find a record or switch inventory | `InventorySearch` takes `scope`, `query`, `datasets`, `client`, `onCity` and `onSearch`. Pass a client with the release's `suggest(text, signal)` method. Pass `null` while opening the inventory. City choices and free text still work.                                                                                                                                  |
| Read matching records             | `TreeList` uses the exact result count, ordered page and dataset-qualified IDs. Its paper list is available to keyboard users and to records without coordinates. Pagination appears only when results exceed one page.                                                                                                                                                    |
| Inspect one record                | `TreeDetails` receives the selected record and its release. List and map actions supply the activator. Opening moves focus to the heading. Close returns focus to the activator if it still exists. A direct link opens immediately.                                                                                                                                       |
| Show the position of matches      | `MapRegion` loads `TreeMap` separately, behind its own error boundary, so a failed map leaves search usable. `TreeMap` receives the viewport, markers, selection, area-filter and group callbacks. A group that no zoom separates calls `onGroup`; the list then shows exactly its records until **Show all results**. The group is component state, not part of the link. |
| Explain a failure                 | `Notice` takes a specific title, message and optional `retry` and `actions`. Supply retry when replaying the same operation can succeed. Every invalid link value names the value and offers an action (open the current release, choose an inventory, open the record in its inventory, clear the selection or area).                                                     |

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

Focus stays on the control used, or moves to the heading of the content that replaced it. Submitting a search keeps focus in the field on a fine pointer; on a touch screen it moves to the results heading so the on-screen keyboard closes. Clear filters, Clear selection and Show all results focus the results heading. Next and Previous focus the first row of the new page. Closing a record returns focus to its activator; the map shows a focus ring when it receives focus back. One polite status region announces result counts, query, area, page and failures; map movement does not change it. Notices do not carry their own live regions.

On the map, a tap within 22 px (touch, pen; a 44 px target) or a click within 6 px (mouse) opens the nearest tree dot. The selected tree is drawn above cluster badges.

## Established behaviour

These rules come from the earlier [mobile UI review](history/mobile-ui-review.md) and still hold:

- Results stay visible while the viewport or page changes within the same inventory, release and filter; the next result replaces them.
- Identical marker and cluster layers are reused rather than redrawn.
- The selection highlight is its own overlay (pane), independent of markers and clusters.
- While an inventory opens, the map names it and stays interactive.
- Records without coordinates are listed with "Location not recorded" and never placed on the map.
- The search input uses 16 px text, so iOS does not zoom on focus.
- The inventory picker is a native select grouped by country, for all 44 entries.
- Pending text search, pending geometry and failed geometry each have their own message.

## Color and motion

Use semantic roles in component CSS. Current roles include `--color-action`, `--color-on-action`, `--color-surface`, `--color-input-background`, `--color-text-secondary`, `--color-option-active`, `--color-border` and `--color-focus`. Keep the keyboard outline visible when a field gains focus, including high zoom and narrow layouts. Specific cartographic colors in the Leaflet layer still identify inventory points, selection, extent and canopy.

Anchor a custom popup to the opening control. The suggestions list measures the available space and opens from the edge that meets its field. A Leaflet tooltip uses the edge next to the point. Animate the inner label to preserve Leaflet's positioning transform. An inline record panel uses the nearest point on its border to the activator. Press feedback uses the pointer position. The reveal uses `--motion-reveal-duration` and `--motion-reveal-easing` and plays only when a pointer opens a closed panel. Keyboard activation, switching records while one is open, reselecting the open record, map tooltips, direct links and reduced-motion use stay immediate. Leave native selects to the operating system.

## Checks

- `pnpm test` and `pnpm typecheck` both check call sites and the negative assertions in `tests/component-contract.test-d.ts` (Vitest type tests run `tsc`). Removing the required city handler or widening it to an arbitrary value breaks the contract.
- `pnpm lint` applies the search component's JSX accessibility rules, including required and supported ARIA properties. A valid property can still refer to the wrong DOM node.
- The browser interaction checks verify the active descendant, callback intent, stable focus, outside dismissal, popup origin, motion rules, focus after each action, the status region, dot hit distances and recovery from invalid links. Run the production build before the browser tests.

[Search component](../src/inventory-search.tsx) · [Motion helper](../src/trigger-motion.ts) · [Application call sites](../src/app.tsx) · [Role tokens](../src/style.css) · [Browser tests](../tests/browser/search-interaction.spec.ts)
