import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    // Real catalogue tests retain large indexes; bound CI memory rather than CPU-count fan-out.
    maxWorkers: 2,
    // Type-level contracts (*.test-d.ts) fail `pnpm test`, not only `pnpm typecheck`.
    typecheck: {
      enabled: true,
      include: ["tests/**/*.test-d.ts"],
      tsconfig: "./tsconfig.json",
    },
  },
});
