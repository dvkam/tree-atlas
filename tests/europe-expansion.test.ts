import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";

// The register is a dated audit. New inventories can ship without rewriting that history.
const file = (path: string) => resolve(import.meta.dirname, "..", path);
const read = (path: string): unknown => JSON.parse(readFileSync(file(path), "utf8"));
const url = z.url({ protocol: /^https$/u });
const text = z.string().trim().min(1);
const record = z.object({
  countryCode: z.string().regex(/^[A-Z]{2}$/u),
  country: text,
  city: text,
  localName: text,
  region: z.enum(["Europe", "extended"]),
  checkedAt: z.literal("2026-12-26"),
  status: z.enum(["published", "pilot", "candidate", "hold", "lead"]),
  priority: z.int().min(1).max(3).nullable(),
  access: z.enum([
    "release",
    "full",
    "sample",
    "count",
    "metadata",
    "viewer",
    "directory",
    "failed",
  ]),
  releaseIds: z.array(z.string().regex(/^[a-z]+-[0-9a-f]{16}$/u)),
  publisher: text,
  sourceUrl: url,
  distributionUrl: url.nullable(),
  scope: text,
  count: z.int().positive().nullable(),
  identity: text.nullable(),
  geometry: text.nullable(),
  encoding: text.nullable(),
  license: text.nullable(),
  licenseUrl: url.nullable(),
  attribution: text.nullable(),
  reuse: text,
  evidence: text,
  next: text,
  relatedUrls: z.array(url),
});
const rows = record.array().parse(read("docs/expansion/europe.json"));
const codes = (subset: typeof rows) =>
  subset
    .map((row) => row.countryCode)
    .sort()
    .join(" ");

describe("European capital register on 26 December 2026", () => {
  it("covers the European states and the additional cases once each", () => {
    expect(codes(rows.filter((r) => r.region === "Europe"))).toBe(
      "AD AL AT BA BE BG BY CH CZ DE DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM UA VA",
    );
    expect(codes(rows.filter((r) => r.region === "extended"))).toBe("AM AZ CY GE KZ TR XK");
    expect(new Set(rows.map((r) => r.city)).size).toBe(rows.length);
  });

  it("keeps the country table and its source references aligned with the register", () => {
    const lines = readFileSync(file("docs/expansion/europe.md"), "utf8").split("\n");
    const table = lines
      .filter((line) => /\]\[[A-Z]{2}\]/u.test(line))
      .map((line) =>
        line
          .split("|")
          .slice(1, 5)
          .map((cell) => cell.trim()),
      );
    expect(table).toEqual(
      rows.map((row) => [
        row.country,
        `[${row.city}][${row.countryCode}]`,
        row.status.charAt(0).toUpperCase() + row.status.slice(1),
        String(row.priority ?? "—"),
      ]),
    );
    for (const row of rows) {
      const link =
        row.status === "published"
          ? `../source-apis/${row.releaseIds[0]?.split("-")[0]}.md`
          : row.sourceUrl;
      expect(lines).toContain(`[${row.countryCode}]: ${link}`);
    }
  });

  it("distinguishes releases, acquisition tests and unverified leads", () => {
    expect(codes(rows.filter((r) => r.status === "published"))).toBe("AT BE CH DE ES FR GB NL PT");
    expect(codes(rows.filter((r) => r.status === "pilot"))).toBe("DK FI LV SK");
    for (const row of rows) {
      const published = row.status === "published";
      expect(row.access === "release").toBe(published);
      expect(row.priority === null).toBe(published);
      expect(row.releaseIds.length > 0).toBe(published || row.status === "pilot");
      const measured = ["release", "full", "sample", "count"].includes(row.access);
      expect(row.count !== null).toBe(measured);
    }
    for (const row of rows.filter((entry) => entry.count !== null)) {
      expect([row.distributionUrl, row.identity, row.geometry, row.encoding]).not.toContain(null);
    }
    for (const row of rows.filter((entry) =>
      ["published", "pilot", "candidate"].includes(entry.status),
    )) {
      expect([row.license, row.licenseUrl, row.attribution]).not.toContain(null);
      expect(row.reuse).not.toBe("Unverified");
    }
  });

  it("matches the dated catalogue and the local expansion when available", () => {
    const provenance = z.object({ sources: z.array(z.object({ id: text, count: z.int() })) });
    const data = (id: string) =>
      z
        .object({
          id: text,
          city: text,
          country: text,
          release: text,
          count: z.int(),
          license: text,
          attribution: text,
          sourceUrl: url,
        })
        .parse(read(`public/data/releases/${id}/dataset.json`));
    const baseline =
      "public/data/provenance/1f0afc15b9e71c116c4e18d23079774e94396dcdfcb88a69bbcddb05723501ca.json";
    const expanded =
      "public/data/provenance/ecc75c08d4239aff18725d6d0c5fca86bbc4282ad06b8ae0cdf47571d09a3978.json";
    const live = provenance.parse(read(baseline)).sources;
    const hasExpansion = existsSync(file(expanded));
    const sources = hasExpansion ? provenance.parse(read(expanded)).sources : live;
    expect(live).toHaveLength(44);
    expect(live.reduce((sum, item) => sum + item.count, 0)).toBe(7_613_318);
    expect(sources).toEqual(expect.arrayContaining(live));
    expect(
      sources
        .filter((item) => !live.some((old) => old.id === item.id))
        .map((item) => item.id)
        .sort(),
    ).toEqual(hasExpansion ? ["copenhagen", "helsinki", "nottingham"] : []);
    expect(sources.reduce((sum, item) => sum + item.count, 0)).toBe(
      hasExpansion ? 7_748_187 : 7_613_318,
    );
    const current = z
      .object({ datasets: z.array(z.object({ id: text, count: z.int(), release: text })) })
      .parse(read("public/data/manifest.json"));
    const available = rows.filter(
      (row) => row.status === "published" || (hasExpansion && row.status === "pilot"),
    );
    for (const row of available) {
      const entries = row.releaseIds.map(data);
      expect(entries.map((entry) => entry.release)).toEqual(row.releaseIds);
      expect(entries.slice(1).map((entry) => entry.id)).toEqual(
        row.city === "London" ? ["camden"] : [],
      );
      expect(entries[0]).toMatchObject({
        city:
          row.city === "Riga"
            ? "Riga protected trees"
            : row.city === "Brussels"
              ? "Brussels remarkable trees"
              : row.city,
        country: row.country,
        sourceUrl: row.sourceUrl,
        count: row.count,
        license: row.license,
        attribution: row.attribution,
      });
      for (const entry of entries) {
        if (row.status === "pilot") {
          expect(current.datasets).toContainEqual({
            id: entry.id,
            count: entry.count,
            release: entry.release,
          });
          continue;
        }
        expect(live).toContainEqual({
          id: entry.id,
          count: entry.count,
        });
      }
    }
  });
});
