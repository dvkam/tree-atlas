import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as router from "@tanstack/react-router";
import { StrictMode } from "react";
import { resolveConfig } from "vite";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import oxlintConfig from "../oxlint.config.ts";
import viteConfig from "../vite.config.ts";

const ROOT = resolve(import.meta.dirname, "..");

const tsconfigSchema = z.object({
  compilerOptions: z.record(z.string(), z.unknown()),
});
const packageJsonSchema = z.object({
  dependencies: z.record(z.string(), z.string()),
});

function readRepoFile(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), "utf8");
}

describe("repository architecture", () => {
  it("renders the application under React StrictMode", async () => {
    const render = vi.fn<(root: unknown) => void>();
    vi.doMock("@tanstack/react-router", () => ({ ...router, createRouter: () => ({}) }));
    vi.doMock("react-dom/client", () => ({ createRoot: () => ({ render }) }));
    vi.doMock("../src/app.tsx", () => ({ App: () => null }));
    vi.stubGlobal("document", { getElementById: () => ({}) });
    vi.stubGlobal("window", { location: { pathname: "/" } });
    try {
      await import("../src/main.tsx");
      expect(render).toHaveBeenCalledWith(expect.objectContaining({ type: StrictMode }));
    } finally {
      vi.unstubAllGlobals();
      vi.doUnmock("@tanstack/react-router");
      vi.doUnmock("react-dom/client");
      vi.doUnmock("../src/app.tsx");
    }
  });

  it("enables the React Compiler and excludes data directories from Vite watch", async () => {
    const config = await resolveConfig({ ...viteConfig, configFile: false }, "serve");
    expect(config.plugins.map((plugin) => plugin.name)).toContain("vite:react-compiler");
    expect(config.server.watch?.ignored).toEqual(
      expect.arrayContaining(["**/public/data/**", "**/data/raw/**"]),
    );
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

  it("excludes known analytics and telemetry clients from runtime dependencies", () => {
    const pkg = packageJsonSchema.parse(JSON.parse(readRepoFile("package.json")));
    const deps = Object.keys(pkg.dependencies);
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
});
