import { useEffect, useEffectEvent, useState } from "react";
import type { ReactNode } from "react";
import type { CityDirectory } from "./city-directory.ts";
import type { Dataset, DatasetId } from "./domain.ts";
import { number } from "./record-format.ts";
import { relatedInventories } from "./related-inventories.ts";
import { ChevronIcon } from "./icons.tsx";
import type { AtlasHandlerOutcome } from "./interaction-api.ts";
import { useAtlasController } from "./interaction-api.ts";

type Props = {
  directory: CityDirectory<Dataset>;
  /** Null shows an empty choice, e.g. when a link named an unknown inventory. */
  selected: DatasetId | null;
  archived?: boolean;
};

// Native selects clip long labels on small screens. Wrap the visible value while the real select
// still owns the entire touch target, keyboard interaction, accessible value and platform menu.
function PickerValue({ text, children }: { text: string; children: ReactNode }) {
  return (
    <span
      className="picker-value"
      data-long={text.length >= 10 || undefined}
      data-wide={text.length >= 16 || undefined}
    >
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
  const { cities, countries, groups } = directory;
  const active = cities.find((item) => item.dataset.id === selected);
  // Many group headings are hard to scan even before the list reaches 100 inventories.
  const split = countries.length > 20 || (cities.length > 100 && countries.length > 1);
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
  // Keep the full jurisdiction in the native option and explain its coverage below.
  const visibleLocation = paired
    ? area.label
    : area?.active.dataset.id === "lacounty"
      ? "Los Angeles County"
      : (current?.label ?? "Choose an inventory");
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
  useEffect(() => {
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
        <>
          <div className="inventory-picker">
            {split && (
              <label>
                <span className="visually-hidden">Country</span>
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
              <span className="picker-heading visually-hidden">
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
                      Choose an inventory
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
                Changing country filters the inventory list. Choose an inventory to update the map.
              </span>
            )}
            {current && !paired && (
              <span className="inventory-size" aria-hidden="true">
                {number.format(current.dataset.count)} records
              </span>
            )}
            {pending && (
              <span className="small" id="picker-current" aria-live="polite">
                Still viewing {active.label}, {active.dataset.country}.
              </span>
            )}
          </div>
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
        </>
      )}
    </nav>
  );
}
