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

## Established behaviour

These rules come from the earlier [mobile UI review](history/mobile-ui-review.md) and still hold:

- Results stay visible while the viewport or page changes within the same inventory, release and filter; the next result replaces them.
- Identical marker and cluster layers are reused rather than redrawn.
- The selection highlight is its own overlay (pane), independent of markers and clusters.
- While an inventory opens, the map names it and stays interactive.
- Records without coordinates are listed with "Location not recorded" and never placed on the map.
- The search input and the picker use 16 px text, so iOS does not zoom on focus.
- The inventory picker is a native select grouped by country, for all 44 entries.
- Pending text search, pending geometry and failed geometry each have their own message.

## Search help

The worker describes its release once when it opens (`searchProfile`): how many records fill the species, place and tag fields, one Latin name and one plain place name that occur in it. Placeholders (`Indéterminé`, `Sorte nicht bekannt`), codes, composite labels and ALL-CAPS names are never examples, and inventory names are skipped. The help line lists only fields that at least 5 % of records fill, gives up to two examples and ends with "Addresses and landmarks are not searched." The empty result explains how to explore a place instead (move the map, Search this area). Do not hard-code examples.

## Visual system

All values are custom properties on `:root` in `src/style.css`. Component CSS uses them; cartographic colours in the Leaflet layer (dots, selection, extent, canopy) stay literal.

**Type scale.** Six steps with matching line heights. 12 px is for uppercase labels only; body text and captions start at 13 px. Counts that change (`#results-heading`, pagination, badges) use tabular figures.

| Step             | Size / line height | Use                                                     |
| ---------------- | ------------------ | ------------------------------------------------------- |
| `--text-label`   | 12 / 16 px         | Uppercase labels (`.eyebrow`, masthead badge), 0.08em   |
| `--text-caption` | 13 / 18 px         | Help, scope lines, row details, map key, footer, badges |
| `--text-body`    | 14 / 20 px         | Body text, buttons, row titles, notices                 |
| `--text-control` | 16 / 24 px         | Inputs, select, results count, notice titles            |
| `--text-title`   | 20 / 26 px         | Serif title, record heading                             |
| `--text-display` | 26 / 32 px         | Brand                                                   |

**Spacing.** `--space-1` to `--space-6`: 4, 8, 12, 16, 24, 32 px.

**Colour roles and contrast.** Ratios are against the lightest and darkest surface each role sits on.

| Role                                     | Value             | Contrast                                |
| ---------------------------------------- | ----------------- | --------------------------------------- |
| `--color-text`                           | `#253d32`         | 9.9–11.6:1                              |
| `--color-text-secondary`                 | `#5a665d`         | 5.1–6.0:1                               |
| `--color-text-label` (uppercase labels)  | `#7a5d2e`         | 5.2–6.1:1                               |
| `--color-text-accent` (title emphasis)   | `#4a7049`         | 4.8–5.6:1                               |
| `--color-action` / `--color-on-action`   | `#234b3a` / white | 9.7:1 on surface; white on action 9.8:1 |
| `--color-error` (error notice titles)    | `#a3402a`         | 5.6:1 on `--color-surface-error`        |
| `--color-field-border`                   | `#7f8f81`         | 3.4:1 (input, select)                   |
| `--color-focus` (2 px ring, 2 px offset) | `#a85a2a`         | 4.3–5.0:1                               |

Surfaces: `--color-paper` (page), `--color-surface` (sidebar, controls), `--color-surface-muted` (record, info notice), `--color-surface-warning` (recovery notice), `--color-surface-error`, `--color-surface-selected` (selected row), `--color-surface-hover` (hover and press). Borders: `--color-border` (dividers), `--color-border-strong` (buttons, cards), `--color-warning-border`, `--color-error-border`.

