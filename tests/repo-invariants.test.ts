import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import oxlintConfig from "../oxlint.config.ts";
import { packInventory } from "../scripts/pack.ts";
import { observedAtSchema, preparedReleaseSchema, preparedTreeSchema } from "../src/domain.ts";

const ROOT = resolve(import.meta.dirname, "..");

const tsconfigSchema = z.object({
  compilerOptions: z.record(z.string(), z.unknown()),
});
const packageJsonSchema = z.object({
  dependencies: z.record(z.string(), z.string()).optional(),
});

function readRepoFile(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), "utf8");
}

describe("repository architecture and schema invariants", () => {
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

    expect(oxlintConfig.options?.typeAware).toBe(true);
    expect(oxlintConfig.rules).toMatchObject({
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

  it("rejects implausible or invalid observedAt dates across observedAtSchema, prepared schemas, and packInventory", () => {
    expect(observedAtSchema.safeParse("1970-01-01").success).toBe(true);
    expect(observedAtSchema.safeParse("2023-10-19").success).toBe(true);
    expect(observedAtSchema.safeParse("2023-10").success).toBe(true);
    expect(observedAtSchema.safeParse("2023").success).toBe(true);
    expect(observedAtSchema.safeParse("0202-05-01").success).toBe(false);
    expect(observedAtSchema.safeParse("0000-01-01").success).toBe(false);
    expect(observedAtSchema.safeParse("2023-02-30").success).toBe(false);
    expect(observedAtSchema.safeParse("2024-05-01 trailing").success).toBe(false);

    const validTree = {
      dataset: "vienna" as const,
      sourceId: "tree-1",
      idScope: "stable" as const,
      position: [16.37, 48.21] as [number, number],
      tag: null,
      scientificName: "Tilia cordata",
      commonName: null,
      location: null,
      height: { kind: "unknown" as const },
      crown: { kind: "unknown" as const },
      circumference: { kind: "unknown" as const },
      plantingYear: null,
      plantingEstimated: false,
      age: null,
      observedAt: "2023-10-19",
      status: "existing" as const,
    };

    expect(preparedTreeSchema.safeParse(validTree).success).toBe(true);
    expect(preparedTreeSchema.safeParse({ ...validTree, observedAt: null }).success).toBe(true);
    expect(preparedTreeSchema.safeParse({ ...validTree, observedAt: "0202-05-01" }).success).toBe(
      false,
    );
    expect(preparedTreeSchema.safeParse({ ...validTree, observedAt: "2023-02-30" }).success).toBe(
      false,
    );

    const validRelease = {
      version: 1 as const,
      dataset: "vienna" as const,
      release: "vienna-2026-01",
      trees: [validTree],
    };

    expect(preparedReleaseSchema.safeParse(validRelease).success).toBe(true);
    expect(
      preparedReleaseSchema.safeParse({
        ...validRelease,
        trees: [{ ...validTree, observedAt: "0202-05-01" }],
      }).success,
    ).toBe(false);
    expect(
      preparedReleaseSchema.safeParse({
        ...validRelease,
        trees: [{ ...validTree, observedAt: "2023-02-30" }],
      }).success,
    ).toBe(false);

    expect(() =>
      packInventory("vienna", "vienna-test", [{ ...validTree, observedAt: "0202-05-01" }]),
    ).toThrow(/Implausible or invalid observedAt date/u);
    expect(() =>
      packInventory("vienna", "vienna-test", [{ ...validTree, observedAt: "2023-02-30" }]),
    ).toThrow(/Implausible or invalid observedAt date/u);
  });
});
