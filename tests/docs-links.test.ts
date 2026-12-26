import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Every relative Markdown link and heading anchor in README, NOTICE and docs/ must resolve, and
// so must repository paths named in NOTICE and docs/ paths named in code comments.

const ROOT = resolve(import.meta.dirname, "..");

/** Repository access by POSIX path relative to the root, so tests can substitute fixtures. */
type Files = { kind: (path: string) => "file" | "dir" | undefined; read: (path: string) => string };

const repository: Files = {
  kind(path) {
    const full = join(ROOT, path);
    if (!existsSync(full)) return undefined;
    return statSync(full).isDirectory() ? "dir" : "file";
  },
  read: (path) => readFileSync(join(ROOT, path), "utf8"),
};

function fixtureFiles(files: Record<string, string>): Files {
  const paths = Object.keys(files);
  return {
    kind(path) {
      if (files[path] !== undefined) return "file";
      return paths.some((file) => file.startsWith(`${path}/`)) ? "dir" : undefined;
    },
    read(path) {
      const text = files[path];
      if (text === undefined) throw new Error(`No fixture for ${path}`);
      return text;
    },
  };
}

/** Removes fenced code blocks and inline code, whose brackets are not links. */
function prose(markdown: string): string {
  return markdown.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gmu, "").replace(/`[^`\n]*`/gu, "");
}

/** Heading anchors as GitHub generates them, including -1, -2 suffixes for repeats. */
function headingAnchors(markdown: string): Set<string> {
  const anchors = new Set<string>();
  const seen = new Map<string, number>();
  const text = markdown.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gmu, "");
  for (const match of text.matchAll(/^#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/gmu)) {
    const visible = (match[1] ?? "")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, "$1")
      .replace(/<[^>]+>/gu, "")
      .replace(/[`*]/gu, "");
    const base = visible
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
      .replace(/ /gu, "-");
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  for (const match of text.matchAll(/<a\s+(?:name|id)="([^"]+)"/gu)) anchors.add(match[1] ?? "");
  return anchors;
}

/** Link targets of inline links, images and reference definitions. */
function linkTargets(markdown: string): string[] {
  const text = prose(markdown);
  const targets: string[] = [];
  const inline = /!?\[(?:[^[\]]|\[[^\]]*\])*\]\(\s*(<[^>]*>|[^\s)]+)(?:\s+"[^"]*")?\s*\)/gu;
  for (const match of text.matchAll(inline)) targets.push(match[1] ?? "");
  for (const match of text.matchAll(/^ {0,3}\[[^\]]+\]:\s*(<[^>]*>|\S+)/gmu))
    targets.push(match[1] ?? "");
  return targets.map((target) => target.replace(/^<|>$/gu, ""));
}

function isExternal(target: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/iu.test(target);
}

/** Returns "source -> target: reason" for every relative link that does not resolve. */
function brokenLinks(sources: string[], files: Files): string[] {
  const anchorCache = new Map<string, Set<string>>();
  const anchorsOf = (path: string) => {
    let anchors = anchorCache.get(path);
    if (anchors === undefined) {
      anchors = headingAnchors(files.read(path));
      anchorCache.set(path, anchors);
    }
    return anchors;
  };
  const problems: string[] = [];
  for (const source of sources) {
    if (!source.endsWith(".md")) continue;
    for (const target of linkTargets(files.read(source))) {
      if (target === "" || isExternal(target)) continue;
      const [rawPath = "", rawAnchor] = target.split("#", 2);
      const path = decodeURIComponent(rawPath);
      const resolved =
        path === ""
          ? source
          : path.startsWith("/")
            ? posix.normalize(path.slice(1))
            : posix.join(posix.dirname(source), path);
      const kind = resolved.startsWith("..") ? undefined : files.kind(resolved);
      if (kind === undefined) {
        problems.push(`${source} -> ${target}: no such file`);
        continue;
      }
      if (rawAnchor === undefined || kind === "dir" || !resolved.endsWith(".md")) continue;
      const anchor = decodeURIComponent(rawAnchor).toLowerCase();
      if (!anchorsOf(resolved).has(anchor))
        problems.push(`${source} -> ${target}: no such heading`);
    }
  }
  return problems;
}

