import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useAtlasController } from "./interaction-api.ts";
import { ChevronIcon } from "./icons.tsx";

import { countyRelease } from "./related-inventories.ts";

async function loadNames() {
  return (await import("./lacounty-communities.json")).default;
}

// Exact publisher labels, independent of the current map extent.
export function CommunitySearch({ query }: { query: string }) {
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
  if (isError) return <span className="small">Use “Community: NAME” in the search field.</span>;
  const active = names?.find((name) => query.trim().toUpperCase() === "COMMUNITY: " + name) ?? "";
  return (
    <label className="community-search">
      <span aria-hidden="true">
        Community filter <ChevronIcon />
      </span>
      <select
        aria-label="Filter by community"
        aria-describedby="community-help"
        value={active}
        disabled={!names}
        onChange={(event) => {
          void controller.dispatch(
            {
              type: "search.submit",
              query: event.target.value ? "Community: " + event.target.value : "",
            },
            { source: "human" },
          );
        }}
      >
        <option value="" disabled={!active}>
          {active ? "All County records" : "Choose a community"}
        </option>
        {names?.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
      <span id="community-help" className="visually-hidden">
        Matches the publisher’s community label exactly. Select All County records to clear the
        filter.
      </span>
    </label>
  );
}
