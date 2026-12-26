import { build } from "vite";

process.env.VITE_INVENTORY_API = "1";
await build();
await import("./api-profiles.ts");
