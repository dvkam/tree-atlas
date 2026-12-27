import { useEffect, useEffectEvent, useLayoutEffect, useState } from "react";
import type { ReactNode } from "react";
import type { CityDirectory } from "./city-directory.ts";
import type { Place } from "./places.ts";
import type { DatasetId } from "./domain.ts";
import { number } from "./record-format.ts";
import { relatedInventories } from "./related-inventories.ts";
import { ChevronIcon } from "./icons.tsx";
import type { AtlasHandlerOutcome } from "./interaction-api.ts";
import { useAtlasController } from "./interaction-api.ts";

type Props = {
  directory: CityDirectory<Place>;
  /** Null shows an empty choice, e.g. when a link named an unknown inventory. */
  selected: DatasetId | null;
  archived?: boolean;
};

// Native selects clip long labels on small screens. Wrap the visible value while the real select
// still owns the entire touch target, keyboard interaction, accessible value and platform menu.
function PickerValue({ text, children }: { text: string; children: ReactNode }) {
  return (
    <span className="picker-value">
      <span aria-hidden="true">
        <bdi>{text}</bdi>
        <ChevronIcon />
      </span>
      {children}
    </span>
  );
}

export function LocationPicker({ directory, selected, archived }: Props) {
  const controller = useAtlasController();
  const { cities, countries, groups, split } = directory;
  const active = cities.find((item) => item.dataset.id === selected);
  const [browse, setBrowse] = useState<{ selected: DatasetId | null; country: string } | null>(
    null,
  );
  if (browse && (browse.selected !== selected || !groups.has(browse.country))) setBrowse(null);
  const country = browse?.country ?? active?.dataset.country ?? null;
  const choices = country === null ? undefined : groups.get(country);
  const current = split && country !== active?.dataset.country ? undefined : active;
  const area =
    !archived && current && choices
      ? relatedInventories(
          choices.map((item) => item.dataset),
          current.dataset.id,
        )
      : null;
  const paired = area && area.choices.length > 1;
  const prompt =
    choices && choices.length > 1
      ? `Choose from ${number.format(choices.length)}`
      : "Choose an inventory";
  // Keep the full jurisdiction in the native option and explain its coverage below.
  const visibleLocation = paired
    ? area.label
    : area?.active.dataset.id === "lacounty"
      ? "Los Angeles County"
      : (current?.label ?? prompt);
  const pending = active !== undefined && current === undefined;

  const handleBrowse = useEffectEvent((name: string): AtlasHandlerOutcome => {
    if (!groups.has(name))
      return {
        ok: false,
        code: "not_found",
        message: "No inventories are available in that country.",
      };
    setBrowse({ selected, country: name });
    return { ok: true, waitForRender: true };
  });
  useEffect(() => {
    if (!split) return;
    const unregister = controller.registerHandlers({
      "city.browseCountry": (action) => handleBrowse(action.country),
    });
    return () => {
      unregister();
      controller.updateState((state) => ({ ...state, countryBrowser: null }));
    };
  }, [controller, split]);
  useLayoutEffect(() => {
    if (split)
      controller.updateState((state) => ({
        ...state,
        countryBrowser: {
          country,
          countries,
          choices: choices?.map((item) => item.dataset.id) ?? [],
        },
      }));
  }, [controller, split, country, countries, choices]);

  return (
    <nav aria-label="Inventory locations">
      {cities.length <= 12 ? (
        <div className="cities">
          {cities.map(({ dataset, label }) => (
            <button
              key={dataset.id}
              aria-pressed={dataset.id === selected}
              onClick={() => {
                void controller.dispatch(
                  { type: "city.select", city: dataset.id },
                  { source: "human" },
                );
              }}
            >
              {label}
              <span>{dataset.country}</span>
            </button>
          ))}
        </div>
      ) : (
        <div
          className="inventory-picker"
          data-long={(split && visibleLocation.length + (country?.length ?? 0) > 40) || undefined}
        >
          {split && (
            <label>
              <span>
                Country{" "}
                <span aria-hidden="true" className="small">
                  ({number.format(countries.length)})
                </span>
              </span>
              <PickerValue text={country ?? "Choose a country"}>
                <select
                  aria-controls="inventory-location"
                  aria-describedby="country-help"
                  value={country ?? ""}
                  onChange={(event) => {
                    void controller.dispatch(
                      { type: "city.browseCountry", country: event.target.value },
                      { source: "human" },
                    );
                  }}
                >
                  {country === null && (
                    <option disabled value="">
                      Choose a country
                    </option>
                  )}
                  {countries.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </PickerValue>
            </label>
          )}
          <label>
            <span className="picker-heading">
              Inventory location
              {!split && active && (
                <bdi id="picker-country" className="small" aria-hidden="true">
                  {active.dataset.country}
                </bdi>
              )}
            </span>
            <PickerValue text={visibleLocation}>
              <select
                id="inventory-location"
                disabled={split && !choices}
                aria-describedby={
                  pending ? "picker-current" : !split && active ? "picker-country" : undefined
                }
                value={current?.dataset.id ?? ""}
                onChange={(event) => {
                  void controller.dispatch(
                    { type: "city.select", city: event.target.value },
                    { source: "human" },
                  );
                }}
              >
                {!current && (
                  <option value="" disabled>
                    {prompt}
                  </option>
                )}
                {split
                  ? choices?.map(({ dataset, label }) => (
                      <option key={dataset.id} value={dataset.id}>
                        {label}
                      </option>
                    ))
                  : countries.map((name) => (
                      <optgroup key={name} label={name}>
                        {groups.get(name)?.map(({ dataset, label }) => (
                          <option key={dataset.id} value={dataset.id}>
                            {label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
              </select>
            </PickerValue>
          </label>
          {split && (
            <span className="visually-hidden" id="country-help">
              {number.format(countries.length)} countries and territories. Changing country filters
              the inventory list. Choose an inventory to update the map.
            </span>
          )}
          {area && (
            <div className="area-inventories">
              {paired && (
                <fieldset aria-label={area.label + " inventories"}>
                  {area.choices.map(({ dataset, name }) => (
                    <button
                      key={dataset.id}
                      aria-pressed={dataset.id === selected}
                      onClick={() => {
                        if (dataset.id !== selected)
                          void controller.dispatch(
                            { type: "city.select", city: dataset.id },
                            { source: "human" },
                          );
                      }}
                    >
                      {name}
                      <span>{number.format(dataset.count)} records</span>
                    </button>
                  ))}
                </fieldset>
              )}
              <p className="small" aria-live="polite">
                {area.active.note}
              </p>
            </div>
          )}
          {split && (
            <span
              className={pending ? "small" : "visually-hidden"}
              aria-live="polite"
              aria-atomic="true"
            >
              {browse && choices && (
                <span className="visually-hidden">
                  {number.format(choices.length)}{" "}
                  {choices.length === 1 ? "inventory" : "inventories"} in {country}.
                </span>
              )}
              {pending && (
                <span id="picker-current">
                  Still viewing <bdi>{active.label}</bdi>, <bdi>{active.dataset.country}</bdi>.
                </span>
              )}
            </span>
          )}
        </div>
      )}
    </nav>
  );
}
