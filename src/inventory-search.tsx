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
import { SearchIcon } from "./icons.tsx";
import type { Dataset } from "./domain.ts";
import type { AtlasSearchChoiceSnapshot, SearchChoiceInput } from "./interaction-api.ts";
import { useAtlasController } from "./interaction-api.ts";
import type { InventoryClient } from "./inventory-client.ts";
import type { Suggestion, SuggestionField } from "./suggest.ts";

const fieldLabels: Record<SuggestionField, string> = {
  species: "Recorded species",
  location: "Recorded location",
  tag: "Recorded tag",
};

type Choice =
  | { kind: "city"; city: Dataset; label: string }
  | { kind: "term"; text: string; field: SuggestionField }
  | { kind: "submit"; text: string };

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

function key(choice: Choice): string {
  return choice.kind === "city" ? `city:${choice.city.id}` : `${choice.kind}:${choice.text}`;
}

function toChoiceSnapshot(choice: Choice): AtlasSearchChoiceSnapshot {
  if (choice.kind === "city") {
    return {
      key: key(choice),
      kind: "city",
      city: choice.city.id,
      label: choice.label,
      meta: `Inventory · ${choice.city.country}`,
    };
  }
  if (choice.kind === "term") {
    return {
      key: key(choice),
      kind: "term",
      text: choice.text,
      field: choice.field,
      label: choice.text,
    };
  }
  return {
    key: key(choice),
    kind: "submit",
    text: choice.text,
    label: `Search for “${choice.text}”`,
  };
}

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
    function place() {
      if (field === null || popup === null) return;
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
  const { matches: shortcuts, total: cityMatches } = useMemo(
    () => cityShortcuts(directory, draft),
    [directory, draft],
  );
  const limited = expanded && cityMatches > cityShortcutLimit;
  const choices = useMemo<Choice[]>(
    () =>
      term.length >= 2
        ? [
            ...shortcuts.map(({ dataset, label }): Choice => ({
              kind: "city",
              city: dataset,
              label,
            })),
            ...(matches?.term === term && matches.scope === scope ? matches.values : []).map(
              ({ text, field }): Choice => ({
                kind: "term",
                text,
                field,
              }),
            ),
            { kind: "submit", text: draft.trim() },
          ]
        : [],
    [shortcuts, draft, matches, scope, term],
  );
  const index = choices.findIndex((choice) => key(choice) === highlight);
  const activeId = !expanded || index < 0 ? undefined : `${id}-option-${index}`;
  useLayoutEffect(() => {
    if (activeId === undefined || list.current === null) return;
    const option = document.getElementById(activeId),
      popup = list.current;
    if (option === null) return;
    const rect = option.getBoundingClientRect(),
      viewport = popup.getBoundingClientRect();
    if (rect.top < viewport.top) popup.scrollTop -= viewport.top - rect.top;
    else if (rect.bottom > viewport.bottom) popup.scrollTop += rect.bottom - viewport.bottom;
  }, [activeId]);

  const choiceSnapshots = useMemo(() => choices.map(toChoiceSnapshot), [choices]);

  useEffect(() => {
    controller.updateState((current) => ({
      ...current,
      search: {
        draft,
        open: expanded,
        highlightedKey: highlight,
        choices: choiceSnapshots,
        cityMatches,
      },
    }));
  }, [choiceSnapshots, cityMatches, controller, draft, expanded, highlight]);

  function applyChoice(choice: Choice) {
    setOpen(false);
    setHighlight(null);
    if (choice.kind === "city") onCity(choice.city);
    else {
      // New queries reset the draft during the navigation render. A second,
      // lower-priority state update could otherwise replay over an immediate Back.
      if (choice.text === query && draft !== query) setDraft(query);
      onSearch(choice.text);
    }
  }

  const handleSetDraft = useEffectEvent((text: string) => {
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
    if (choice) setHighlight(key(choice));
    return { ok: true as const, waitForRender: true };
  });

  const handleHighlightChoice = useEffectEvent((targetKey: string | null) => {
    if (targetKey === null) {
      setHighlight(null);
      return { ok: true as const, waitForRender: true };
    }
    const found = choices.find((choice) => key(choice) === targetKey);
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

  const handleChoose = useEffectEvent((inputChoice: SearchChoiceInput) => {
    if ("index" in inputChoice) {
      const target = choices[inputChoice.index];
      if (target === undefined) {
        return {
          ok: false as const,
          code: "not_found" as const,
          message: `Search suggestion index ${inputChoice.index} is out of range.`,
        };
      }
      applyChoice(target);
      return { ok: true as const, waitForRender: true };
    }
    if (inputChoice.kind === "city") {
      const target = directory.cities.find(({ dataset }) => dataset.id === inputChoice.city);
      if (target === undefined) {
        return {
          ok: false as const,
          code: "not_found" as const,
          message: `City "${inputChoice.city}" is not available.`,
        };
      }
      applyChoice({ kind: "city", city: target.dataset, label: target.label });
      return { ok: true as const, waitForRender: true };
    }
    if (inputChoice.kind === "term") {
      const matching = choices.find(
        (choice) =>
          choice.kind === "term" &&
          choice.text === inputChoice.text &&
          (inputChoice.field === undefined || choice.field === inputChoice.field),
      );
      applyChoice(
        matching ?? {
          kind: "term",
          text: inputChoice.text,
          field: inputChoice.field ?? "species",
        },
      );
      return { ok: true as const, waitForRender: true };
    }
    applyChoice({ kind: "submit", text: inputChoice.text.trim() });
    return { ok: true as const, waitForRender: true };
  });

  const handleSubmit = useEffectEvent((explicitQuery?: string) => {
    const text = (explicitQuery ?? draft).trim();
    applyChoice({ kind: "submit", text });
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
        "search.choose": (action) => handleChoose(action.choice),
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
            type="search"
            role="combobox"
            value={draft}
            maxLength={maxQueryLength}
            autoComplete="off"
            aria-autocomplete="list"
            aria-expanded={expanded}
            aria-controls={expanded ? "search-suggestions" : undefined}
            aria-activedescendant={activeId}
            aria-describedby={limited ? "search-help city-matches" : "search-help"}
            placeholder="City, species, place or tag…"
            enterKeyHint="search"
            onBlur={(event) => {
              if (!root.current?.contains(event.relatedTarget)) {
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
                      choice:
                        choice.kind === "city"
                          ? { kind: "city", city: choice.city.id }
                          : choice.kind === "term"
                            ? { kind: "term", text: choice.text, field: choice.field }
                            : { kind: "submit", text: choice.text },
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
              <div role="presentation" className="small city-matches" id="city-matches">
                {cityShortcutLimit} of {number.format(cityMatches)} inventories · Browse by country
              </div>
            )}
            {choices.map((choice, i) => (
              <button
                key={key(choice)}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={index === i}
                id={`${id}-option-${i}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  void controller.dispatch(
                    {
                      type: "search.choose",
                      choice:
                        choice.kind === "city"
                          ? { kind: "city", city: choice.city.id }
                          : choice.kind === "term"
                            ? { kind: "term", text: choice.text, field: choice.field }
                            : { kind: "submit", text: choice.text },
                    },
                    { source: "human" },
                  );
                }}
              >
                {choice.kind === "city"
                  ? choice.label
                  : choice.kind === "term"
                    ? choice.text
                    : `Search for “${draft}”`}
                <span className="visually-hidden">, </span>
                <small>
                  {choice.kind === "city"
                    ? `Inventory · ${choice.city.country}`
                    : choice.kind === "term"
                      ? fieldLabels[choice.field]
                      : "In the selected inventory"}
                </small>
              </button>
            ))}
          </div>
        )}
      </div>
      <p
        id="search-help"
        className={busy ? "small search-help search-status" : "small search-help"}
      >
        {help}
      </p>
    </form>
  );
}
