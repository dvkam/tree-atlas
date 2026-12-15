import { describe, expect, it } from "vitest";
import {
  defaultCity,
  linkParams,
  parseView,
  releaseDataset,
  treeDataset,
  viewParams,
} from "./navigation.ts";

const empty = { city: defaultCity, q: "", area: null, tree: null, release: null, canopy: false };

describe("saved link parsing", () => {
  it("uses defaults for absent parameters without reporting them", () => {
    expect(parseView({})).toEqual({ view: empty, invalid: {}, canonical: true });
    expect(parseView({ city: "", q: "", area: "", tree: "", release: "" })).toEqual({
      view: empty,
      invalid: {},
      canonical: true,
    });
  });

  it("reads every valid parameter", () => {
    expect(
      parseView({
        city: "porto",
        q: "Tilia",
        area: "-8.7,41.1,-8.6,41.2",
        tree: "porto:123",
        release: "porto-6be0471b6c303ac2",
        canopy: "1",
      }),
    ).toEqual({
      view: {
        city: "porto",
        q: "Tilia",
        area: [-8.7, 41.1, -8.6, 41.2],
        tree: "porto:123",
        release: "porto-6be0471b6c303ac2",
        canopy: true,
      },
      invalid: {},
      canonical: true,
    });
  });

  it("reports an unknown city instead of substituting Vienna silently", () => {
    expect(parseView({ city: "notacity", q: "Acer" })).toMatchObject({
      view: { q: "Acer" },
      invalid: { city: "notacity" },
    });
    expect(parseView({ city: "vienna;drop" }).invalid).toEqual({ city: "vienna;drop" });
  });

  it("accepts a differently cased city and asks for the canonical link", () => {
    expect(parseView({ city: "VIENNA" })).toEqual({
      view: { ...empty, city: "vienna" },
      invalid: {},
      canonical: false,
    });
    expect(parseView({ city: "Porto" }).view.city).toBe("porto");
  });

  it.each([
    "1,2,3",
    "a,b,c,d",
    "16.5,48.3,16.4,48.2",
    "16.4,48.2,16.4,48.3",
    "-181,0,1,1",
    "0,-91,1,1",
    "1,2,3,4,5",
    "Infinity,0,1,1",
  ])("reports an unreadable area %s", (area) => {
    const parsed = parseView({ city: "vienna", area });
    expect(parsed.view.area).toBeNull();
    expect(parsed.invalid).toEqual({ area });
  });

  it.each(["123", ":123", "porto:", "unknown:1", "vienna", `vienna:${"9".repeat(200)}`])(
    "reports an unreadable record %s",
    (tree) => {
      const parsed = parseView({ city: "vienna", tree });
      expect(parsed.view.tree).toBeNull();
      expect(parsed.invalid).toEqual({ tree });
    },
  );

  it("keeps a record from another inventory for the explorer to explain", () => {
    expect(parseView({ city: "porto", tree: "vienna:831570994" })).toMatchObject({
      view: { city: "porto", tree: "vienna:831570994" },
      invalid: {},
    });
    expect(treeDataset("vienna:831570994")).toBe("vienna");
    expect(treeDataset("geneva:a:b")).toBe("geneva");
    expect(treeDataset("nowhere:1")).toBeNull();
  });

  it.each(["bad!!release", "porto/../vienna", "porto release", "ä"])(
    "reports a malformed release %s",
    (release) => {
      const parsed = parseView({ city: "porto", release });
      expect(parsed.view.release).toBeNull();
      expect(parsed.invalid).toEqual({ release });
    },
  );

  it("reports several invalid values at once", () => {
    expect(parseView({ city: "nowhere", area: "x", tree: "y", release: "z!" }).invalid).toEqual({
      city: "nowhere",
      area: "x",
      tree: "y",
      release: "z!",
    });
  });

  it("truncates long queries and ignores non-string and unknown values", () => {
    const parsed = parseView({ q: "a".repeat(200), canopy: "yes", city: 3, extra: "1" });
    expect(parsed.view).toEqual({ ...empty, q: "a".repeat(160) });
    expect(parsed.canonical).toBe(false);
    expect(linkParams({ city: "porto", q: 1, extra: "x", tree: "porto:1" })).toEqual({
      city: "porto",
      tree: "porto:1",
    });
  });

  it("writes back exactly the view it read", () => {
    const raw = {
      city: "geneva",
      q: "Quercus robur",
      area: "6.1,46.1,6.2,46.2",
      tree: "geneva:1",
      release: "geneva-a3456b2d943dc57d",
      canopy: "1",
    };
    expect(viewParams(parseView(raw).view)).toEqual(raw);
    expect(viewParams(parseView({ city: "notacity", area: "1,2,3" }).view)).toEqual({
      city: defaultCity,
    });
  });
});

describe("release ownership", () => {
  it("reads the inventory from a release identifier", () => {
    expect(releaseDataset("rotterdam-c7e7373fa32c6b81")).toBe("rotterdam");
    expect(releaseDataset("luxembourgnational-0123456789abcdef")).toBe("luxembourgnational");
    expect(releaseDataset("nowhere-0123")).toBeNull();
    expect(releaseDataset("rotterdam")).toBeNull();
  });
});