**Radius, shadow, layers.** Controls `--radius-m` (10 px) sit inside cards with `--radius-l` (14 px); rows and small marks use `--radius-s` (6 px). Floating map controls use `--shadow-1`, the suggestion popup `--shadow-2`. Layers: `--layer-sidebar` 2, `--layer-map-hint` 450, `--layer-map-controls` 500, `--layer-suggestions` 800; Leaflet's panes stay inside the isolated map.

**Notices.** One card: 16 px padding, `--radius-l`, a tone surface and border, a 16 px title (error titles in `--color-error`), 14 px secondary text, then actions with the first one filled. The map-failure panel and the early-map error use the same card inside the map.

**Map badges.** A round badge counts nearby records and zooms in. A square badge with a list mark holds records that no zoom separates and lists them. Its accessible name says so ("N records too close to separate; list them"). Counts are four characters at most (843, 4.1K, 46K, 1.1M).

**Targets and contrast.** Every control is at least 44 × 44 px, including zoom buttons, the record close button, text buttons, the source-notes summary, footer and About links and checkbox labels. Inline links inside the map attribution sentence are the only exception. Controls use `touch-action: manipulation`, do not select their label on long press, and hover styles live in `@media (hover: hover) and (pointer: fine)`. Text is at least 4.5:1 over its composited background; field borders and the focus ring at least 3:1.

## Motion

| What                  | Property             | Duration and easing | When                                                             |
| --------------------- | -------------------- | ------------------- | ---------------------------------------------------------------- |
| Button press          | `scale` 0.97, fill   | 120 ms `--ease-out` | Pointer press, touch included; rows and options only change fill |
| Suggestions popup     | opacity, scale 0.985 | 160 ms `--ease-out` | On open, from the field's edge                                   |
| Record panel          | opacity, scale 0.985 | 160 ms `--ease-out` | Only when a pointer opens a closed panel                         |
| Source notes          | opacity, scale 0.985 | 160 ms `--ease-out` | On open                                                          |
| Leaflet zoom and fade | transform, opacity   | Leaflet's 250 ms    | Map zoom                                                         |

`--ease-out` is `cubic-bezier(0.23, 1, 0.32, 1)`. Anchor a custom popup to the opening control: the suggestions list measures the available space and opens from the edge that meets its field, choosing the side where its list fits. An inline record panel scales from the nearest point on its border to the activator. Press feedback scales from the pointer position, with the `scale` property so centred map buttons keep their `translate`. Keyboard activation, switching records while one is open, reselecting the open record, map tooltips, direct links and badge counts stay immediate. With reduced motion, animations and transitions are off and press feedback is the fill change only. Leave native selects to the operating system.

## Checks

- `pnpm test` and `pnpm typecheck` both check call sites and the negative assertions in `tests/component-contract.test-d.ts` (Vitest type tests run `tsc`). Removing the required city handler or widening it to an arbitrary value breaks the contract.
- `pnpm lint` applies the search component's JSX accessibility rules, including required and supported ARIA properties. A valid property can still refer to the wrong DOM node.
- The browser interaction checks verify the active descendant, callback intent, stable focus, outside dismissal, popup origin, motion rules, focus after each action and after Back and Forward (`history-focus.spec.ts`), the status region, dot hit distances and recovery from invalid links. Run the production build before the browser tests.
- `visual-floor.spec.ts` measures, on a 1440 × 900 desktop and a 390 × 844 phone, every visible text node's contrast over its composited background, the field borders and focus ring, every control's box, every text size against the named scale, the search field at 360 × 740 and the first result row after a search at 1440 × 900.
- `src/search-profile.test.ts` checks example choice and help wording; `tests/search-profile.test.ts` checks that the examples of three published releases find records.

[Search component](../src/inventory-search.tsx) · [Search help](../src/search-profile.ts) · [Motion helper](../src/trigger-motion.ts) · [Application call sites](../src/app.tsx) · [Tokens](../src/style.css) · [Browser tests](../tests/browser/search-interaction.spec.ts) · [Visual floor tests](../tests/browser/visual-floor.spec.ts)
