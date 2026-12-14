# Air.io agent navigation

Start with the relevant row. Read the linked files and follow imports from there. Search `STATUS.md` for the task or build SHA when you need project history.

| Task | First files |
| --- | --- |
| Screen or navigation | `packages/app/src/Shell.tsx`, `packages/app/src/shell/views.ts` |
| Route preview or economics | `packages/app/src/routes/helpers.ts`, `packages/sim/src/route/liveModel.ts`, `packages/sim/src/route/preview.test.ts` |
| Game rules or time | `packages/sim/src/commands.ts`, `packages/sim/src/index.ts`, `packages/app/src/sim/realBridge.ts` |
| Browser vs. desktop saves | `packages/app/src/platform/web.ts`, `packages/app/src/platform/desktop.ts`, `packages/desktop/src/saves.ts` |
| Save format or migration | `packages/app/src/save/saves.ts`, `packages/sim/src/serialize.ts` |
| Catalog or shared types | `packages/data/src/index.ts`, `packages/contracts/src/index.ts` |

When the next file is unclear, run `node scripts/dep-map.mjs` for help. Queries use the current checkout and default to eight results. `find` searches paths. Use `rg` for specific symbols, especially when a package index re-exports many modules. Dependency queries use the TypeScript installed by `pnpm install`.

`trace` follows static imports. For the game loop, use `node scripts/dep-map.mjs trace Shell.tsx packages/sim/src/index.ts --via realBridge.ts`. The [engineering map](docs/architecture/air-io-engineering-map.html) is optional reference material.
