import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";

// What the catalogue publishes must agree with what NOTICE and the source register say about it,
// and nothing from a withheld source may be published. Each check is a pure function over its
// inputs, so the second describe block can prove it fails on altered copies.

const ROOT = resolve(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

/** Registered locations without verified access or redistribution terms. */
const WITHHELD = ["luxembourg", "gdansk", "wroclaw", "poznan", "warsaw"];

// Deliberately looser than the app's manifestSchema: ids are plain strings so a copy can carry a
// withheld id that the app's enum would reject before the check runs.
const catalogueSchema = z.object({
  provenance: z.string(),
  datasets: z.array(
    z.object({
      id: z.string(),
      release: z.string(),
      count: z.number().int(),
      locatedCount: z.number().int().optional(),
      fetchedAt: z.string(),
      attribution: z.string().min(1),
      license: z.string().min(1),
      licenseUrl: z.string().min(1),
    }),
  ),
});
type Catalogue = z.infer<typeof catalogueSchema>;

/** NOTICE entries: a paragraph whose first line is an inventory id, followed by "Key: value". */
function noticeEntries(notice: string): Map<string, string[]> {
  const entries = new Map<string, string[]>();
  for (const block of notice.split(/\n[ \t]*\n/u)) {
    const [first = "", ...lines] = block.trim().split("\n");
    if (!/^[a-z]+$/u.test(first) || !lines.some((line) => line.startsWith("Attribution: ")))
      continue;
    if (entries.has(first)) throw new Error(`NOTICE lists ${first} twice`);
    entries.set(first, lines);
  }
  return entries;
}

function attributionProblems(catalogue: Catalogue, notice: string): string[] {
  const entries = noticeEntries(notice);
  const problems: string[] = [];
  for (const dataset of catalogue.datasets) {
    const lines = entries.get(dataset.id);
    if (lines === undefined) {
      problems.push(`${dataset.id}: no NOTICE entry`);
      continue;
    }
    const expected: [string, string][] = [
      ["Attribution: ", dataset.attribution],
      ["Licence: ", dataset.license],
      ["Licence URL: ", dataset.licenseUrl],
    ];
    for (const [key, value] of expected) {
      const found = lines.filter((line) => line.startsWith(key));
      if (found.length !== 1 || found[0] !== key + value)
        problems.push(`${dataset.id}: NOTICE ${key.trim()} ${JSON.stringify(found)} ≠ ${value}`);
    }
  }
  const published = new Set(catalogue.datasets.map((dataset) => dataset.id));
  for (const id of entries.keys())
    if (!published.has(id)) problems.push(`${id}: NOTICE entry for an unpublished inventory`);
  return problems;
}

type Releases = { directories: string[]; datasetIds: Map<string, string> };

function withheldProblems(
  catalogue: Catalogue,
  releases: Releases,
  provenanceBlocked: string[],
): string[] {
  const problems: string[] = [];
  for (const dataset of catalogue.datasets)
    if (WITHHELD.includes(dataset.id)) problems.push(`${dataset.id}: in the manifest`);
  for (const directory of releases.directories) {
    const prefix = WITHHELD.find((id) => new RegExp(`^${id}-[0-9a-f]{16}$`, "u").test(directory));
    if (prefix !== undefined) problems.push(`${prefix}: release directory ${directory}`);
    const id = releases.datasetIds.get(directory);
    if (id !== undefined && WITHHELD.includes(id))
      problems.push(`${id}: dataset.json in ${directory}`);
  }
  // The provenance list must name exactly the withheld sources that a downloader touches.
  const expectedBlocked = WITHHELD.toSorted();
  if (JSON.stringify(provenanceBlocked.toSorted()) !== JSON.stringify(expectedBlocked))
    problems.push(`provenance blocked list ${JSON.stringify(provenanceBlocked)} ≠ withheld list`);
  return problems;
}

/**
 * Release files keep opaque names: static hosts must not treat stored gzip bytes as
 * Content-Encoding, so compressed assets are .bin and metadata is plain .json.
 */
const RELEASE_FILE =
  /^(?:(?:dataset|provenance|report|[a-z]+)\.json|(?:detail-\d+|mapleaf-\d+|map|geometry|index|text)\.bin)$/u;

function releaseFileProblems(paths: string[]): string[] {
  return paths.filter((path) => {
    const parts = path.split("/");
    return parts.length !== 2 || !RELEASE_FILE.test(parts[1] ?? "");
  });
}

/** The published-inventory table in docs/source-apis/index.md must equal the manifest. */
function registerProblems(catalogue: Catalogue, register: string): string[] {
  const rows = new Map<string, string[]>();
  for (const line of register.split("\n")) {
    const id = /^\| \[[^\]]+\]\(([a-z]+)\.md\)/u.exec(line)?.[1];
    if (id === undefined) continue;
    rows.set(
      id,
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
  }
  const number = (value: number) => value.toLocaleString("en-GB");
  const problems: string[] = [];
  let total = 0;
  let located = 0;
  for (const dataset of catalogue.datasets) {
    const withPosition = dataset.locatedCount ?? dataset.count;
    total += dataset.count;
    located += withPosition;
    const row = rows.get(dataset.id);
    if (row === undefined) {
      problems.push(`${dataset.id}: no register row`);
      continue;
    }
    const expected = [
      number(dataset.count),
      number(dataset.count - withPosition),
      dataset.license,
      dataset.fetchedAt.slice(0, 10),
      `\`${dataset.release}\``,
    ];
    const actual = row.slice(2, 7);
    if (JSON.stringify(actual) !== JSON.stringify(expected))
      problems.push(
        `${dataset.id}: register ${JSON.stringify(actual)} ≠ ${JSON.stringify(expected)}`,
      );
  }
  const totals = `**${number(total)} records**: ${number(located)} with a position and ${number(total - located)} without`;
  if (!register.includes(totals)) problems.push(`register total line should read: ${totals}`);
  const notPublished = register.slice(register.indexOf("## Not published"));
  for (const id of WITHHELD)
    if (!notPublished.includes(`](${id}.md)`)) problems.push(`${id}: missing from Not published`);
  return problems;
}

function repositoryReleases(): Releases & { files: string[] } {
  const base = join(ROOT, "public/data/releases");
  const directories = readdirSync(base);
  const datasetIds = new Map<string, string>();
  const files: string[] = [];
  for (const directory of directories) {
    for (const entry of readdirSync(join(base, directory), { withFileTypes: true }))
      files.push(
        entry.isDirectory() ? `${directory}/${entry.name}/` : `${directory}/${entry.name}`,
      );
    const dataset = z
      .object({ id: z.string() })
      .parse(JSON.parse(read(`public/data/releases/${directory}/dataset.json`)));
    datasetIds.set(directory, dataset.id);
  }
  return { directories, datasetIds, files };
}

const catalogue = catalogueSchema.parse(JSON.parse(read("public/data/manifest.json")));
const notice = read("NOTICE");
const register = read("docs/source-apis/index.md");
const provenanceBlocked = z
  .object({ blocked: z.array(z.object({ id: z.string() })) })
  .parse(JSON.parse(read(`public/data/${catalogue.provenance}`)))
  .blocked.map((entry) => entry.id);

describe("published catalogue", () => {
  const releases = repositoryReleases();

  it("credits every inventory in NOTICE with the manifest's exact attribution and licence", () => {
    expect(catalogue.datasets).toHaveLength(330);
    expect(attributionProblems(catalogue, notice)).toEqual([]);
  });

  it("publishes nothing from a withheld source", () => {
    expect(releases.directories.length).toBeGreaterThanOrEqual(catalogue.datasets.length);
    expect(withheldProblems(catalogue, releases, provenanceBlocked)).toEqual([]);
  });

  it("names every release file opaquely", () => {
    expect(releases.files.length).toBeGreaterThan(60_000);
    expect(releaseFileProblems(releases.files)).toEqual([]);
  });

  it("keeps the source register's table equal to the manifest", () => {
    expect(registerProblems(catalogue, register)).toEqual([]);
  });
});

describe("catalogue checks reject altered copies", () => {
  // Fixtures are generated from the manifest, so these cases do not depend on the real files.
  const fixtureNotice = (copy: Catalogue) =>
    `${copy.datasets
      .map((dataset) =>
        [
          dataset.id,
          `Attribution: ${dataset.attribution}`,
          `Licence: ${dataset.license}`,
          `Licence URL: ${dataset.licenseUrl}`,
        ].join("\n"),
      )
      .join("\n\n")}\n`;
  const fixtureRegister = (copy: Catalogue) => {
    const number = (value: number) => value.toLocaleString("en-GB");
    let total = 0;
    let located = 0;
    const rows = copy.datasets.map((dataset) => {
      const withPosition = dataset.locatedCount ?? dataset.count;
      total += dataset.count;
      located += withPosition;
      const cells = [
        `[${dataset.id}](${dataset.id}.md)`,
        "Country",
        number(dataset.count),
        number(dataset.count - withPosition),
        dataset.license,
        dataset.fetchedAt.slice(0, 10),
        `\`${dataset.release}\``,
      ];
      return `| ${cells.join(" | ")} |`;
    });
    return [
      `**${number(total)} records**: ${number(located)} with a position and ${number(total - located)} without`,
      ...rows,
      "## Not published",
      ...WITHHELD.map((id) => `| [${id}](${id}.md) |`),
    ].join("\n");
  };
  const noticeCopy = fixtureNotice(catalogue);
  const registerCopy = fixtureRegister(catalogue);
  const first = catalogue.datasets[0];
  if (first === undefined) throw new Error("Empty manifest");
  const altered = (change: Partial<Catalogue["datasets"][number]>): Catalogue => ({
    ...catalogue,
    datasets: [{ ...first, ...change }, ...catalogue.datasets.slice(1)],
  });

  it("accepts the unaltered fixtures", () => {
    expect(attributionProblems(catalogue, noticeCopy)).toEqual([]);
    expect(registerProblems(catalogue, registerCopy)).toEqual([]);
  });

  it("reports a changed attribution, licence or licence URL", () => {
    expect(attributionProblems(altered({ attribution: "Stadt Wien" }), noticeCopy)).toHaveLength(1);
    expect(attributionProblems(altered({ license: "CC BY 3.0" }), noticeCopy)).toHaveLength(1);
    expect(
      attributionProblems(altered({ licenseUrl: "https://example.org/" }), noticeCopy),
    ).toHaveLength(1);
  });

  it("reports an attribution that only appears inside a longer line", () => {
    const longer = noticeCopy.replace(
      `Attribution: ${first.attribution}\n`,
      `Attribution: ${first.attribution}, and partners\n`,
    );
    expect(longer).not.toBe(noticeCopy);
    expect(attributionProblems(catalogue, longer)).toEqual([
      `${first.id}: NOTICE Attribution: ${JSON.stringify([`Attribution: ${first.attribution}, and partners`])} ≠ ${first.attribution}`,
    ]);
  });

  it("reports missing and stale NOTICE entries", () => {
    const withoutFirst = noticeCopy.replace(`${first.id}\nAttribution:`, "Attribution:");
    expect(attributionProblems(catalogue, withoutFirst)).toEqual([`${first.id}: no NOTICE entry`]);
    const stale = `${noticeCopy}\nwarsaw\nAttribution: Miasto Stołeczne Warszawa\n`;
    expect(attributionProblems(catalogue, stale)).toEqual([
      "warsaw: NOTICE entry for an unpublished inventory",
    ]);
  });

  it("reports a withheld id in the manifest, a release directory or a dataset file", () => {
    const releases = { directories: [], datasetIds: new Map<string, string>() };
    expect(withheldProblems(altered({ id: "poznan" }), releases, provenanceBlocked)).toEqual([
      "poznan: in the manifest",
    ]);
    const directory = {
      directories: ["gdansk-0123456789abcdef"],
      datasetIds: new Map<string, string>(),
    };
    expect(withheldProblems(catalogue, directory, provenanceBlocked)).toEqual([
      "gdansk: release directory gdansk-0123456789abcdef",
    ]);
    const renamed = {
      directories: ["vienna-0123456789abcdef"],
      datasetIds: new Map([["vienna-0123456789abcdef", "warsaw"]]),
    };
    expect(withheldProblems(catalogue, renamed, provenanceBlocked)).toEqual([
      "warsaw: dataset.json in vienna-0123456789abcdef",
    ]);
    // luxembourgnational shares a prefix with a withheld id and is published legitimately.
    const national = {
      directories: ["luxembourgnational-bb25f2eb9611f7ab"],
      datasetIds: new Map<string, string>(),
    };
    expect(withheldProblems(catalogue, national, provenanceBlocked)).toEqual([]);
    expect(withheldProblems(catalogue, releases, ["luxembourg"])).toHaveLength(1);
  });

  it("reports compressed or unexpected file names", () => {
    expect(
      releaseFileProblems([
        "vienna-0123456789abcdef/detail-0.bin",
        "vienna-0123456789abcdef/detail-0.bin.gz",
        "vienna-0123456789abcdef/index.json.gz",
        "vienna-0123456789abcdef/trees.geojson",
        "vienna-0123456789abcdef/nested/",
      ]),
    ).toEqual([
      "vienna-0123456789abcdef/detail-0.bin.gz",
      "vienna-0123456789abcdef/index.json.gz",
      "vienna-0123456789abcdef/trees.geojson",
      "vienna-0123456789abcdef/nested/",
    ]);
  });

  it("reports a register row or total that differs from the manifest", () => {
    expect(registerProblems(altered({ count: first.count + 1 }), registerCopy)).toHaveLength(2);
    expect(registerProblems(altered({ license: "CC0" }), registerCopy)).toHaveLength(1);
    expect(
      registerProblems(altered({ release: `${first.id}-0000000000000000` }), registerCopy),
    ).toHaveLength(1);
    const withoutWithheld = registerCopy.replace("](gdansk.md)", "](gdansk-note.md)");
    expect(registerProblems(catalogue, withoutWithheld)).toEqual([
      "gdansk: missing from Not published",
    ]);
    const withoutRow = registerCopy
      .split("\n")
      .filter((line) => !line.startsWith(`| [`) || !line.includes(`](${first.id}.md)`))
      .join("\n");
    expect(registerProblems(catalogue, withoutRow)).toEqual([`${first.id}: no register row`]);
  });
});

it("uses only the licensed Nottingham service and layer 63", () => {
  const dataset = catalogue.datasets.find((d) => d.id === "nottingham");
  expect(dataset?.license).toBe("Open Government Licence v3.0");
  const evidence = z
    .object({ requests: z.array(z.object({ url: z.url() })).min(6) })
    .parse(JSON.parse(read(`public/data/releases/${dataset?.release}/provenance.json`)));
  const allowed = new Set([
    "https://www.arcgis.com/sharing/rest/content/items/854f59402043403eabce650cc7ab1150",
  ]);
  const base =
    "https://services.arcgis.com/yvqphKcf9bBSnjX1/arcgis/rest/services/Trees__NCC_Maintained_/FeatureServer";
  for (const suffix of ["", "/63", "/63/query"]) allowed.add(base + suffix);
  expect(new Set(evidence.requests.map(({ url }) => url.split("?")[0]))).toEqual(allowed);
});
