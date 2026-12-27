import { locations } from "./src/datasets.ts";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  define: { ATLAS_BUNDLED: true, ATLAS_REGISTERED: JSON.stringify(locations.map((d) => d.id)) },
  server: { watch: { ignored: ["**/.tmp/**", "**/data/raw/**", "**/public/data/**"] } },
  plugins: [react({ compiler: true })],
});
