import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cityShortcuts, cityShortcutLimit } from "./city-directory.ts";
import type { CityDirectory } from "./city-directory.ts";
import { number } from "./record-format.ts";
import { maxQueryLength } from "./navigation.ts";
import { normalizeText } from "./normalize-text.ts";
import { ChevronIcon, SearchIcon } from "./icons.tsx";
import type { Dataset } from "./domain.ts";
import type {
  AtlasActionSource,
  AtlasHandlerOutcome,
  AtlasSearchChoiceSnapshot,
  SearchChoiceInput,
} from "./interaction-api.ts";
import { useAtlasController } from "./interaction-api.ts";
import type { InventoryClient } from "./inventory-client.ts";
import type { Suggestion, SuggestionField } from "./suggest.ts";

const fieldLabels: Record<SuggestionField, string> = {
  species: "Recorded species",
  location: "Recorded location",
  tag: "Recorded tag",
};

export type InventorySearchProps = {
  /** Identifies the open inventory; a new scope discards the draft and its suggestions. */
  scope: string;
  query: string;
  client: Pick<InventoryClient, "suggest"> | null;
  directory: CityDirectory<Dataset>;
  onSearch: (query: string) => void;
  onCity: (dataset: Dataset) => void;
  /** What this inventory's search can match, or its progress while it opens. */
  help: string;
  /** True while `help` reports progress rather than describing the search. */
  busy?: boolean;
};

