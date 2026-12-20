# Agent backlog (running log)

Started 20 Dec 2026 (session claude/inspiring-dirac-q8tv8h). Improvements found but not done for lack of time or tokens.

Each item has an owner:
- **Astra 6.2** items are self-contained and safe for an Astra 6.2 agent.
- **Claude (Opus)** items are kept for a Claude session, because they touch the sim's balance, determinism or saved data, or because they need design judgement.

Rules for whoever picks an item up:
- Read CLAUDE.md and STATUS.md first.
- Keep `pnpm typecheck && pnpm test && pnpm build` green and run the e2e suite (`pnpm --filter @arg/app e2e`).
- Strike the item through here with the commit hash when it is done.

| # | Item | Where | Owner | Notes |
|---|---|---|---|---|
| 1 | Check the new title and setup screens in the hall and classic looks (`?skin=hall`, `?skin=classic`) and give them look-appropriate styling | `save/title.css` | Astra 6.2 | Only the model look was screenshotted. The CSS falls back to `--accent` and `--text` where the model's `--coral` and `--edge` are missing. |
| 2 | Classic look, below 561 px: "Competitors" is clipped in the 48 px side rail | classic toolbar | Astra 6.2 | Older than this branch. Needs a second, shorter label. |
| 3 | Toy planes cost about 5 ms a frame at about 400 aircraft; cache the polygons per camera when fleets grow | `map/layers.ts` | Claude (Opus) | Performance plus globe projection; easy to break the look. |
| 4 | DAR and ABJ world-field rivals start with 0 routes (no eligible markets under the equal-start fleet cap or before it) | `sim/rivals/engine.ts` `seedOwn` | Claude (Opus) | Balance and determinism. Predates the equal-start change. |
| 5 | Rivals lease, while the player owns 8 aircraft. Decide whether rivals should start owning a comparable fleet | sim rivals | Claude (Opus) | Waiting on owner question 3. |
| 6 | Title globe: draw land that crosses the horizon by clipping each ring at the limb, rather than pushing far-side points onto the rim | `save/TitleGlobe.tsx` | Astra 6.2 | It looks right at the current size; a true clip is cleaner on huge screens. |
| 7 | ~~Map credit line ("Geometry: US Census…") is half hidden behind the time pill on phones~~ Done: one line under the time pill on phones, playtest round 2. | `views/MapView.tsx`, shell.css | Astra 6.2 | Move it to the top left on narrow screens, or into Settings › About. |
| 8 | ~~Touch affordance for the market fare~~ Withdrawn: playtest round 1 misread market-fare placeholders as fares, so the placeholders went back to "req." and "–". If a market-fare hint returns, show it as a muted chip and never as a placeholder | `routes/RouteCreator.tsx` FareStrip | — | Superseded by 0beea4e. |
| 9 | The sim API still defaults `createRivals` and `startingScenario` to the classic rival field (13 rivals with $88M–$764M, ignoring the equal start). The app now always asks for "world", but the default is a trap. Make "world" the default, or apply the `start` cap to classic, and update the tests that rely on classic | `sim/rivals`, `sim/scenario.ts` | Claude (Opus) | Playtest round 1 (rivals). Touches many sim tests and determinism. |
| 10 | Rivals can sit below $0 cash while still "active" (to −$117M at HND around year 3). Checked 20 Dec: working as written. Entries need `cash > 0`, distress shrinks the fleet, and bankruptcy fires after 26 weeks below zero or below −max(initialCash, 26 weeks of fixed cost). Under equal starts that floor is −$150M, so a failing rival can burn twice its capital first. Decide whether the floor should be −0.5 × initialCash | `sim/rivals/engine.ts` step 7, `config.ts` `bankrupt*` | Claude (Opus) | Balance call; reruns the determinism fixtures. |
| 11 | **Priority.** Creator profits run hot (round 2: LAX–ATL at 14/wk projects +$2.69M a week, 100% load, about 84% margin, at the suggested $575 while the market fare is $735): LAX–SEA shows +$300K/wk at a $395 Y fare and 100% load in the first hour. Check fare elasticity and spill against a sourced yield, and whether 100% load should be reachable at all | `sim/demand`, `sim/econ` | Claude (Opus) | Playtest round 1 (first hour). Balance; see owner question 6. |
| 12 | ~~Default frequency is 3/wk while the chart's Best is often 10–28. Start the draft at Best, or explain the gap with the chart alone~~ Done: an untouched draft moves to Best once the bars are priced, playtest round 2. | `routes/RouteCreator.tsx` | Claude (Opus) | Playtest round 1. Design judgement: a default of Best hides the trade-off. |
| 13 | ~~Creator chart at 1024 px: the x-axis caption ("flights per week, each way") clips under the bars~~ Done: the axis caption is gone; the Flights / wk label already says it. | `routes/creatorParts.tsx` chart, routes.css | Astra 6.2 | Playtest round 1 (small screens). |
| 14 | A toast can land over the creator header ("New route" row) | notify toast placement | Astra 6.2 | Avoid the `.route-panel` rect as the dock already avoids `.time-pill`. |
| 15 | ~~Phone toolbar: the last view buttons scroll off the right edge with no hint. Add scroll snap and a fade, or a "More" button~~ Done: the phone toolbar is two rows of six, playtest round 2. | shell toolbar, model.css | Astra 6.2 | Playtest round 1 (small screens). |
| 16 | Fleet tables clip on phones (≤ 430 px); make them card rows or let them scroll sideways with a sticky first column | `fleet/*`, fleet.css | Astra 6.2 | Playtest round 1 (small screens). |
| 17 | Tap targets in the creator (filter, locate, swap) are about 32 px; raise to 40 px on coarse pointers with `@media (pointer: coarse)` | routes.css | Astra 6.2 | Playtest round 1 (small screens). |
| 18 | The aircraft card and the "Flown by" chip disagree: the card names the type you would plan (B737-800, $106M) while idle aircraft of another type fly it (2 × B757-200). Show one answer: the plane that flies, with a price only when a purchase is needed | `routes/RouteCreator.tsx`, `aircraft/AircraftPicker.tsx` | Claude (Opus) | Playtest round 2 (creator). Design judgement about what a draft is. |
| 19 | The suggested opening fare often fills 100% of seats (meant to clear about 85%). Check `openingFares` against the live model, with substitution on | `routes/creatorParts` / sim `openingFares` | Claude (Opus) | Playtest round 2. Tied to item 11. |
| 20 | Routes view on phones: Load factor and Profit sit in an inner sideways scroller. Show one card per route (name, profit, load) under 600 px | `routes/RoutesView.tsx`, routes.css | Astra 6.2 | Playtest round 2 (small screens). |
| 21 | Route drawer at 1024 px covers the Profit column of the Routes table ("+$1.4…"). Push the table over while the drawer is open | routes.css `.main.has-panel` | Astra 6.2 | Playtest round 2. |
| 22 | The notification dock opens over the map's zoom buttons at 1280×720. Cap its height (`min(55vh, 400px)`) and keep it clear of `.zoom` | notify/dock.css | Astra 6.2 | Playtest round 2. |
| 23 | Remaining small tap targets: "+ New route" and "Show competitors" (22 px tall), sortable headers, modal close (27 px), row "Inspect" (19 px). Raise to 40 px under `pointer: coarse` | shell.css, model.css | Astra 6.2 | Playtest round 2. Supersedes item 17's scope. |
| 24 | Settings on phones: segmented controls wrap and leave orphans ("125%"); use two columns below 480 px | settings css | Astra 6.2 | Playtest round 2. |
| 25 | Scenario cards: all ten thumbnails are near-identical grey jets, and names such as "The bid" don't hint at the goal. Add a one-word goal tag per card, and a livery or era tint | `scenarios/*` | Claude (Opus) | Playtest round 2 (title). Needs art direction; never invent liveries of real airlines. |
| 26 | Hub list on the setup screen is a 1,000-entry select; reuse the searchable `AirportField` combobox | `save/SaveUi.tsx` | Astra 6.2 | Playtest round 2 (title). Keep `#start-hub` for the e2e or update it. |
