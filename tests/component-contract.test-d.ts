import type { Place } from "../src/places.ts";
import { expectTypeOf, it } from "vitest";
import type { ComponentProps } from "react";
import type { Bounds, Dataset, DatasetId, Tree } from "../src/domain.ts";
import type { MapGroup, Summary } from "../src/index-format.ts";
import type { InventorySearchProps } from "../src/inventory-search.tsx";
import type { LocationButton } from "../src/location-button.tsx";
import type { LocationPicker } from "../src/location-picker.tsx";
import type { TreeMap } from "../src/map.tsx";
import type { Navigate } from "../src/navigation.ts";
import type { Notice } from "../src/notice.tsx";
import type { SearchResults } from "../src/search-results.tsx";
import type { SourceFooter } from "../src/source-footer.tsx";
import type { TreeDetails } from "../src/tree-details.tsx";
import type { Activation } from "../src/trigger-motion.ts";

it("requires a city record for navigation and a text query for submission", () => {
  expectTypeOf<InventorySearchProps["onCity"]>().parameter(0).toEqualTypeOf<Place>();
  expectTypeOf<InventorySearchProps["onSearch"]>().parameter(0).toEqualTypeOf<string>();
  expectTypeOf<InventorySearchProps["scope"]>().toEqualTypeOf<string>();
  expectTypeOf<{ client: { query: string } }>().not.toMatchTypeOf<
    Pick<InventorySearchProps, "client">
  >();
  expectTypeOf<Omit<InventorySearchProps, "onCity">>().not.toMatchTypeOf<InventorySearchProps>();
});

it("distinguishes the picker ID, the published release and navigation", () => {
  type Picker = ComponentProps<typeof LocationPicker>;
  expectTypeOf<Picker["selected"]>().toEqualTypeOf<DatasetId | null>();
  expectTypeOf<"Porto">().not.toMatchTypeOf<Picker["selected"]>();
  expectTypeOf<ComponentProps<typeof SourceFooter>["dataset"]>().toEqualTypeOf<Dataset>();
  expectTypeOf<ComponentProps<typeof LocationButton>["navigate"]>().toEqualTypeOf<Navigate>();
});

it("requires a page offset and a full tree with a typed activation origin for details", () => {
  type Page = NonNullable<ComponentProps<typeof SearchResults>["page"]>;
  expectTypeOf<Omit<Page, "offset">>().not.toMatchTypeOf<Page>();
  expectTypeOf<Page["items"]>().toEqualTypeOf<readonly Summary[]>();
  type Details = ComponentProps<typeof TreeDetails>;
  expectTypeOf<Details["tree"]>().toEqualTypeOf<Tree>();
  expectTypeOf<Summary>().not.toMatchTypeOf<Details["tree"]>();
  expectTypeOf<Details["takeOrigin"]>().returns.toEqualTypeOf<Activation | null>();
});

it("keeps camera moves distinct from area searches, groups and retry actions", () => {
  type MapProps = ComponentProps<typeof TreeMap>;
  expectTypeOf<MapProps["onViewport"]>().parameters.toEqualTypeOf<[Bounds | null, number]>();
  expectTypeOf<MapProps["onArea"]>().parameters.toEqualTypeOf<[Bounds]>();
  expectTypeOf<MapProps["onGroup"]>().parameters.toEqualTypeOf<[MapGroup]>();
  expectTypeOf<MapProps["onViewport"]>().not.toMatchTypeOf<MapProps["onArea"]>();
  type Retry = ComponentProps<typeof Notice>["retryAction"];
  expectTypeOf<{ type: "results.retry" }>().toMatchTypeOf<Retry>();
  expectTypeOf<() => void>().not.toMatchTypeOf<Retry>();
});
