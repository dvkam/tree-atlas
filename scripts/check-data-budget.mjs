import { dataBudget } from "./data-budget.ts";

const { bytes, limit, exceeded } = await dataBudget("public");
if (exceeded)
  throw new Error(
    `Public data uses ${bytes} bytes and exceeds the GitHub Pages budget. Move data hosting before adding this release; do not delete published snapshots.`,
  );
console.log(
  `Public assets: ${(bytes / 1_000_000).toFixed(1)} MB of the ${limit / 1_000_000} MB data budget.`,
);
