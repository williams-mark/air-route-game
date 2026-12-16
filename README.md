# Air.io

Air.io is a single-player airline management game with a pausable, real-time simulation. The browser and Electron desktop builds share the same React renderer and TypeScript simulation.

## Start here

Base new work on `main`. For a tester report, get the build SHA from **Settings** and check the matching ref. See [STATUS.md](STATUS.md) for current work and known issues and [CLAUDE.md](CLAUDE.md) for repository conventions.

| If you're changing… | Start in |
| --- | --- |
| Screens, navigation, or UI state | [Shell.tsx](packages/app/src/Shell.tsx), [views](packages/app/src/views/), [view registry](packages/app/src/shell/views.ts) |
| Route editing, previews, or actual route economics | [Route UI](packages/app/src/routes/), [command validation](packages/sim/src/commands.ts), [live route model](packages/sim/src/route/liveModel.ts) |
| Gameplay rules, the clock, or the daily simulation | [Simulation entry point](packages/sim/src/index.ts), [renderer bridge](packages/app/src/sim/realBridge.ts) |
| Airports, aircraft, or shared types | [Data](packages/data/src/), [source notes](packages/data/SOURCES.md), [contracts](packages/contracts/src/index.ts) |
| Saves or Electron-specific behavior | [Save workflow](packages/app/src/save/), [save format](packages/sim/src/serialize.ts), [platform adapters](packages/app/src/platform/), [desktop host](packages/desktop/src/) |

The [interactive engineering map](docs/architecture/air-io-engineering-map.html) expands this index into architecture trees, build targets, runtime flows, and the branch inventory. On GitHub, download the HTML file and open it locally. Its source links and branch counts reflect the snapshot at [`b4caab6`](https://github.com/williams-mark/air-route-game/commit/b4caab683671a6d4ba57a34634cae855a5fef757) on Dec 14, 2026.

## Run and verify

Use Node 22 and pnpm 10.28.0 from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

The workspace check is `pnpm typecheck && pnpm test && pnpm build`. See [DEPLOY.md](DEPLOY.md) for web and single-file builds, the [desktop README](packages/desktop/README.md) for Electron and Steam, and [QA.md](QA.md) for additional checks.
