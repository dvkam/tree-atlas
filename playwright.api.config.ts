import { defineConfig } from "@playwright/test";

// Point this suite at a running Rust service with STATIC_DIR set to the API build.
export default defineConfig({
  testDir: "./tests/api-browser",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: "http://127.0.0.1:" + (process.env["ATLAS_TEST_PORT"] ?? "8080"),
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
    reducedMotion: "reduce",
  },
});