/** Search one release. Arrow keys explore explicit choices; Enter also accepts the typed text. */
export function InventorySearch({
  scope,
  query,
  client,
  directory,
  onSearch,
  onCity,
  help,
  busy = false,
}: InventorySearchProps) {
  const controller = useAtlasController();
  const [draft, setDraft] = useState(query);
  const [previousQuery, setPreviousQuery] = useState(query);
  const [previousScope, setPreviousScope] = useState(scope);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [matches, setMatches] = useState<{
    scope: string;
    term: string;
    values: Suggestion[];
  } | null>(null);
  const root = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  if (query !== previousQuery || scope !== previousScope) {
    setPreviousQuery(query);
    setPreviousScope(scope);
    setDraft(query);
    setOpen(false);
    setHighlight(null);
  }
  const term = normalizeText(draft);
  const expanded = open && term.length >= 2;
  useEffect(() => {
    if (client === null || !expanded) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      client.suggest(term, abort.signal).then(
        (values) => {
          if (!abort.signal.aborted) setMatches({ scope, term, values });
        },
        () => {
          if (!abort.signal.aborted) setMatches({ scope, term, values: [] });
        },
      );
    }, 200);
    return () => {
      abort.abort();
      window.clearTimeout(timer);
    };
  }, [client, scope, term, expanded]);
  useEffect(() => {
    if (!expanded) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) {
        void controller.dispatch({ type: "search.closeSuggestions" }, { source: "human" });
      }
    }
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [controller, expanded]);
  useLayoutEffect(() => {
    if (!expanded) return;
    const field = input.current;
    const popup = list.current;
    if (field === null || popup === null) return;
    function place(event?: Event) {
      if (field === null || popup === null || event?.target === popup) return;
      const bounds = field.getBoundingClientRect();
      const sidebar = field.closest(".sidebar")?.getBoundingClientRect();
      const top = Math.max(visualViewport?.offsetTop ?? 0, sidebar?.top ?? 0);
      const bottom = Math.min(
        (visualViewport?.offsetTop ?? 0) + (visualViewport?.height ?? innerHeight),
        sidebar?.bottom ?? Infinity,
      );
      const above = bounds.top - top - 8,
        below = bottom - bounds.bottom - 8;
      const aboveField = below < 180 && above > below;
      popup.dataset["side"] = aboveField ? "above" : "below";
      popup.style.setProperty("--list-room", `${Math.max(44, aboveField ? above : below)}px`);
      popup.style.setProperty(
        "--trigger-x",
        `${bounds.left + bounds.width / 2 - popup.getBoundingClientRect().left}px`,
      );
    }
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
    };
  }, [expanded]);
  const {
    matches: shortcuts,
    total: cityMatches,
    browse,
  } = useMemo(() => cityShortcuts(directory, draft), [directory, draft]);
  const limited = expanded && cityMatches > cityShortcutLimit;
  // Render the same ordered options exposed to programmatic clients.
  const choices = useMemo<AtlasSearchChoiceSnapshot[]>(() => {
    if (term.length < 2) return [];
    const items: AtlasSearchChoiceSnapshot[] = [];
    if (browse) {
      const { country, count } = browse;
      items.push({
        key: `country:${country}`,
        kind: "country",
        country,
        count,
        label: `Browse ${country}`,
        meta: count === 1 ? "1 inventory" : `${number.format(count)} inventories`,
      });
    }
    for (const { dataset, label } of shortcuts) {
      items.push({
        key: `city:${dataset.id}`,
        kind: "city",
        city: dataset.id,
        label,
        meta: `Inventory · ${dataset.country}`,
      });
    }
    if (matches?.term === term && matches.scope === scope) {
      for (const { text, field } of matches.values)
        items.push({ key: `term:${text}`, kind: "term", text, field, label: text });
    }
    const text = draft.trim();
    items.push({ key: `submit:${text}`, kind: "submit", text, label: `Search for “${text}”` });
    return items;
  }, [browse, shortcuts, draft, matches, scope, term]);
  const index = choices.findIndex((choice) => choice.key === highlight);
  const activeId = !expanded || index < 0 ? undefined : `${id}-option-${index}`;
  useLayoutEffect(() => {
    if (activeId === undefined || list.current === null) return;
    const option = document.getElementById(activeId),
      popup = list.current;
    if (option === null) return;
    // The popup may shrink when the phone keyboard appears. Offset metrics ignore reveal motion.
    function reveal() {
      if (option === null) return;
      const top = option.offsetTop,
        bottom = top + option.offsetHeight;
      if (top < popup.scrollTop || option.offsetHeight > popup.clientHeight) popup.scrollTop = top;
      else if (bottom > popup.scrollTop + popup.clientHeight)
        popup.scrollTop = bottom - popup.clientHeight;
    }
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(popup);
    return () => observer.disconnect();
  }, [activeId]);

  // Expose the committed choices before an awaiting caller reads the next frame.
  useLayoutEffect(() => {
    controller.updateState((current) => ({
      ...current,
      search: {
        draft,
        open: expanded,
        highlightedKey: highlight,
        choices,
        cityMatches,
      },
    }));
  }, [choices, cityMatches, controller, draft, expanded, highlight]);

  function submit(text: string) {
    setOpen(false);
    setHighlight(null);
    // New queries reset the draft during the navigation render. A second,
    // lower-priority state update could otherwise replay over an immediate Back.
    if (text === query && draft !== query) setDraft(query);
    onSearch(text);
  }

  const handleSetDraft = useEffectEvent((text: string) => {
    if (list.current && text !== draft) list.current.scrollTop = 0;
    setDraft(text);
    setHighlight(null);
    setOpen(true);
    return { ok: true as const, waitForRender: true };
  });

  const handleOpenSuggestions = useEffectEvent(() => {
    setOpen(true);
    return { ok: true as const, waitForRender: true };
  });

  const handleCloseSuggestions = useEffectEvent(() => {
    setOpen(false);
    setHighlight(null);
    return { ok: true as const, waitForRender: true };
  });

  const handleMoveHighlight = useEffectEvent((direction: "next" | "previous") => {
    if (term.length < 2 || choices.length === 0) {
      return {
        ok: false as const,
        code: "unavailable" as const,
        message: "Search suggestions require at least 2 characters.",
      };
    }
    setOpen(true);
    const next =
      direction === "next"
        ? (index + 1) % choices.length
        : index <= 0
          ? choices.length - 1
          : index - 1;
    const choice = choices[next];
    if (choice) setHighlight(choice.key);
    return { ok: true as const, waitForRender: true };
  });

  const handleHighlightChoice = useEffectEvent((targetKey: string | null) => {
    if (targetKey === null) {
      setHighlight(null);
      return { ok: true as const, waitForRender: true };
    }
    const found = choices.find((choice) => choice.key === targetKey);
    if (found === undefined) {
      return {
        ok: false as const,
        code: "not_found" as const,
        message: `Search choice "${targetKey}" is not in the current suggestions.`,
      };
    }
    setOpen(true);
    setHighlight(targetKey);
    return { ok: true as const, waitForRender: true };
  });

  const handleChoose = useEffectEvent(
    async (
      inputChoice: SearchChoiceInput,
      source: AtlasActionSource,
    ): Promise<AtlasHandlerOutcome> => {
      const choice = "index" in inputChoice ? choices[inputChoice.index] : inputChoice;
      if (choice === undefined) {
        return {
          ok: false,
          code: "not_found",
          message: "Search suggestion index is out of range.",
        };
      }
      if (choice.kind === "country") {
        if (browse?.country !== choice.country)
          return {
            ok: false,
            code: "not_found",
            message: "Country is not in the current suggestions.",
          };
        const origin = document.activeElement;
        setOpen(false);
        setHighlight(null);
        setDraft(query);
        const response = await controller.dispatch(
          { type: "city.browseCountry", country: choice.country },
          { source },
        );
        if (!response.ok) return response;
        // Do not steal focus if the user moved on while the native choices were changing.
        if (origin === document.activeElement && !controller.getState().search.open)
          document.getElementById("inventory-location")?.focus();
        return { ok: true };
      }
      if (choice.kind === "city") {
        const target = directory.cities.find(({ dataset }) => dataset.id === choice.city);
        if (target === undefined)
          return {
            ok: false,
            code: "not_found",
            message: `City "${choice.city}" is not available.`,
          };
        setOpen(false);
        setHighlight(null);
        const { activeCity, countryBrowser } = controller.getState();
        if (activeCity === choice.city) {
          // Selecting the current city cancels an uncommitted country filter too.
          setDraft("");
          if (countryBrowser && countryBrowser.country !== target.dataset.country)
            void controller.dispatch(
              { type: "city.browseCountry", country: target.dataset.country },
              { source },
            );
        }
        onCity(target.dataset);
        if (
          window.matchMedia("(pointer: coarse)").matches &&
          document.activeElement === input.current
        )
          document.getElementById("inventory-location")?.focus();
      } else submit(choice.kind === "term" ? choice.text : choice.text.trim());
      return { ok: true, waitForRender: true };
    },
  );

  const handleSubmit = useEffectEvent((explicitQuery?: string) => {
    const text = (explicitQuery ?? draft).trim();
    submit(text);
    return { ok: true as const, waitForRender: true };
  });

  useEffect(
    () =>
      controller.registerHandlers({
        "search.setDraft": (action) => handleSetDraft(action.text),
        "search.openSuggestions": () => handleOpenSuggestions(),
        "search.closeSuggestions": () => handleCloseSuggestions(),
        "search.moveHighlight": (action) => handleMoveHighlight(action.direction),
        "search.highlightChoice": (action) => handleHighlightChoice(action.key),
        "search.choose": (action, meta) => handleChoose(action.choice, meta.source),
        "search.submit": (action) => handleSubmit(action.query),
      }),
    [controller],
  );

  return (
    <form
      ref={root}
      className="search-form"
      onSubmit={(event) => {
        event.preventDefault();
        void controller.dispatch({ type: "search.submit" }, { source: "human" });
      }}
    >
      <label htmlFor="tree-search">Find a tree or place</label>
      <div className="search-anchor">
        <div className="search-row">
          <input
            ref={input}
            id="tree-search"
            name="q"
            dir="auto"
            type="search"
            role="combobox"
            value={draft}
            maxLength={maxQueryLength}
            autoComplete="off"
            aria-autocomplete="list"
            aria-expanded={expanded}
            aria-controls={expanded ? "search-suggestions" : undefined}
            aria-activedescendant={activeId}
            aria-describedby={
              limited ? "search-help choice-help city-matches" : "search-help choice-help"
            }
            placeholder="City, country, species…"
            enterKeyHint="search"
            onBlur={(event) => {
              if (expanded && !root.current?.contains(event.relatedTarget)) {
                void controller.dispatch({ type: "search.closeSuggestions" }, { source: "human" });
              }
            }}
            onClick={() => {
              void controller.dispatch({ type: "search.openSuggestions" }, { source: "human" });
            }}
            onFocus={() => {
              void controller.dispatch(
                { type: "search.highlightChoice", key: null },
                { source: "human" },
              );
              void controller.dispatch({ type: "search.openSuggestions" }, { source: "human" });
            }}
            onChange={(event) => {
              void controller.dispatch(
                { type: "search.setDraft", text: event.target.value },
                { source: "human" },
              );
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              if (index >= 0 && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
                // Return visual focus to the caret without overriding native text editing.
                void controller.dispatch(
                  { type: "search.highlightChoice", key: null },
                  { source: "human" },
                );
                return;
              }
              if (event.key === "Escape" && expanded) {
                event.preventDefault();
                void controller.dispatch({ type: "search.closeSuggestions" }, { source: "human" });
                return;
              }
              if (event.key === "Tab") {
                void controller.dispatch({ type: "search.closeSuggestions" }, { source: "human" });
                return;
              }
              if (event.key === "Enter" && expanded && index >= 0) {
                const choice = choices[index];
                if (choice) {
                  event.preventDefault();
                  void controller.dispatch(
                    {
                      type: "search.choose",
                      choice,
                    },
                    { source: "human" },
                  );
                }
                return;
              }
              if ((event.key === "ArrowDown" || event.key === "ArrowUp") && term.length >= 2) {
                event.preventDefault();
                void controller.dispatch(
                  {
                    type: "search.moveHighlight",
                    direction: event.key === "ArrowDown" ? "next" : "previous",
                  },
                  { source: "human" },
                );
              }
            }}
          />
          <button type="submit" aria-label="Search">
            <SearchIcon />
          </button>
        </div>
        {expanded && (
          <div
            ref={list}
            id="search-suggestions"
            role="listbox"
            aria-label="Search suggestions"
            className="suggestions"
          >
            {limited && (
              <div
                role="presentation"
                className={browse?.count === cityMatches ? "visually-hidden" : "small city-matches"}
                id="city-matches"
              >
                {cityShortcutLimit} of {number.format(cityMatches)} inventories
                {!browse && " · Browse by country"}
              </div>
            )}
            {choices.map((choice, i) => (
              <button
                key={choice.key}
                type="button"
                role="option"
                className={choice.kind === "country" ? "browse-country" : undefined}
                tabIndex={-1}
                aria-selected={index === i}
                id={`${id}-option-${i}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  void controller.dispatch(
                    {
                      type: "search.choose",
                      choice,
                    },
                    { source: "human" },
                  );
                }}
              >
                <bdi>{choice.label}</bdi>
                <span className="visually-hidden">, </span>
                <small>
                  {choice.kind === "term"
                    ? fieldLabels[choice.field]
                    : choice.kind === "submit"
                      ? "In the selected inventory"
                      : choice.meta}
                </small>
                {choice.kind === "country" && <ChevronIcon />}
              </button>
            ))}
          </div>
        )}
      </div>
      <span className="visually-hidden" id="choice-help">
        Type at least two characters for suggestions. Use the arrow keys to choose one. Enter with
        no choice searches the selected inventory.
      </span>
      <p
        id="search-help"
        className={busy ? "small search-help search-status" : "small search-help"}
      >
        {help}
      </p>
    </form>
  );
}
