import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useAtlasController } from "./interaction-api.ts";
import { ChevronIcon } from "./icons.tsx";

import { countyRelease } from "./related-inventories.ts";

async function loadNames() {
  return (await import("./lacounty-communities.json")).default;
}

// Release-specific text shortcuts, never a boundary filter. Other cities do not load this list.
export function CommunitySearch() {
  const controller = useAtlasController();
  const { data: names, isError } = useQuery({
    queryKey: ["community-searches", countyRelease],
    queryFn: loadNames,
    staleTime: Infinity,
    retry: false,
  });
  useEffect(() => {
    if (!names) return;
    controller.updateState((state) => ({ ...state, communitySearches: names }));
    return () => controller.updateState((state) => ({ ...state, communitySearches: [] }));
  }, [controller, names]);
  if (isError) return <span className="small">Type a community name in the search field.</span>;
  return (
    <label className="community-search">
      <span aria-hidden="true">
        Community search <ChevronIcon />
      </span>
      <select
        aria-label="Search for a community name"
        aria-describedby="community-help"
        value=""
        disabled={!names}
        onChange={(event) => {
          void controller.dispatch(
            { type: "search.submit", query: event.target.value },
            { source: "human" },
          );
        }}
      >
        <option value="" disabled>
          Search by name
        </option>
        {names?.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
      <span id="community-help" className="visually-hidden">
        Searches text, including streets and similar community names.
      </span>
    </label>
  );
}
