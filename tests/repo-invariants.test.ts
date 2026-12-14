import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { locations } from "../src/datasets.ts";
import { manifestSchema, measurementSchema, observedAtSchema } from "../src/domain.ts";

const ROOT = resolve(import.meta.dirname, "..");

const tsconfigSchema = z.object({
  compilerOptions: z.record(z.string(), z.unknown()),
});
const oxlintSchema = z.object({
  rules: z.record(z.string(), z.unknown()),
});
const packageJsonSchema = z.object({
  dependencies: z.record(z.string(), z.string()).optional(),
});

function readRepoFile(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), "utf8");
}

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkFiles(full));
    else results.push(full);
  }
  return results;
}

describe("repository architecture and data invariants", () => {
  it("enables React StrictMode in the application entrypoint", () => {
    const main = readRepoFile("src/main.tsx");
    expect(main).toContain("<StrictMode>");
    expect(main).toContain("</StrictMode>");
  });

  it("enables the React Compiler and excludes data directories from Vite watch", () => {
    const viteConfig = readRepoFile("vite.config.ts");
    expect(viteConfig).toMatch(/react\(\{\s*compiler:\s*true\s*\}\)/u);
    expect(viteConfig).toContain("public/data");
    expect(viteConfig).toContain("data/raw");
  });

  it("keeps TypeScript and Oxlint strictness flags enforced", () => {
    const tsconfig = tsconfigSchema.parse(JSON.parse(readRepoFile("tsconfig.json")));
    expect(tsconfig.compilerOptions).toMatchObject({
      strict: true,
      skipLibCheck: false,
      noUncheckedIndexedAccess: true,
      exactOptionalPropertyTypes: true,
      noImplicitReturns: true,
      noFallthroughCasesInSwitch: true,
      allowUnreachableCode: false,
      noUncheckedSideEffectImports: true,
    });

    const oxlint = oxlintSchema.parse(JSON.parse(readRepoFile(".oxlintrc.json")));
    expect(oxlint.rules).toMatchObject({
      "typescript/no-explicit-any": "error",
      "typescript/no-non-null-assertion": "error",
      "typescript/no-unsafe-type-assertion": "error",
      "typescript/no-floating-promises": "error",
      "typescript/no-misused-promises": "error",
      "typescript/switch-exhaustiveness-check": "error",
      "react/rules-of-hooks": "error",
      "react/exhaustive-deps": "error",
    });
  });

  it("keeps search input text at least 16px to prevent iOS focus auto-zoom", () => {
    const css = readRepoFile("src/style.css");
    const match = /\.search-row\s+input\s*\{[^}]*font-size:\s*(\d+)px/su.exec(css);
    expect(match).not.toBeNull();
    expect(Number(match?.[1])).toBeGreaterThanOrEqual(16);
  });

  it("keeps verified asset cache limits bounded", () => {
    const source = readRepoFile("src/verified-asset.ts");
    expect(source).toContain("MAX_BYTES = 32 * 1024 * 1024");
    expect(source).toContain("MAX_ASSET_BYTES = 8 * 1024 * 1024");
    expect(source).toContain("MAX_ENTRIES = 18");
    expect(source).toContain("MAX_PENDING_BYTES = 8 * 1024 * 1024");
    expect(source).toContain("MAX_PENDING_WRITES = 2");
  });

  it("contains no analytics or telemetry dependencies in package.json", () => {
    const pkg = packageJsonSchema.parse(JSON.parse(readRepoFile("package.json")));
    const deps = Object.keys(pkg.dependencies ?? {});
    for (const banned of [
      "google-analytics",
      "@sentry/browser",
      "posthog-js",
      "mixpanel-browser",
      "plausible-tracker",
    ]) {
      expect(deps).not.toContain(banned);
    }
  });

  it("enforces manifest provenance, NOTICE attribution, opaque .bin names, and blocked-source exclusions", () => {
    const manifest = manifestSchema.parse(JSON.parse(readRepoFile("public/data/manifest.json")));
    expect(existsSync(join(ROOT, "public/data", manifest.provenance))).toBe(true);

    const registeredIds = new Set<string>(locations.map((item) => item.id));
    const blockedCandidates = new Set([
      "luxembourg",
      "gdansk",
      "wroclaw",
      "poznan",
      "warsaw",
      "nottingham",
    ]);
    const noticeLower = readRepoFile("NOTICE").toLowerCase();

    const missingMapFiles: string[] = [];
    for (const dataset of manifest.datasets) {
      expect(registeredIds.has(dataset.id)).toBe(true);
      expect(blockedCandidates.has(dataset.id)).toBe(false);
      expect(existsSync(join(ROOT, "public/data", dataset.file))).toBe(true);
      if (dataset.map !== undefined && !existsSync(join(ROOT, "public/data", dataset.map.file))) {
        missingMapFiles.push(dataset.map.file);
      }
      expect(
        noticeLower.includes(dataset.id.toLowerCase()) ||
          noticeLower.includes(dataset.city.toLowerCase()),
      ).toBe(true);
    }
    expect(missingMapFiles).toEqual([]);

    const releaseFiles = walkFiles(join(ROOT, "public/data/releases"));
    const gzipNamedFiles = releaseFiles.filter((file) => file.endsWith(".gz"));
    expect(gzipNamedFiles).toEqual([]);
  });

  it("has no broken local markdown links in README.md or docs/", () => {
    const markdownFiles: string[] = [];
    if (existsSync(join(ROOT, "README.md"))) markdownFiles.push(join(ROOT, "README.md"));
    if (existsSync(join(ROOT, "AGENTS.md"))) markdownFiles.push(join(ROOT, "AGENTS.md"));
    const docsDir = join(ROOT, "docs");
    if (existsSync(docsDir)) {
      markdownFiles.push(...walkFiles(docsDir).filter((file) => file.endsWith(".md")));
    }

    const broken: string[] = [];
    const linkPattern = /\[[^\]]+\]\(([^)]+)\)/gu;
    for (const file of markdownFiles) {
      const content = readFileSync(file, "utf8");
      for (const match of content.matchAll(linkPattern)) {
        const rawTarget = match[1]?.trim() ?? "";
        if (
          rawTarget === "" ||
          rawTarget.startsWith("http://") ||
          rawTarget.startsWith("https://") ||
          rawTarget.startsWith("<http") ||
          rawTarget.startsWith("#") ||
          rawTarget.startsWith("mailto:")
        ) {
          continue;
        }
        const targetPath = rawTarget.split("#")[0] ?? "";
        if (targetPath === "") continue;
        const resolved = resolve(dirname(file), targetPath);
        if (!existsSync(resolved)) {
          broken.push(`${file.slice(ROOT.length + 1)} -> ${rawTarget}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });

  it("rejects implausible observedAt dates and inverted measurement ranges at the schema boundary", () => {
    expect(observedAtSchema.safeParse("1970-01-01").success).toBe(true);
    expect(observedAtSchema.safeParse("2023-10-19").success).toBe(true);
    expect(observedAtSchema.safeParse("2023-10").success).toBe(true);
    expect(observedAtSchema.safeParse("2023").success).toBe(true);
    expect(observedAtSchema.safeParse("0202-05-01").success).toBe(false);
    expect(observedAtSchema.safeParse("0000-01-01").success).toBe(false);
    expect(observedAtSchema.safeParse("2023-02-30").success).toBe(false);
    expect(observedAtSchema.safeParse("2024-05-01 trailing").success).toBe(false);

    expect(measurementSchema.safeParse({ kind: "range", min: 5, max: 10, unit: "m" }).success).toBe(
      true,
    );
    expect(measurementSchema.safeParse({ kind: "range", min: 10, max: 5, unit: "m" }).success).toBe(
      false,
    );
  });
});
