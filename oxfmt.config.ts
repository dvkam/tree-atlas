import { defineConfig } from "oxfmt";

export default defineConfig({
  ignorePatterns: ["pnpm-lock.yaml", "public/data/**", "data/**", "dist/**"],
});
