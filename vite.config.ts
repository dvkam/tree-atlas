import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "/",
  server: {
    watch: { ignored: ["**/.tmp/**", "**/data/raw/**", "**/public/data/**", "**/backend/**"] },
    proxy: { "/api": "http://127.0.0.1:8080" },
  },
  plugins: [react({ compiler: true })],
});
