# Tree Atlas

Static multi-city European tree inventory explorer with an optional Copernicus 2021 canopy overlay.

[Open Tree Atlas](https://dvkam.github.io/tree-atlas/)

## Commands

```sh
pnpm install --frozen-lockfile
pnpm dev          # local dev server
pnpm check        # TypeScript, Oxlint, Oxfmt, Vitest
pnpm build        # data-budget check, typecheck, Vite production build
pnpm test:e2e     # Playwright browser journeys (run after pnpm build)
pnpm data:download
pnpm data:prepare
```

Code is MIT licensed; dataset licences and attribution live in [NOTICE](NOTICE) and [public/data/manifest.json](public/data/manifest.json).