/** Repository paths written as plain text, as NOTICE does. */
function missingPlainPaths(source: string, files: Files): string[] {
  const text = files.read(source);
  const paths = text.match(/(?<![\w/.-])(?:docs|public|src|scripts|tests)\/[\w./@-]*\w/gu) ?? [];
  return paths
    .filter((path) => files.kind(path) === undefined)
    .map((path) => `${source} -> ${path}: no such file`);
}

/** docs/*.md paths mentioned in code comments, e.g. "see docs/source-apis/valencia.md". */
function missingDocMentions(source: string, files: Files): string[] {
  const mentions = files.read(source).match(/(?<![\w/.-])docs\/[\w./-]+\.md(?:#[\w-]+)?/gu) ?? [];
  return mentions.flatMap((mention) => {
    const [path = "", anchor] = mention.split("#", 2);
    if (files.kind(path) === undefined) return [`${source} -> ${mention}: no such file`];
    if (anchor !== undefined && !headingAnchors(files.read(path)).has(anchor))
      return [`${source} -> ${mention}: no such heading`];
    return [];
  });
}

function walk(directory: string, accept: (name: string) => boolean): string[] {
  return readdirSync(join(ROOT, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = posix.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "fixtures" ? [] : walk(path, accept);
    return accept(entry.name) ? [path] : [];
  });
}

describe("documentation links", () => {
  const markdown = [
    "README.md",
    "backend/README.md",
    ...walk("docs", (name) => name.endsWith(".md")),
  ];

  it("finds the documents it is meant to check", () => {
    expect(markdown).toContain("docs/source-apis/index.md");
    expect(markdown).toContain("docs/architecture.md");
  });

  it("resolves every relative link and heading anchor in both READMEs and docs", () => {
    expect(brokenLinks(markdown, repository)).toEqual([]);
  });

  it("resolves every repository path named in NOTICE", () => {
    expect(missingPlainPaths("NOTICE", repository)).toEqual([]);
  });

  it("resolves every docs path named in code and tests", () => {
    // This file is excluded: its fixtures name missing paths on purpose.
    const code = ["src", "scripts", "tests"]
      .flatMap((directory) => walk(directory, (name) => /\.(?:ts|tsx|mjs)$/u.test(name)))
      .filter((path) => path !== "tests/docs-links.test.ts");
    expect(code.flatMap((source) => missingDocMentions(source, repository))).toEqual([]);
  });
});

describe("link checker", () => {
  const files = fixtureFiles({
    "guide/a.md": [
      "# Start",
      "## Data corrections — 15 December 2026",
      "## Repeat",
      "## Repeat",
      "### 5. Deploy",
      "[ok](b.md) [ok](b.md#licence-and-implementation) [ok](#repeat-1) [ok](#5-deploy)",
      "[ok](#data-corrections--15-december-2026) [ok](../tools) [ok](https://example.org/x.md)",
      "[missing file](c.md) [missing anchor](b.md#licence) [outside](../../x.md)",
      "```",
      "[ignored in a code block](nowhere.md)",
      "```",
      "`[ignored inline](nowhere.md)`",
      "[ref]: d.md",
    ].join("\n"),
    "guide/b.md": "# B\n\n## Licence and `implementation`\n",
    "tools/run.ts": "// see guide/a.md\n",
    NOTICE: "Retrieval details are in public/data/manifest.json.\n",
  });

  it("reports missing files, missing anchors and links outside the repository", () => {
    expect(brokenLinks(["guide/a.md"], files)).toEqual([
      "guide/a.md -> c.md: no such file",
      "guide/a.md -> b.md#licence: no such heading",
      "guide/a.md -> ../../x.md: no such file",
      "guide/a.md -> d.md: no such file",
    ]);
  });

  it("reports plain repository paths and docs mentions that do not exist", () => {
    expect(missingPlainPaths("NOTICE", files)).toEqual([
      "NOTICE -> public/data/manifest.json: no such file",
    ]);
    const code = fixtureFiles({
      "src/a.ts": "// docs/gone.md and docs/here.md#nope and docs/here.md#here",
      "docs/here.md": "# Here\n",
    });
    expect(missingDocMentions("src/a.ts", code)).toEqual([
      "src/a.ts -> docs/gone.md: no such file",
      "src/a.ts -> docs/here.md#nope: no such heading",
    ]);
  });
});
