## claude/sleepy-tesla-lq8dis: model map labels back to pill signs (20 Dec 2026)
The owner reported that PR #35 brought back the old style after PR #34's playful look was chosen.
- **What actually regressed:** main still defaults to the model look. Its palette, fonts, toolbar, time pill and title screen are intact (screenshots of #34's head and main matched everywhere else). The one regression was in commit 8d38226 ("airports back to dots"): it dropped the model look's pill-sign labels as well as the pins, so airport codes fell back to the base haloed text from `theme.css`, the hall and classic label. That made the map read as the old style.
- **Fix** (`skins/model.css`): the pill signs from #34 are restored beside each dot, with the hub's sign inverted. Airports stay dots, as the owner asked in the #35 session; the pins and stems are not restored.
- **Artifact:** after #36 merged, the public game link (https://claude.ai/artifact/86RkKqWdaFAqUF34vsKYFm) was republished from 96e29fc on 21 Dec 2026, version 1797828295-b711.
- **Owner's "old style" on the public link (21 Dec):** the link served 96e29fc, but the owner's browser had an `arg-skin` saved from before the model look existed, so the title rendered in hall/classic. Settings > Look > Model fixed it. Anyone who picked a look before 17 Dec is stuck the same way. Fixed for everyone, next item.
- **Model look only for players (owner, 21 Dec 2026):** Settings > Look is removed. `store.ts` `pickSkin` ignores the saved `arg-skin` and clears it on load, so players stuck on an old look get model. The hall and classic code is kept on purpose: `?skin=hall` and `?skin=classic` still reach it for development and e2e (hall e2e 36/36 after the change). New `src/skin.test.ts`; the e2e Settings check now looks for "UI scale" and asserts there is no Look row.
- **Known, older than this branch:** on a 390 px phone, far-side labels (DUB, BOG) peek out beside the map controls. Main and #34 both show it; declutter does not avoid the overlay controls.
- **Gate** (after the Look removal): `pnpm typecheck && pnpm test && pnpm build` exit 0, 1,166 tests (app 418); e2e model 36/36, hall 36/36.

## claude/inspiring-dirac-q8tv8h: title screen, leaner route creator, equal rivals, phone layout (20 Dec 2026)
The owner asked for a hard pass:
- cut the route planner's text;
- fix crowding on small screens;
- make the title "exude quality";
- turn airport flags back into dots;
- start every rival like the player;
- keep a backlog for an Astra 6.2 agent and a list of questions for later;
- run at least three rounds of Sonnet playtests.

This branch was cut from PR #34's head (84134b3), so merging it brings #34 in too (owner question 2).

- **Map**: the airport pins and pill signs from PR #34 are gone. Airports are dots again, with haloed labels, and the model colours are kept.
- **Rivals start as you do** (`sim/rivals/engine.ts` `EqualStart`, `fitsFleetCap`, `seedOwn`):
  - In the world field, each rival opens with cash no greater than the player's, at most the player's route count, and a fleet no larger than the player's.
  - The app's boot game (title background, `?nostart`) now asks for the world field too; it used the old classic field.
  - The scripted takeover scenario backs its one bidder with 3x cash (`TAKEOVER_BACKING_X`), so it still plays.
- **Title screen** (`save/TitleGlobe.tsx`, `save/title.css`, `save/SaveUi.tsx`):
  - A sky with drifting clouds, a canvas globe turning under live route arcs, the Air.io wordmark, and one column of chunky buttons.
  - New airline setup on one card: hub map, segmented controls, Advanced holding the seed.
  - Load game is its own screen listing real saves only.
  - Escape is Back on every sub-screen; each stage's Modal has a key, so focus moves into the new card.
  - Zooming the hub map to a continent picks that continent's largest hub.
  - Scenarios: the cards scroll and the brief is a footer under them.
- **Route creator**:
  - Legends, captions and the market-link buttons are removed. Detail moved into tooltips.
  - The pause pill is icon-only, and fuel takes one line.
  - It shows only on the map, and keeps its draft when you switch views.
  - It opens at the chart's Best frequency once the bars are priced. There is no "Use best" button until that move is made.
  - A disabled Open route says why beside the button ("Needs more aircraft hours at SFO").
  - A pair you already fly offers "You fly X: open it".
  - The profit headline shows its basis again ("before ownership").
  - The footer is sticky, and the time pill and dock hide while the creator is open.
- **Phones**:
  - The toolbar wraps into two rows, with smaller keys on short phones.
  - The route panel (creator and inspector) is a sheet under the top bar instead of a box inside the map pane: 544 px tall instead of 334 on a 390x664 window.
  - The view reserves 4.2rem for the time pill instead of 4.6rem.
  - The welcome toast says "Tap ▶" on touch screens.
  - The Game menu is pinned to the right edge.
  - The dock starts minimised.
  - The time pill and speed keys are narrower.
  - The map credit is one line under the pill.
- **Logs**: `docs/agent-backlog.md` (items owned by Astra 6.2 or by Claude) and `docs/owner-questions.md`.

### Playtests (Sonnet, three rounds, 3 testers each)
- **Round 1** (first hour, rivals, small screens). Fixes in 0beea4e:
  - creator on the map only;
  - fare placeholders back to "req." and "–";
  - profit basis shown again;
  - "You fly X: open it";
  - phone dock minimised;
  - world rival field at boot.
- **Round 2** (title 6/10, creator text 6/10, small screens). Fixes in the round-2 commit:
  - Load screen, Escape and focus, hub zoom, scenarios layout;
  - creator copy and Best default;
  - phone toolbar and Game menu.
- **Round 3** (QA 10/10 pass; first session 6/10; phone 5/10). Fixes:
  - no premature Best button;
  - disabled Open route says why;
  - phone route sheet, smaller pill band, touch hint.
  - The rival claim was checked and is false for the start. On day 0 at SFO medium, Crimson Express has 4 routes, 7 aircraft, 168 dep/wk and $145M; the player has 4, 8, 168 and $150M.
  - The real gap is the player's starter network, which loses money while rivals pick their own routes (backlog 29, owner question 8).

### Left (details in docs/agent-backlog.md)
- **Balance, for Claude.** These are the biggest problems the playtests found, and they are not layout problems:
  - route profits run hot, and the route figure reads as net (backlog 11, 19);
  - the player's starter network loses money (29);
  - the aircraft card and the "Flown by" chip disagree (18).
- **Phones, for Astra 6.2**:
  - tables hide their money columns (20);
  - tap targets (23);
  - toasts over controls (31);
  - Settings wrapping (24).
- The title and setup screens are styled for the model look only; hall and classic fall back to plain colours (1).

### Gate
- `pnpm typecheck && pnpm test && pnpm build` exit 0: 1,163 tests (desktop 25, data 87, sim 636, app 415).
- e2e: model 36/36 on the final code; hall 36/36 and classic 36/36 on the round-2 code.
- 4 AM check-in (20 Dec, 12:00 UTC): 13b9b01 is clean, matches origin, and the gate passes again (1,163 tests). Every task is done; what is left is in the backlog.

## claude/elegant-thompson-qk0zmk: dark mode removed, toy pieces built, narrow-window fixes (17 Dec 2026)
The owner asked for the open items from the Model Airport build to be fixed, and for dark mode to go from the whole game.

- **Dark mode is gone** (owner, 16 Dec 2026). It is removed from all three looks, the top-bar button, Settings, the command palette and the saved setting.
  - index.html keeps `data-theme="light"`, so the CSS selectors keep their specificity.
  - A stored `arg-theme` or a `?theme=dark` link opens in light. CLAUDE.md now says light only.
  - The desktop window's background is the model page colour, so a resize no longer flashes dark.
- **Toy pieces**, in the model look only (`map/layers.ts`, `map/style.ts`). Hall and classic keep plain discs and plain water.
  - Aircraft are toy planes: the airliner silhouette in white, with an ink outline and a drop shadow, nose along the route.
    - They are polygons rebuilt with the camera, because icon layers don't draw on the globe.
    - Cost: 4.8 ms per rebuild for 388 planes in headless Chromium here. The layer rebuilds every frame while the game runs.
  - Airports are pins. The head stands 12–15 px above its point on a stem, with a shadow at the foot, and routes end at the foot.
    - Labels sit beside the head.
    - Near the globe's edge, a head stays on its point.
  - The sea has wave marks: a 96 px pattern on the water layer.
- **Narrow windows**:
  - The time pill no longer hangs off the left of the map below 900 px; the map's side-panel inset no longer applies there.
  - Hall's top bar:
    - takes two rows at 1200 px and below, because flap tiles and a long name don't fit on one;
    - keeps the date in the top bar, because its time pill shows HOLD instead;
    - uses smaller tiles below 420 px.
  - Airline names stop at 16rem with an ellipsis; the full name is in the tooltip.
  - A sweep from 361 to 1440 px, with 40-character names and the longest figures, finds no overlap in any look.
  - Toolbars:
    - The model dock fits in one row down to about 630 px, with smaller keys below 780 px.
    - Hall's signs drop their words below 1280 px rather than push Board, Finance and Settings off the band.
    - Narrower still, the row scrolls: the mouse wheel scrolls it sideways, the hidden end fades, and the open view's button scrolls into sight.
- **Playable artifact** (owner request, 17 and 20 Dec 2026): the public game link, https://claude.ai/artifact/86RkKqWdaFAqUF34vsKYFm, serves `build:single` of 96e29fc (main after PR #36, republished 21 Dec 2026, version 1797828295-b711; was 1ad97ac, then ef465e7) and is renamed "Air.io" (was "Air Route Game: departure hall").
  - The copy carries a `claude:search` meta tag (9.3 MB). It was published in replace mode, which dropped the 125 loose `aircraft/*.webp` files: the single build inlines them and never fetches those paths.
  - Checked before upload under a strict content policy. It starts, runs the clock, and draws toy planes, pins, waves and all four fleet pictures. There were no errors, policy violations or outside requests.
  - Export works there, because that artifact declares the `downloads` capability (`save/saves.ts` uses it). Saves themselves stay in each viewer's browser storage.
  - The outdated game builds are deleted (owner, 20 Dec 2026): the duplicate "Air.io" copy from 17 Dec and "Air Route Game" from 12 Dec. The link above is the only playable one; the design canvases and the build plan doc are kept.

### Left
- Classic, below 561 px: "Competitors" is clipped in the 48 px side rail. This is older than the branch, and a fix needs a second, shorter label.
- Toy planes cost about 5 ms a frame at about 400 aircraft (see above). That is fine for a week-one fleet; cache them if fleets grow.

### Gate
- `pnpm typecheck && pnpm test && pnpm build` exit 0: 1,164 tests, including the new `map/toys.test.ts`.
- e2e: model 36/36, hall 36/36, classic 36/36, each on a fresh Vite.
  - The count is half the old one because the suite now runs in light only.
  - The theme-toggle check became "dark mode is gone", and tutorial step 9 now runs both of its paths.

## claude/elegant-thompson-qk0zmk: Model Airport built as the default look (16 Dec 2026)
The owner picked direction 5, Model Airport, and asked that everything keep working. It is a new skin, `model`, and the new default. `hall` and `classic` stay in Settings > Look as the way back; screenshots of both match the previous commit pixel for pixel (map, routes, fleet, finance and hubs, light and dark), except that Settings lists the third look.

- **Look**: `packages/app/src/skins/model.css`.
  - Tokens: sky-blue table, outlined toy pieces with a solid lip, a coral on-state, and navy as the accent (the owner's classic blue).
  - Fonts: Fredoka for headings and figures, Nunito for text. Both are OFL and bundled from @fontsource.
  - Layout: the 12 views sit in a rounded tray, with a bottom dock of raised keys. The top bar is pills with coins; the hub sign is inverted.
  - Map: the globe gets a diorama edge (a solid land side and a sand coast). Load factor is a small pie.
  - Dark was a "night table" with the same parts. It was removed the next day (see above).
- **Shared plumbing**, which the hall and classic screenshots confirm unchanged:
  - theme.css buttons read optional `--btn-*` and `--on-*` hooks.
  - The text-budget rules moved from hall.css to `skins/budget.css` and cover both compact looks (`isCompactSkin` in store.ts).
  - Map colours re-read on a skin change; they were cached on the theme only.
  - The notification dock finds its free area from `.main`, so a bottom toolbar no longer pushes it off screen.
- **One clock**: in the model look the date lives in the time pill. The top bar shows it only below 561 px, where the pill drops it. Below 900 px the top bar takes two rows.
  - A sweep from 361 to 1440 px, with the longest figures ("−$999.99M" cash, "−$123.45M" profit, "Wed 30 Sep 2015"), finds no overlap.
- e2e defaults to `--skin model`.

### Left
- All done in the section above (17 Dec), except the dark edges: dark mode was removed instead of fixed.

### Gate
- `pnpm typecheck && pnpm test && pnpm build` exit 0 (1,157 tests).
- e2e: model 70/70, hall 70/70, classic 70/70, each on a fresh Vite.
  - Running e2e with `--url` against a long-lived dev server can fail the fuel-link check falsely: after a hot reload, the test's `import("/src/store.ts")` gets a second store.

## claude/elegant-thompson-qk0zmk: five graphics directions (16 Dec 2026)
The owner asked for five graphics overhaul directions to choose from, each one consistent system. No game code changed.

- Canvas: "Air.io: five graphics directions", https://claude.ai/artifact/SJcnxR7ZCXhHZpah49YXFS. Each artboard has a light/dark tweak.
  1. Sectional: an aeronautical chart. Barlow Condensed, Barlow, IBM Plex Mono.
  2. Jet Age: a 1960s travel poster. Archivo with the width axis.
  3. The Ledger: a business broadsheet. Newsreader, Public Sans.
  4. Tower: a radar scope with paper flight strips. B612, B612 Mono. Dark first.
  5. Model Airport: a tabletop diorama of outlined toy pieces. Fredoka, Nunito.
- All five show the real new-game state (Skybridge Pacific, LAX, 1 Jan 2015) on map geometry projected from `packages/app/src/map/land.json`. Every font is OFL and can be bundled offline.
- Each one groups the 12 views as Network, Commercial and Company.
- Open: the owner picks a direction. Recommended: Sectional, borrowing The Ledger's annotation callouts.

## claude/nifty-pasteur-xev7d3: the open items from the morning review (14 Dec 2026, evening)
The owner's order was: 8966731 leftovers; deep dive #22, the goal panel and map/nav style; markets, loyalty and d296682 items; the integration planning screen; then deep dive #31–37. Each batch had the gate, e2e in both looks and a fresh reviewer, and the reviewer's findings were fixed in a follow-up commit.

### Done
- **Batch A, 8966731 #9, #11–14, N3, N4** (0f6a088, review fixes 9a17a57). Covers the deal preview against closing cash, Apply all, obligations, the takeover scenario, and rival notices that name your route.
- **Batch B, deep dive #22, #10, #11, #26–30** (33d90a7, fd4037c, review fixes 3e31da3).
  - The routes table fits beside the inspector at 1280 px.
  - Game menu > Goal and standing.
  - Map and nav: rivals are faded, losing routes are dashed, nav signs are grouped.
  - Review fixes: category labels wrap, dashed routes can be picked in their gaps, and the light map's halo is visible again. The goal rank counts only routes that count. Tied leaders are all named.
- **Batch C, markets #1, #9, #18, #4; loyalty #14, #2–4; d296682 #3, #9** (1801951, review fixes 74e1de3).
  - Fuel: the price date, a link to Finance, and authored fuel shocks.
  - Rival trend against the field median.
  - Loyalty row in the inspector, Service loyalty step and reach, and the briefing routes split.
  - Review fixes: the "you carry" share uses one-way passengers, and fuel checks use the live seed. "Not yet" replaces a blank trend.
- **Batch D, integration planning screen, markets #47–51** (3c2bbf0).
  - Cash in 30 days and the payments due.
  - Block hours by type and base, with gauges.
  - A 13-week reserve chart from a forward run of the real sim (`forwardCash`). It takes about 1 s, so it runs a week per frame and is cached on everything it reads.
  - Per-row hours freed or needed.
  - A "first 30 days" review, raised in the dock 30 days after closing.
- **Batch E, deep dive #31–37, the cheap slices** (7baca72).
  - Three short scenarios of 1–3 years (#37).
  - A sustained-routes goal built on a new weekly profit streak, `RouteReport.profitWeeks` (#33).
  - Expiry notices for takeover commitments, and for decision cards that lapse unanswered (#32, part).
  - The rest is scoped with a first slice each in `docs/design/features-31-37-scope.md`: #31, #34, #35, #36 and the rest of #32.
- **Review fixes for B–E** (a fresh reviewer per batch; the commit after 7baca72):
  - Goal panel: the sustained goal says which routes are building streaks, which are losing and would restart, and whether the goal is still reachable. Its tooltip names the profit basis (route profit before fleet and company costs, checked weekly).
  - Commitment notices: the 14-day warning is skipped when the commitment is shorter than that, and the end notice says the frequency is free again. A lapsed decision card names the default that holds.
  - Finance: a fuel link opened on day 0 or with notices pending now lands on the fuel card. The inspector offers the link only for a stored, current route.
  - Map: thin routes are at least 1.5 px with a lighter casing, so a red losing route at 3/wk keeps its colour in the light look.
  - Integration plan: the forward run no longer blocks the page. Its cache now sees fares, types, categories, service, amenities, planner and orders. The reserve line uses three months of the combined airline's costs (measured on the run's last 30 days), not today's mostly pre-merger average, and the hint gives both figures.
  - Re-check (fresh reviewer on 409795d): commitment notices and the map were confirmed. Fixed after it (next commit):
    - The fuel link scrolled in a production build but not in dev, because StrictMode ran the one-shot read twice. It now reads in render and clears in an effect, and a new e2e step clicks the link and checks the card is in view.
    - The forecast cache key now covers the whole world (fare policies, terminals, service levels, fleet contents), fleet meta and credit. Chunks run on a 30 ms budget.
    - Two reserves are reconciled: the tile reads "Reserve today", the Cash line gives both margins, and the chart note counts the days that predate the merger instead of saying "mostly".
    - Goal copy: routes at 0 weeks "start counting at the next weekly check" rather than "building". A losing route with no streak has nothing to restart. A finished route losing today is flagged. Acquired routes in their wait count toward what is reachable.
    - A lapsed delivery card names the option that needs no command ("fly" when the scheduler already uses the aircraft), and cards for several aircraft use plural labels.
    - The integration table's "Profit /wk" column, blank until a frequency is typed, is now "Change /wk" with a tooltip.
  - Second re-check (fresh reviewer on 6e175f9) confirmed the cache key, reserve copy and goal copy. Fixed after it:
    - A fuel link followed while Finance was already open did nothing and fired on the next visit. Requests are now a counter Finance subscribes to; e2e covers both cases.
    - Ticking a checklist box restarted the forecast (the key held the checklist). The key now holds only the deal and its floors.
    - The lapse notice lowercased whole labels ("hnl–lax"); now only the first letter.
  - Noted, not fixed: goal leaders are picked by exact fleet size but shown in bands; rival exit and fare-cut notices still give advice; the profit streak samples one noisy day a week.
- **HND −$915K first week**: a calibration gap, not a bug (see the morning section). The write-up is item 5 in the owner notes.

### Kept on purpose
- The Alt+number shortcuts keep their order for muscle memory. Alt+4 (Planner) stays retired.
- The rival trend column, "Trend vs field", compares each rival's last 13 weeks with the 13 before, relative to the typical airline, so the season cancels out. Rising or falling needs a 10% move in the value estimate. Its header says so.
- The route creator has no fuel link: it already shows the +20% case, and the link sits in the inspector and on Finance.

### Left for the owner
- `docs/owner-decisions-2026-12-14.md` gives options and a recommendation for each:
  - loyalty #15, the balance winner;
  - Economy service level and free Business superior (#7);
  - Hard difficulty (#15);
  - the equity-only grade (#20);
  - the derived-start calibration behind the HND loss.
- The sustained-goal targets (8 routes at HNL, 7 at DEN) are first guesses set against a passive run. They need a playtest.
- Cosmetic: Catering sits alone in its column on Service, and the N badge wraps at narrow widths. The perf e2e check is occasionally slow under load.

### Gate
- At 3c2bbf0: `pnpm typecheck && pnpm test && pnpm build` exit 0. e2e: hall 68/68, classic 68/68.
- At 7baca72: gate exit 0. e2e: hall 70/70, classic 70/70.
- At 409795d: gate exit 0; e2e hall 70/70, classic 70/70.
- At 375257a: gate exit 0; e2e hall 70/70, classic 70/70. The third fresh reviewer found no issues; the one gap it noted, that no unit test covers the "fly" branch of the lapse notice, is left.

## claude/nifty-pasteur-xev7d3: morning review of the five reports (14 Dec 2026)
One independent reviewer per report re-checked every item against main (b4caab6). The counts are below; the open items that matter are listed under "Left".

| Report | Items | Resolved | Partly | Not resolved | Other |
|---|---|---|---|---|---|
| Markets and takeovers proposal | 55 | 29 | 22 | 3 | 1 superseded |
| Loyalty and recurring issues | 25 | 17 | 5 | 2 | 1 not verifiable |
| Playtest d296682 | 20 | 10 | 7 | 3 | (plus 1 new bug) |
| Playtest 8966731 | 14 | 5 | 4 | 4 | 1 not verifiable (plus 4 new) |
| Deep dive 8d01b88 | 40 | 12 | 9 | 18 | 1 not verifiable |

### Fixed on this branch
- **Quick save wrote to the wrong campaign** (new bug, d296682). Quick save now follows the slot the game came from or last went to, and a New game forgets it. Test: `save/quickSlot.test.ts`. (4ed2a68, 5ea243c)
- **Map opened on the wrong side of the globe** for networks that cross the date line (d296682 #17): an HND game centred near −105°. The fit now centres the box on 0° before asking for a camera. Checked by screenshot for HND and LAX. (5ea243c)
- **Categories show flown hours** beside planned and available (8d01b88 #4, #6 in part). Hub Board says "planned", not "committed". (4ed2a68, 0b5fb70)
- **Value bridge names the merger** (markets #52, 8966731 #8). Deal records keep their one-time cash at closing; the bridge shows "Merger with X" and takes it out of Cash, so the steps still sum. Tests in `deals.test.ts` and `valueTerms.test.ts`. (7b39c93)
- **A merger closing on the 1st was missed** by the next bridge note (8966731 N1); the window is now half-open. **Make an offer opened above the cap** (N2); it now starts within reach. (7b39c93)
- **Funding gap** (8966731 #6): the deal review says how much of the price your cash covers, the gap, the share its cash covers and any shortfall. (0b5fb70)
- **The briefing covered the route creator** (8d01b88 #25); opening the creator now closes it. (0b5fb70)
- **Found by the re-review and fixed** (3b2683b):
  - The first map fix held only in a synthetic test. A default HND game still opened on Australia with HND off screen, because `cameraForBounds` added the preset camera's leftover padding to its own. The fit now stops the preset flight, clears the padding and keeps the side-panel offset. Checked by screenshot for new HND and LAX games.
  - Importing a campaign from a file kept the old quick-save slot, so Ctrl+S overwrote another campaign. Import now forgets it; tested.
  - The funding-gap line ignored cash already below the reserve; it now counts it.

### Left, and needing an owner call
- **Loyalty balance** (loyalty #15): None beats Miles and Elite in every window. The levers are tuning, not code; this needs Mark's call on the intended winner.
- **Economy service level does nothing and Business superior costs nothing** (d296682 #7); **Hard is not hard** (#15); **the grade reads only equity** (#20). Each is a design decision.
- **A default HND start loses money from week one: a calibration gap, not a code bug** (investigated 14 Dec, evening). Every start keeps the same 8 aircraft and pays the same fixed company costs, about $1.39M a week (leases, overhead, corporate). In the world field it also pays 15.5% of revenue as indirect cost (the 22 Nov passive-start pass). LAX's hand-tuned network earns $2.23M a week before those costs; the network `deriveHubRoutes` picks for HND earns $1.09M, so HND's first week is −$915K where LAX's is +$44K. The passive-start calibration (`rivals/passiveStart.test.ts`) was only ever run at LAX. A survey of all 150 start hubs at seed 2015: 148 lose money in week one (median −$791K, quartiles −$1.04M and −$0.52M); only LAX (+$44K) and HNL (+$80K) do not.
  - One real defect is in the picker: it prices candidate routes on a sim with no rivals, so it overrates contested markets. Pricing against the world field raised HND's route profit to $1.41M (week −$689K) but made the median hub worse (−$842K; 53 hubs better, 94 worse), because a one-route preview is a poor guide to the network. Reverted; not worth changing every start network for.
  - Needs the owner's call (write-up in the owner notes): accept a harder start away from LAX and say so in New game, or calibrate the derived starts to LAX's passive margin (more routes or frequency until the fleet's hours are used, or a fleet or cash allowance per hub), with a passive-start test over a sample of hubs.
- **Integration planning screen** (markets #47–#51): 30-day cash line, before/after per row, hours gauge, 30-day review. This is one feature, not a patch.
- **Goal panel and the unbuilt features** (8d01b88 #10, #11, #31–#37), and the map and nav style items (#26–#30).
- Smaller open items: fuel price date and link to Finance (markets #1, #9), rival change column (#18), the "You carry X% of N potential" creator text (d296682 #9), the briefing routes total vs the routes list (#3), the forecast-moves-before-closing hint (8966731 #9), cut-to-fit chips going stale (N4), a refused raise naming only the route's own type (N3), the routes table at 1280 px with the inspector open (8d01b88 #22).

### Gate
- `pnpm typecheck && pnpm test && pnpm build`: exit 0 (desktop 25, data 87, sim 622, app 390) at 3b2683b. e2e: hall 68/68, classic 68/68.
- Fresh re-review of 0b5fb70: 6 of 8 resolved; quick save after import (PARTLY) and the HND map (NOT RESOLVED) were then fixed in 3b2683b, and the two edge cases in the offer default and funding line are noted. A second fresh reviewer then confirmed all three at 3b2683b in the running app (map in dark and light, presets after the fit, import then Ctrl+S). Its one note predates this work: when the rebrand costs more than the target's cash, the funding line's "still short" figure is low by the difference.

## claude/nifty-pasteur-xev7d3: renamed to Air.io (14 Dec 2026)
- Every name a player sees now reads Air.io: page title, start screen, save-file refusal, export file names (`airio-…json`), desktop product and exe name (`Air.io.exe`, Steam docs and upload script to match).
- Kept on purpose, so existing saves still load: the save format tag `air-route-game-save`, the IndexedDB name `air-route-game`, the desktop saves folder (`app.setName("Air Route Game")`), package names and the repo name.
- Gate: exit 0 (desktop 25, data 87, sim 622, app 387).

## claude/nifty-pasteur-xev7d3: beta build as one HTML file (14 Dec 2026)
For a few human beta testers, sent as a single file rather than the artifact or the desktop app.
- `pnpm --filter @arg/app build:single` writes `packages/app/dist-single/index.html` (about 8.9 MB). It now inlines the 125 aircraft side views: in single mode `vite.config.ts` aliases `src/aircraft/imageSource.ts` to `imageSource.single.ts`, an eager `?inline` glob. The normal build still serves `public/aircraft/*.webp` as separate files.
- Checked from `file://` in Chromium: start, New game, Fleet images (4 of 4 drawn), autosave through Quit to main menu, then a reload and Continue to the same day. No console errors and no network requests; the map is offline already.
- Fixed while checking: the start screen focused the Seed box, which scrolled the card to its bottom and hid the title and Continue. Focus now starts on the first button.
- Gate: exit 0 (desktop 25, data 87, sim 622, app 387). e2e: hall 68/68, classic 68/68.
- Known limits: saves live in that browser's storage for that file path, so moving the file loses them (Export a file first). Safari on file:// is untested. Testers can quote the build stamp in Settings.

## claude/nifty-pasteur-xev7d3: round 4, playtest of 8966731 (78/100; 13 Dec 2026)
An outside playtest scored build 8966731 at 78/100 (76 before). Its one High finding was the merger checklist losing schedule changes.

### Found and fixed
- **High: integration changes vanished.** Root cause in `validateRoute` (sim `commands.ts`): a merged shared route is flown partly by inherited aircraft, so it needs more hours than its own type has. Every edit was then refused for block hours, even a cut. The checklist's draft box kept showing the typed value, and the refusal toast sat behind the modal.
  - An edit that keeps the pair and type and does not raise frequency now skips the feasibility, slot, hours and outstation checks; it can only free capacity. Tested in `commands.test.ts`. Probed: 1979 and 1982 ORD purchases went from 1 refused route to 0.
  - The checklist row shows the result ("Scheduled 14/wk from tomorrow" or the refusal) and clears the draft only once stored. The takeover e2e applies a cut and checks both.
- **Medium: a finished checklist reopened on Continue.** It now opens by itself only while unfinished; the dock still reaches it.

### Gate
- `pnpm typecheck && pnpm test && pnpm build`: exit 0 (desktop 25, data 87, sim 622, app 387). e2e: hall 68/68, classic 68/68.

### Left from this playtest
- **Deal funding lines:** buyer cash, funding gap, target cash used, and the post-close reserve, shown separately on the offer and the review.
- **Value bridge:** a "deal cash and one-time changes" line in the first combined month.
- **Empty value card** on a migrated save until the first monthly snapshot: show a dated estimate or when the first one comes.
- **Integration as a planning screen:** one draft across all overlaps, network before and after, lease bill.
- **Inbound bid not verified** in that playtest; a short acquisition scenario would test it.
- **Rival notices** that open the route's before-and-after capacity and fares.

## claude/nifty-pasteur-xev7d3: night push, M&A and value made clear, charts, departure-board style (13 Dec 2026)
The owner's priorities, in order: M&A and valuations fully working and clear; the all-red bar charts; the departure-hall style. Each round: cold review subagents, then fixes, then review again.

### Round 1: what the reviewers found
- **M&A (11 items):**
  - unclear who buys whom and where the money goes;
  - cash at closing didn't move with the transition budget;
  - the merge delivered 29 aircraft and 20 routes against a promised 22 and 18, and some routes flew 0 of 8;
  - a lowball ended talks without warning;
  - the board asked more than the player could pay;
  - Accept was disabled with no reason given;
  - commitment fields were vague;
  - Apply gave no feedback;
  - rival sizes contradicted each other;
  - Finance didn't refresh after the merger.
- **Value (10 items):**
  - swings of about 8% a month;
  - no formula, and jargon;
  - book equity read as a fourth addend;
  - a hidden fuel line, so the bridge didn't sum;
  - an empty card at day 30;
  - no "you" row in Rivals;
  - a cash band too wide;
  - the time pill covered figures.
- **Charts:**
  - bars went red beside a profitable headline;
  - bars were green above the hub's hour cap;
  - a 3/wk headline showed the 10/wk figure;
  - bars turned red while updating.
- **Style (10 items):**
  - the Game menu sat behind the toolbar;
  - the time pill covered page bottoms;
  - amber borders in dark mode;
  - shadows and mixed radii;
  - the deal dialog overflowed;
  - a faint disabled Accept;
  - and four smaller items, listed under "Left".

### Round 1: what was fixed (commits on this branch)
- **Charts, root cause:** the bars came from a standalone sweep (notional fleet, no rivals) while the headline came from the live model. They now use the headline's live model at sparse frequencies, so the tones are the same basis. A unit test checks that every bar equals the live preview, and an e2e check covers it. Audit:
  - MonthBars uses the same tone helper.
  - The other charts (Finance, Planner, Service, the value bridge, fuel) already shared their headline's basis.
- **Charts, hours cap:** the headline is priced at the most the origin's free block hours allow. Bars above the cap are dashed outlines, the suggestion stays within the cap, and the list of cuts still comes from the frequency asked for.
- **Merge:**
  - The inherited schedule is fitted to the inherited aircraft (`MERGE_FIT_SHARE` = 0.95, ASSUMPTION). Trimmed routes are listed in the checklist.
  - The rival is frozen between Accept and closing, so it can't grow.
  - Default-field test: no inherited route under 97% of schedule.
- **Deals:**
  - A "who" line and a cash-at-closing waterfall.
  - "Transition budget" is now "Rebrand allowance".
  - A disabled Accept says what is needed.
  - An offer-risk line on Make an offer.
  - A Schedules section with a profit delta per shared route.
  - A toast after a lease return.
- **Commitments have a real cost:** the buyer takes weeks × the route's weekly loss at the committed frequency off its top price. A route that earns costs nothing. The counter form previews the cost, the reply cites it, and the checklist shows the route's weekly profit or loss.
- **Company value:**
  - The card is a formula of tiles that sums to the headline: a year's earnings ×6, plus owned aircraft, plus cash or less the overdraft. Tested, and checked in e2e.
  - Labels are plain; book equity is a footnote; the bridge shows every non-zero line.
  - The empty card names the date of the first estimate.
  - The card says when its estimate predates a merger.
- **Rivals:**
  - Your own row, in exact figures.
  - The cash band split in four; "Loss 0–10%".
- **Outbound deals:** "You can pay" sits beside the price, with a warning when the ask is above it.
- **Style:**
  - A shared `Signage` strip on the deal and integration headers.
  - Split-flap figures for the company value and the deal price.
  - The Hub Board's departures table is drawn as a departure board, stacked below 1500px so no column is cut.
  - Fixes: the Game menu drops over the toolbar; amber borders and amber estimate text are gone; hall buttons and panels are flat with one radius; the deal dialog scrolls; a disabled Accept is legible; pages leave room below the last panel for the time pill.

### Decisions taken (reversible defaults)
- **Integration funds dropped.** A transition budget paid in as cash would turn the price into a cash lever with no counterweight. The allowance stays a cap: cash moves only by the chosen brand's actual cost.
- **Open question for the owner:** on an inbound deal the price goes to the player's shareholders and leaves the game, so a higher price never helps the player in game terms. The waterfall now shows this plainly. A fix (for example, the price scoring toward the campaign) is a design call.
- **Value swings early in a campaign** come from annualising a short window (the card says "Early estimate: N days of results, scaled to a year"). The valuation was left unsmoothed: smoothing would hide real moves.
- **Clock: route ramp-up accepted as design** (a new route's demand ramps over its first weeks). Not built yet. Deliveries never slow or pause the clock.
- **Historical airlines stay fictional.**

### Round 2: what the reviewers found
Three fresh reviewers played cold (M&A, value and charts, style), and checked the round-1 fixes.
- **M&A (9 items):**
  - buying a rival: Accept was blocked by an own-cash rule while the waterfall counted the target's cash;
  - "You can pay up to $100M" was refused at $100M (rounding);
  - after a merger, Fleet shows the B777 short while Routes shows the full frequency;
  - the rebrand allowance showed "$5M" for $4.5M, so "needs $4.25M more" looked wrong;
  - closing cash differed from the waterfall with no breakdown (a month of earnings in between);
  - wording on who buys whom;
  - after the merger the company value has no merger line and the rival bands are stale;
  - little feedback after Apply;
  - an internal offer id in notices.
  - Round 1, verified: promised against delivered aircraft and routes, warnings, commitment wording.
- **Value and charts (7 items):**
  - "Best" could star a loss;
  - the bars move when the frequency changes, because the suggested fare follows the selected frequency and every bar uses it;
  - the hours messages contradict each other at the cap;
  - "Owned aircraft $0" beside "You own 3 B737-800" (they are leased);
  - the fuel bridge line ($11M) against the tile note ($287K);
  - rival values jump 60% in four months;
  - the time pill covered values mid-page.
  - Round 1, verified: formula, bridge sums, the "you" row, dashed bars over the cap, headline equals bar in 8 of 8 tries.
- **Style (10 items):**
  - yellow on black in dark (load bars, badges, the map's "Marginal");
  - the time pill over mid-page content;
  - flap tiles vanished in dark;
  - the disabled Accept was pale;
  - native selects and checkboxes;
  - the inspector clips "Change aircraft type";
  - the Hub Board's empty band and DEP-only rows;
  - page widths vary;
  - the Rivals underline bleeds;
  - map labels collide.

### Round 2: what was fixed
- **Deals:**
  - Accepting a purchase checks cash at closing (yours plus the target's, less price and rebrand) against the reserve: the waterfall's last line. The closing day uses the same sum. Tested.
  - "You can pay" uses the same sum. The offer hint rounds down, so the figure it names can be offered.
  - Allowance figures are exact. The waterfall says "at today's balances". The closing notice breaks down the new cash.
  - Plain wording on who buys whom.
- **Charts:** "Best" only marks a frequency that makes money. A line under the bars names the fares they use, or says no frequency makes money.
- **Style:**
  - Dark warnings, the map's "Marginal" and the middle lamp are orange, not yellow.
  - Dark flap tiles are a step brighter with an edge.
  - Every page stops above a reserved band, so the time pill never covers a figure.
  - A disabled Accept reads at full strength with a dashed edge.
  - The deal's value and premium are flap figures.
- **Wording:**
  - Company value: "Aircraft you own", with "leased aircraft add nothing" when that is $0.
  - The inspector says "In your fleet", and gives one reason for a substitute.
  - Offer notices no longer show internal ids.

### Round 3: what the reviewers found
Three fresh cold reviewers (M&A, value plus charts, style) played the round-2 build and checked its fixes.
- **M&A:**
  - On a purchase, "Send counter" seemed to do nothing. The counter used an own-cash rule the offer didn't, and the refusal toast sat behind the dialog.
  - Make an offer capped the price at your own cash, below what targets accept.
  - Apply on LAX–HNL failed silently: the merged route kept your type and left the inherited 767s idle.
  - Unclear wording: "keeps at least $167M of its own cash", "you keep running the airline until then", "They must keep flying".
  - Minor: the closing notice's cash figures had no owners; the rebrand showed as "$8.8M"; a typed 101.5 came back as "$102M".
- **Value and charts:**
  - The creator's chart could be pushed below the footer and could not be scrolled to.
  - The caption said "No frequency makes money" when only the hours cap stood in the way.
  - The value tiles and the bridge sum correctly; round-2 fixes held.
- **Style:**
  - Native selects, checkboxes and disclosure triangles.
  - Pages at different widths.
  - The open nav tab was outlined while the others were solid, which reads backwards.
  - The Rivals underline included the leading comma.

### Round 3: what was fixed
- **One purchase limit** (`maxPurchasePriceUsd`): your cash plus the target's cash at closing, less the cheapest name change and your reserve. The offer, the counter and Accept all use it; Make an offer caps at it. Tested at the limit and one dollar over.
- **Refusals show inside the deal dialog**, not only as a toast.
- **Merger scheduling:** a shared route keeps the rival's types as fallbacks, and inherited types join a matching size category. Tested: shared routes fly at least 97% after the merge (14 of 31 before the fix).
- **Routes** names the substitutes ("flown by …"); Fleet's Short cell explains them.
- **The value bridge** adds a merger hint and labels "Earnings ×N" and "Fuel price ×N".
- **Per-bar fares:** with an untouched fare, each bar is priced at its own suggested fare, swept one frequency per task so the panel never blocks.
- **Wording:**
  - the closing notice says "your $A and {rival}'s $B";
  - the allowance shows to the cent;
  - inputs keep two decimals;
  - "must keep $X in cash after paying";
  - "run the airline as usual until closing day";
  - "Route they must keep".
- **The creator panel scrolls**; the caption blames the hours cap when only capped bars make money.
- **Hall look:**
  - drawn selects, lamp checkboxes and radios, sign-coloured disclosure arrows;
  - the open tab is the lit sign;
  - Fares, Hub Board, Hubs and the other pages share one width (1200px) and padding;
  - the Rivals underline skips the comma.

### Decisions taken in round 3
- **The purchase limit counts the target's real cash** even before its books are open. This is a small reveal, accepted so the offer, the counter and Accept agree.

### Left (after round 3)
- **The hours messages at the cap** in the route creator still disagree ("13/15 h" next to "Cuts LAX–HNL"; "short · Nothing to move").
- **Company value after a merger:** the bridge now hints at the merger, but the rival bands are not yet refreshed at closing.
- **Fuel:** the bridge line ("Fuel price ×N") and the tile's note still use different bases.
- **Rival values swing too fast;** check how short windows are annualised for rivals.
- **Apply on a shared route** needs a visible confirmation in the row.
- **With a per-bar fare at 1/wk** the suggested fare can jump (about $42); check the fare solver at very low frequency.
- **The value card is empty before 1 Feb,** and its foot-note is hidden in the hall look.
- **Aircraft naming** differs across Routes, the Board and the inspector.
- **Style:**
  - the inspector's width and text;
  - the Hub Board's empty band and departure-only rows;
  - map label collisions; notifications open by default on the Map;
  - the Settings click-sound toggle state;
  - First and Exit share a colour in the cabin legend.
- Amenities and route ramp-up are not started (priorities 1–3 first).

### Gate
- `pnpm typecheck && pnpm test && pnpm build`: exit 0 (desktop 25, data 87, sim 621, app 387; build OK).
- e2e after the round-3 fixes: hall 68/68, classic 68/68.
- Screenshots read: Settings, Hubs, Fares and Fleet in light and dark, checking the new selects, checkboxes, nav and page edges.

## claude/nifty-pasteur-xev7d3: cash takeovers, the M&A pilot (markets proposal, slice 2, 13 Dec 2026)
- One deal engine (sim `deals/`) serves both directions. In an inbound deal a rival bids for the player; in an outbound deal "Make an offer" in Competitors bids for a rival. Both close through the same merge: combined cash = buyer cash − price + target cash − transition.
  - Tests: the proposal's $124M reconciliation; $215M comes back at $204M with the own-cash reason; inbound and outbound give the same airline.
- Rules (all game-design values ASSUMPTION, in `DEAL_PARAMS`):
  - Reply within 28 days; closing 30 days after acceptance; one counter (price, transition budget, one route commitment of up to 26 weeks).
  - A 1-year cooldown per rival after a decline, lapse or failure.
  - Rival bids: never in the first year, at most one every 540 days, and only from a larger rival with a stated motive.
  - The buyer keeps a reserve of max($25M, 3 months of costs).
- The counter's risk chip is checked by a 2000-case property test: it never says "safe" when the answer would end the talks.
- Closing is idempotent across save/reload (tested on the eve and after). The acquired rival becomes status "acquired" and never acts again.
- Merge: the rival hub joins the player's hubs and its outstations stay outstations; routes are flipped to start at a base; aircraft (as leases) are spread over bases by block-hour need; orders move as lease orders; shared routes keep one route with summed frequency.
- App:
  - Deal review: figures, what the rival brings, two brand cards (repaint cost, cash at closing), counter with the risk chip, decline.
  - Integration checklist opens when a deal closes, with the clock paused: shared routes with Apply, commitments, inherited leases with "return one idle", cash against reserve.
  - Dock rows for Takeover and Integration.
- Campaign rule: an acquired route counts toward route goals (route rank) only after 12 weeks under the player (`countedRoutes`). The review shows built and acquired routes.
- Fix: the departure-hall look placed the expanded notification dock off screen; its free area now accounts for a top toolbar.
- Probe (5 years, Medium, world field):
  - 2015 LAX: 2 bids (Nimbus, $356M vs $295M value; $353M vs $303M).
  - 1979 ORD: 1 bid (Umber Skies, $106M vs $95M).
  - 2015 ORD: 2 bids (Hazel Wings).
  - Invariants were clean after forced merges in all three.
  - A Medium start cannot afford even the smallest rival in its first months.
- Deviations from the plan:
  - Inherited aircraft join categories by type; there is no "Acquired from X" category.
  - Pending rival routes are dropped.
  - The transition budget only caps the brand cost.
  - A commitment only protects the existing schedule; no displacement cost is modelled.
  - During a deal the rival's books (exact cash) are open.
  - The checklist's Apply has no profit preview; the route name links to the route inspector, which has one.
  - After a merge a few routes stay under-supplied (2015 LAX probe: 4 of 18 short by 1-7 trips). The usual warnings flag them.
- Gate: desktop 25, data 87, sim 616, app 380; build OK; e2e 66/66 in both looks (new check: takeover). Artifact republished.

## claude/nifty-pasteur-xev7d3: fuel market and company value (markets proposal, slice 1, 13 Dec 2026)
- Fuel history: before 2015 the price was a flat $1.99. It now follows sourced annual US jet fuel prices from 1972 to 2014, converted to 2015 dollars (fares carry no inflation term), plus the West Coast premium.
  - Sources, in sim finance/fuel.ts: NASA TM X-73,109; BTS airline cost; EIA refiner sales to end users (MER 9.7, NTS 3-8/3-11); BLS CPI-U annual averages.
  - 1965-71 is held at the 1972 real price (ASSUMPTION).
  - Effect: fuel is cheaper in real terms in the early 1970s and peaks around 1980 at $2.80 in 2015 money. Recheck task #19 (early-era economics) against this.
- Seeded wobble on the sourced path (`fuelIndexFactor`): weekly AR(1), about ±8%, plus a rare shock (+15-30%, about one every 6 years), unwinding slowly. ASSUMPTION, labelled.
  - Mean 0.99-1.01 over 40 years, range 0.83-1.37. Deterministic per world seed.
  - The player, rivals, previews and planner all price from the same seeded quote.
  - The plan's scenario `fuelShocks` hook was dropped: no scenario needs it yet.
- Fuel exposure: Finance has a Fuel card with today's quote, a 26-week trend, the bill at base and at +20%, share of route costs, and the biggest fuel bills. The route creator and inspector show "FUEL $X/wk at $Y/gal · +20% fuel: $Z/wk". No future price appears anywhere.
- Rival fuel review: when the 4-week average price is at least 15% above the 26-week average, every active rival brings its monthly review forward once (91-day cooldown, no dividend), and cuts read "as fuel climbs".
  - Shocks land in 1973, 1979-80, 2008 and 2021-22 for every seed.
  - A shock day produces about 280 world news items, against 12-60 in a normal week. The Competitors list filters to nearby markets, so this was left as is.
  - Test: rivals/fuelShock.test.ts.
- Company value (sim finance/valuation.ts): an estimate on the 1st of each month, stored in `state.valuations` (36 kept; absent in older saves).
  - Earnings: trailing year with overdraft interest added back, and owned aircraft charged their lease-equivalent.
  - Fuel adjustment: half of today's price gap to the trailing average (ASSUMPTION).
  - Value: 6x earnings (ASSUMPTION), plus fleet at resale value, deposits and cash. Debt counts once, as negative cash. A weak airline is floored at its fleet less 10% disposal costs.
  - The bridge (operations, fuel, fleet, floor, cash) sums exactly. No share price.
  - Tests: the proposal's worked example ($200M, -$40M from fuel), owned vs leased within 25% of the price paid, save/reload, bands that contain the model figure.
- UI: Finance has a "Company value" card with the parts and a waterfall of the month's change. Competitors > Airlines has value range, margin band and cash band columns.
  - Rival figures are estimates "now", not dated filings.
  - The copy no longer says rival finances are hidden.
  - Airline type moved under the name, and Outstations shows only when some airline has one.
- Probe, 2015 LAX: the player is worth $240-350M in year one on $150M cash. World-field rivals with 30-45 aircraft are worth $0.6-2.3B at 2015 margins of 5-15%. Healthy, or rich: check against a 1979 start once task #19 lands.
- Next from the proposal: an M&A pilot priced on this valuation (one engine for both directions), the inbox and goal panel, then hedging.
- Gate: desktop 25, data 87, sim 602, app 376; build OK; e2e 64/64 in both looks (new checks: fuel, company value). Artifact republished.

## claude/nifty-pasteur-xev7d3: deep dive on 8d01b88, batch 1 fixes and rival decision cycle (12 Dec 2026)
- Capacity forecast (the Chicago bug): category and hub pools counted members' hours on non-category routes only from flown reports, so on day zero of Open skies the Narrowbody pool showed 66.5 h free and ORD-BOS at 12/wk silently cut ATL 3>0, DTW 3>1, PHL 3>2. Pools now count each route's planned share (sim `plannedShareHours`); the flown figure stays separate. 12/wk Boston is now capped at 7/wk. Test: planner/chicago.test.ts.
- Displacement: route previews list the routes a change cuts (`displaced`). The creator and inspector show "Cuts ORD-ATL 3>0 · ..." with the company effect and a "Protect them" action (`protectedFrequency`: highest frequency that cuts nothing); the button reads "Open and cut flights" / "Apply and cut flights". New e2e check on the Open skies case.
- Labels: Fleet columns "Planned / available h/wk" and "Unplanned h/wk" with a flown figure; a negative free value reads "short N" on Fleet, Hub Board and the creator gauge. Continue on the start screen keeps its accent fill in the hall look (was 1.13:1; now about 5.3:1 light, 9:1 dark, both looks). Loyalty comparison: "Operating, next 30 days" and "Card cash, illustrative" groups, signing and per-cardholder payments split. Inspector chart no longer dates 1 Jan 1979 as 1978. Rivals list: "Not flying yet" / "Starting, aircraft due Mon YYYY" instead of "Operating" for airlines with no routes.
- Idle rival field, root causes (not economics): (1) the rival step counted weeks from 2015 (`day / 7`), so before 2015 every `week > 0` guard failed and no airline in a 1970 or 1979 start ever made a decision, and no startups appeared; weeks now count from the field's origin. (2) `sizingDemand` used undated 2015 demand, so 1979 rivals planned their maximum frequency and flew at 38% load; it now uses the dated base with growth, and entries and seeding also try a middle frequency. Open skies medium: 7 of 50 airlines flying at start -> 30, 45 of 49 by 1982 (432 routes, about 2015's growth rate); hard 13 -> 56, then 62 of 65. The few still idle are legacy carriers on thin 1979 markets (India, West Africa, inland South America): that is task #19 and needs sourced era fares. Test: rivals/earlyField.test.ts (mutation-checked).
- Reactive reviews: a player cut of 25% or more in a market, or an exit, brings forward one rival review within the week (incumbent adds about half the removed seats or orders aircraft; else an airline based at either end considers entry). News names the cause and always reaches the player. 91-day cooldown per airline and market (`reactedUntil`), separate from price-war memory. Save/reload mid-run continues identically. Test: rivals/reactive.test.ts.
- Not done, on purpose: ranking entries by profit per block hour. Rivals lease or order aircraft freely, so their scarce resources are cash and entry slots; ranking by hours would favour tiny routes. A future-entrant field was not needed once the decision cycle ran: the idle few show as "Not flying yet".
- Balance note: the 2015 passive-start means are unchanged (easy 10.3 -> 11.8%, medium 4.7 -> 5.9%, hard -0.4 -> -0.3%), but one hard seed's cash fell to 0.80x; hard's per-seed floor is now 0.75x.
- Deferred features from the brief: goal panel, inbox, layout pass, fuel index, company value, M&A, planning session, fleet succession, expansion shortlist, commercial strategies, short scenarios.
- Gate: desktop 25, data 87, sim 580, app 376; build OK; e2e 60/60 in both looks.

## claude/nifty-pasteur-xev7d3: loyalty readable (playtest brief on e9955db, 12 Dec 2026)
- Loyalty comparison on the Service page: None / Miles / Miles + elite tiers as columns, on today's fleet, fares and rivals at full effect (sim `previewAmenities`, the same cost lines the daily step books). Rows: cost over 30 days, passengers a week, an example route, profit over the next 30 days, card money in year one (sim `cardYearEstimate`: all three deals at a typical bid, signing included), and what a switch does. A tier switch never moves cash. Closing is blocked while a deal runs.
- Co-brand cards: each offer shows its term end and low/base/high totals (sim `cardDealForecast`, market x 0.7/1/1.3). "Review" opens the terms with the early-exit rule before Sign. A running deal keeps its signed terms on screen (bank, signing date, payment, rate, end). "End deal" confirms and shows the repayment.
- Exploit closed: ending a deal repays the unserved share of the signing payment (`earlyExitRepayment`). Ten sign/end loops used to mint $21M.
- 30-day ledger (sim `AmenityState.ledger`, `ledgerTotals`): costs by line, card payments, Wi-Fi sales, signing payments and repayments, cardholders with the change. The game counts cardholders only; programme members are not modelled, and the page says so.
- Finance: a "Service & loyalty" cost column (these costs used to sit in "Fleet & corporate"). Revenue splits into "Tickets" and "Card & Wi-Fi". Signing payments are cash, not revenue. The indirect-cost line now scales with ticket revenue only (card income was inflating it).
- Tests: sim loyalty.test.ts (11: clawback loops, pro-rata, ledger reconciles to lastCostUsd, forecast closed form, preview = model difference, a full agreement from signing through save/load, downgrade, expiry and renewal); app helpers (preview cost matches the next day's booked cost to 1%), finance; e2e "service and loyalty" now drives the comparison and the review step.
- Balance finding (not changed): on a 4-route, 8-aircraft start, Miles alone costs $2.6M over 180 days and elite $4.3M. With all three cards it is ahead only on the signing money (+$1.7M at LAX, -$0.3M at LHR). The flat $6-10K/day programme cost does not scale with airline size; scaling it with fleet or passengers is the obvious fix and needs an owner call.
- P1 fleet hours: hub and category hour pools now count hours the type's aircraft actually flew (sim `flownBlockHours`, `hubFlownHours`), including hours on routes outside the pool, so a substituted ATR shows under the ATR. The hub board labels both figures: "X flown · Y committed / Z h, F free".
- P1 forecasts: the first-week briefing now splits its result into "Routes +$X · company costs -$Y", which sum to the company figure. Its weakest route uses the same report the inspector shows (`routeReports` or the live model's prelim figure), labelled "a week at today's rate".
- P2: in the regulated era a full route advises frequency or a bigger aircraft, not a fare rise. Sandbox: the pill reads "Route draft"; a hub or outstation is labelled "separate purchase" before the click and in the confirmation. The e2e test checks that Back leaves cash unchanged and that paying charges exactly the disclosed sum.
- P2 tutorial step 9: could not reproduce on this build. One Finance click opens Finance, closes the drawer and advances to step 10 in both looks, at 1440x900, 1280x720, 1024x768 and 1024x640, with the clock paused or running, on a replay, and after Continue. `setView` has cleared the drawer since fd44836, which is older than e9955db. New e2e test "tutorial step 9" covers the drawer-open path (light) and the closed-by-hand path (dark), and it fails if `setView` stops clearing the drawer. If a tester sees it again, the exact click path is needed.
- Gate: desktop 25, data 87, sim 570, app 375; build OK; e2e 58/58 in both looks.

## claude/nifty-pasteur-xev7d3: owner batch of 12 Dec (categories, map start, amenities, scenarios, rivals, fonts)
- Fonts: one type system (hub-board fonts) in both looks, form controls and map labels.
- Rivals: airlines on every continent in every start year (South America and Africa were empty).
- Categories by default: new games start with size-class categories; every order goes into a category (no "None"; "+ New category"); the route creator's "Fly with" defaults to the type's category.
- Start screen: pick the home airport on a world map with continent zoom; the nearest dot to the click wins (London dots overlap). The list stays for keyboard use.
- Scenarios: each has a fictional airline name and a realistic brief.
- Service & loyalty page (Alt+[): catering, IFE, Wi-Fi, hub lounges, loyalty programme, co-brand cards with fictional banks. See docs/design/policies-clock-scenarios.md, "Owner answers". Amenity quality feeds the demand model; costs and card income go into daily finance.
- Known gaps: rivals have no amenities; Offers-panel purchases of an uncovered type are not forced into a category; starting routes stay on their own type; the Categories panel still has a block-text hint.
- Gate: desktop 25, data 87, sim 558, app 371; build OK; e2e 56/56 in both skins. Artifact republished.

## claude/nifty-pasteur-xev7d3: Scenarios page and design note (12 Dec 2026)
- docs/design/policies-clock-scenarios.md: amenities (catering, IFE, Wi-Fi, lounges) as company policy; ways to cool the clock (route ramp-up recommended; auto-slow on events conflicts with the owner's earlier "never slow for deliveries" request); a Scenarios page and history-inspired airlines (needs a decision on real names and a sourced data lane). Open questions for the owner at the end.
- Scenarios page (start screen, Scenarios): six starts from 1970 to 2018 (scenarios/catalog.ts), picture cards, and the chosen one's brief and goal. The goal is checked and shown at the campaign review. The scenario id is kept in saves (bridge extras). No new data: every start is an existing year, hub and difficulty.
- Tests: catalog (each start valid, picture in service that year, starts and runs a week), goal checks, save round trip; e2e "scenarios page" in both themes.
- Text audit (4-5 sentence rule), measured in the browser on the hall skin: Orders 0 sentences (confirm step is one line: deposit, not refundable), Offers 0, Competitors 4, Cabin designer 2-4. No change needed; explanatory notes stay behind the (i) toggle.
- Gate: desktop 25, data 87, sim 537, app 361; e2e 54/54 in both skins.

## claude/nifty-pasteur-xev7d3: playtest follow-ups, part 2 (12 Dec 2026)
- One profit basis: before the first daily report, the routes list, inspector and editor all show the live model's estimate, marked "prelim."; the editor's "now" figure and its delta come from the same two numbers. The editor's frequency chart is shape-only once a live preview exists.
- Distress: the game pauses the day distress starts and again 14 days before bankruptcy.
- New game: a fresh start clears selection and dialogs and fits the map to the new network; a "Your first week" briefing card (revenue, costs, profit, weakest route) follows. The start-year hint says the airport map is modern (older airports that shared a code, such as Stapleton DEN, show as today's).
- Map shows one competitor at a time (the biggest by default), with "All competitors" in the picker.
- Leases now always confirm, with the monthly bill, when it starts, and the last 30 days' earnings beside it.
- Cabin editor shows profit per flight exactly, with a delta against the standard layout. Hub move dialog says a terminal changes fees only.
- Sim, demand (choice.ts): recapture passes now weigh the outside option, and the no-travel option's fare term uses the same distance-scaled fare sensitivity as itineraries. Both bugs let an 85% fare policy walk long-haul economy to 5-7x the market (HND-SFO). Starting economies move under 10% (LAX -10% from Hawaii).
- Sim, fare policy: the automatic controller no longer raises economy above 3x the benchmark fare (FARE_SOLVER_PARAMS.ceilingBenchmarkMultiple).
- Sim, starting routes: the least-losing fallback for thin hubs compares every slot and avoids near-empty choices (GRU no longer puts a 777 on a 500 km hop).
- Known: on Hard, rivals that cut a big market (HND-SFO) do not re-enter it, so a fare policy still earns well above passive play there (2-year probe, policy vs passive: Hard HND 174-442M vs 41-80M; Medium within about 1.5x). Rival re-entry into high-yield markets is the next sim item.
- Gate: desktop 25, data 87, sim 537, app 351; e2e 52/52 in both skins.

## claude/nifty-pasteur-xev7d3: rendered aircraft side views (12 Dec 2026)
- 125 photoreal white-tail side views from the owner's zip replace the generated SVGs: `packages/app/public/aircraft/<typeId>.webp` (trimmed to the alpha box, 800 px wide, WebP q88, ~3 MB total). `aircraft/images.ts` points at `.webp`; the test checks every type has a valid WebP under 120 KB. Source note in `packages/data/SOURCES.md`.
- `scripts/sideviews/render.mjs` now refuses to run without `--out`, so it cannot overwrite the renders.
- Images fill their frame (not to common scale); tiles use object-fit contain. Soft drop shadow in `aircraft/picker.css`, both themes.
- Possible re-render nits for the image author: Concorde (no nose droop/delta read), 747-8 (hump looks flat), Trident (reads as a 727).
- Checks: typecheck, test (25/87/533/342), build pass; e2e 52/52 in hall and classic. Fleet and picker screenshots reviewed in light and dark.
- Playtest report (`d296682` build, 64/100) triaged in chat; see "Playtest follow-ups" when started.

## claude/nifty-pasteur-xev7d3: blue light look, route creator rebuilt, Orders as graphics, flat buttons (12 Dec 2026)
- Owner feedback: no yellow with black; light mode with the classic blue; still far too much text, never a text block, show information as graphics; Orders and the route creator singled out; the route creator redone; buttons looked dated (glossy).
- Hall skin now uses the classic blue palette from `theme.css` (no own palette); signs are blue, flap tiles navy, the Routes board and time controls follow the theme. Default theme is light for new players (`store.ts`, `index.html`); a saved choice still wins.
- Route creator (`routes/RouteCreator.tsx`, new `routes/creatorParts.tsx`, sandbox block in `routes/routes.css`), both skins: market strip (route arc with distance, passengers/wk, segment bar, rival tags), plan column (aircraft, frequency with a Best star, block-hours gauge, hub callout, clickable profit-by-frequency chart), result column (profit, load and share rings, status chips, colour-coded fare boxes with market fills, Options for target load and category). Explanations moved to tooltips. Airport field Filter/Pick on map are icon buttons (same accessible names). Hub callout trimmed to one line plus buttons ($10M/$50M).
- Orders (`views/OrdersView.tsx`, `shell.css`): financing cards are split bars (20/80, 10% + monthly ticks); the eight-line quote is one price line and a cash bar (deposit now, at delivery, already owed, room left) with a legend; details in tooltips.
- Buttons (`ui/buttons.css`): no gloss; solid face, hairline shadow, lift on hover, scale(.97) on press. Hall signs flat too.
- Checks: typecheck, test (25/87/533/342), build pass; e2e 52/52 in hall and classic, both themes. Screenshots reviewed: creator at 1440x900 and 1280x720 (light, dark, classic), Orders light.
- Next: Competitors and Cabin designer text pass.

## claude/nifty-pasteur-xev7d3: departure-hall look (concept C), the new default (12 Dec 2026)
- Owner decision: concept C (Departure hall) is the general theming; keep the classic look alive. Settings > Look switches "Departure hall" / "Classic" (store `skin`, key `arg-skin`, URL `?skin=hall|classic`; `document.documentElement.dataset.skin`). Hall is the default.
- All hall styling is in `app/src/skins/hall.css`, every rule scoped to `:root[data-skin="hall"]`; the classic sheets are unchanged. Small hall-only markup: split-flap readouts (`ui/Flap.tsx`) for date, cash and 30-day profit in the top bar; HOLD / ON TIME status in the time pill; ten-lamp load gauge on Routes; aircraft drawing in each Fleet type row; one-word sign labels (`views.ts` `short`).
- Layout in hall: the left rail becomes a band of yellow wayfinding signs under the top bar (current view black with yellow text; Settings at the far right; icon-only below 900 px). Routes is a dark departures board. Signs, flap tiles, the board and the time pill stay dark/yellow in both themes; the hall around them follows light or dark.
- Text budget (lane 3 rule) in hall: page intros, setting descriptions, footnotes, the categories explainer, Hubs/Fare policy/Hub board intros and achievement descriptions are hidden; the (i) button in the top bar shows them (`explain`, not persisted). Warnings, statuses, empty states and decisions always show. Not yet audited view by view against the 4-5 sentence limit: Orders financing cards, Competitors notes, Cabin designer.
- Fonts bundled (offline, Steam): @fontsource Inter 400/600/700/800 and JetBrains Mono 600/700, latin subset, OFL-1.1.
- e2e: `--skin hall|classic` (default hall); date read via textContent (flap tiles), view-text checks case-insensitive (hall headings are uppercase). 52/52 in both skins, both themes. typecheck, test, build pass.
- Aircraft drawings: the owner has another model redoing all 125; it will arrive as a zip to unpack into `app/public/aircraft/<id>.svg` (same ids, side view, nose left, transparent, common scale). An unfinished 737 nose/cockpit/nacelle pass from this session was set aside uncommitted. Do not run `pnpm sideviews` once the new art lands: it overwrites those files.

## claude/nifty-pasteur-xev7d3: button depth, press animation, click sound (lane 1 of the UI overhaul; 12 Dec 2026)
- Owner decisions (12 Dec 2026): no Thingiverse or other third-party 3D models (licences, print meshes, Steam port); the side-view drawings stay the aircraft art. UI overhaul runs as three lanes: 1 buttons and sound (this), 2 drawings in Fleet and Routes plus airline tail colours, 3 text reduction.
- Lane 3 rule from the owner: at most 4 to 5 sentences of text on screen in total at any time, outside the tutorial (which may be text heavy). Part of the game is the player exploring features. Labels and numbers are not sentences.
- `app/src/ui/buttons.css` (imported last): raised buttons get a sheen, lit top edge, shaded base and short drop shadow, and sink 1 px with an inset shadow when pressed; toggled-on buttons (aria-pressed, .on) sit pressed in; flat buttons (segment cells, speed cells, toolbar, tabs, row and link buttons; one explicit list) get no depth and a tint when pressed. Raised rules use `:where()` (no specificity) so component rules still win; global and primary button fills moved from `background` to `background-color` so the sheen survives. Dark theme depth relies on light (lit edge) more than shadow. Reduced motion: no movement.
- `app/src/ui/clickSound.ts`: click synthesized with Web Audio (no audio asset or licence), on pointerdown and Enter/Space on buttons and role=button/switch/tab/option; toggles pitch up when switching on and down when off; 45 ms throttle; skipped while the tab is hidden; `data-sound="off"` silences a subtree. Settings: "Click sound" switch and volume (store `soundOn`, `soundVolume`, keys `arg-sound`, `arg-volume`; default on, 60). Offline render: 25 ms, peak about -18 dBFS at 60 and -12 dBFS at 100, no clipping. Tests: `ui/clickSound.test.ts` (3).
- Checked in Chromium (Playwright), dark and light, 1440x900: every view (Planner is flagged off) has no transparent button with a shadow; press transform and inset shadow present; one click per press; mute silences and persists; no console errors. typecheck, test (987) and build pass; e2e 52/52.
- UI concepts for comparison (owner request): design canvas "Air Route Game: UI concepts" (claude.ai artifact, private to the owner): A Flight deck, B Ops desk, C Departure hall.

## lane/aircraft-sideviews (original side-view drawings replace the tile photos; 25 Nov 2026)
- Every aircraft type (125) now has an original white-tail side-view drawing in `app/public/aircraft/<id>.svg`, generated by `pnpm --filter @arg/app sideviews` from family specs in `app/scripts/sideviews/fleet/*.mjs` (builder `jet.mjs`, primitives `lib.mjs`). Shading is contour-following (SVG blur filters), with smooth Catmull-Rom outlines, wing undersides, gear bays, flap-track fairings, winglet styles (blended, split, sharklet, fence, canted, raked, A350), trijet tail engines (S-duct and straight-through), high-wing props/pods, Caravelle triangular windows, A350 window mask and 747 hump.
- The 120 Wikimedia photos, `images.json` and the Settings photo credits are removed; `aircraft/images.ts` now serves the drawings listed in `aircraft/drawings.json` (written by the generator). Tiles use `img.ap-drawing` (object-fit: contain); the old `SideView` silhouette remains the fallback for a type without a drawing. e2e selector updated (e2e not run).
- Sources and confidence in packages/data/SOURCES.md "Aircraft side views". Many heights/stations are RECALLED or ESTIMATE; the 737-800 was fitted against a scaled elevation.
- Follow-up pass (same day): S-duct intakes on the 727, Trident and L-1011 now sweep into the fin leading edge; rear-mounted pods show a fuselage shadow instead of a visible pylon stub; ATR 72 has a full-length nacelle with chin intake and an airfoil-section wing; BAe 146 wing raised with pods hung on pylons; high-wing gear sponsons streamlined; Concorde wing redrawn as a cambered delta with drooping outer wing, raised stance, raked-intake nacelles with eyelid nozzles.
- Not done: far-side engines/gear, engine options per operator, per-variant door layouts beyond one common configuration. Size: 5.1 MB raw, about 640 KB gzipped, lazy-loaded per family.

## claude/eager-heisenberg-23plhs: tutorial mode and playtest fixes (26 Nov 2026)
- Tutorial game mode (start screen, "Tutorial: 1978, before deregulation"): LAX, 1 January 1978, easy, endless, two B727-200ADV and two DC9-30, no routes. A coach card (app `tutorial/TutorialCoach.tsx`) walks 14 steps that finish on what the player does: open Fleet, accept the CAB's LAX-PHX certificate, run two weeks, inspect the route and change its frequency, accept LAX-SEA and LAX-LAS, visit Finance, Competitors, Orders, run to deregulation, open a route of their own. Skip at any step.
- Regulation until the Airline Deregulation Act (24 Oct 1978): the bridge refuses openRoute/openCategoryRoute for pairs the Board has not awarded (code `regulated`), the route creator shows a toast instead of opening, and the clock pauses on the day the Act is signed. Awards are interstate only (intrastate LAX-SFO was outside the CAB). History notes in the card copy; no invented figures (fares are the model's benchmark fare).
- Tutorial state lives in the bridge's save extras (`BridgeExtras.tutorial`, validated, optional; no contracts or sim change), so it survives save, autosave and Continue. Logic in `tutorial/script.ts` (pure); tests `tutorial/script.test.ts` (8), `tutorial/bridge.test.ts` (4).
- Bridge: a pause from inside the game (deregulation, bankruptcy, campaign review) now ends the day batch on that day; `advance` returns the days actually stepped.
- Bug fixed (sim `serialize.ts`): saves of games that started before 2015 (negative days) were rejected as "the day is invalid", so any pre-2015 game could not be loaded or continued. The floor is now 1 January of MIN_START_YEAR. Test in `serialize.test.ts`; the app "day negative" damaged-save case now uses a day before the earliest start.
- Playtest fixes (Haiku playtests of 25 Nov): route creator no longer offers "Move aircraft" when nothing can move, and shows dashes instead of a projection when capped to 0/wk; Competitors "By airport" table wraps destinations so Seats/wk stays on screen at 1440 px; Orders scrolls the Confirm step into view; bankruptcy card says Continue/Load returns to the last pre-bankruptcy save; start screen says the chosen fleet is free and does not come out of cash, and names why a type cannot be added.
- Checked in Chromium (Playwright): full tutorial playthrough in dark and light at 1440x900 and at 390 px (no horizontal scroll), no console errors; the fixes above at 1440x900. e2e not run. Not done: rivals still open routes freely during the regulated era; the "+ New route" buttons stay enabled (they explain the rule on click).

## lane/new-types (23 Nov 2026)
- New aircraft: Boeing 777-9 (2027), Airbus A321LR (2018) and A321XLR (2024), Embraer E190-E2 (2018) and E195-E2 (2019), with overwater limits and cabin geometry. Figures and which are derived or estimated: data SOURCES.md "New-generation types". No photos yet; rival fleets do not use them yet.
- Related: lane/runway-sector (PR #25) gives every type the short-sector runway allowance (E175 into Salem).
## Session of 22 Nov 2026 (one PR per lane, all branched from #14; merge #14 first)
- #14 lands #12 (world field) and #13 (Competitors screen) on main: they had been merged into stacked branches only.
- lane/globe-antimeridian (#15): land polygons crossing 180 degrees are split at load, so no ring of northern ocean is shaded as land.
- lane/order-details (#16): order aircraft into a category; each pending order lists its aircraft (seats F/J/W/Y, category, delivery hub, date); aircraft on order can change delivery hub (sim `setAircraftHub` accepts status delivery).
- lane/route-competitors (#17): the route creator and every standalone projection use the world field's real competitors (`setLiveRivalsSource`), not the classic stand-in rival.
- lane/fare-policy-target (#18): fare-policy targets hold on hub routes. Connecting passengers are capped at the target load factor, the solve raises fares for connecting demand (bias), and through fares follow the legs' fare level. Seed 2015, 85% policy: every starting route settles at 83-87% (was 100%).
- lane/contracts-cabin-deck (#19, contracts only) and lane/upper-deck (#20): cabin sections may sit on the upper deck. 747 upstairs: single aisle, business 1-1 or 2-2, economy 3-3; A380 upstairs: twin aisle, economy 2-4-2. Per-deck validation, comfort, defaults, presets, designer and seat map. Older layouts with no upper-deck section keep the old rule and draw on the main deck.
- lane/city-click-route (#21): clicking a city opens a new route (a hub or outstation as origin, any other city as destination from the home hub); the airport information panel is gone. Real mouse clicks on markers not verified (WebGL picking fails while the browser pane is hidden); the click handler was.
- lane/secondary-airports (#22): SBD, CLD, CCR, JRF and the same-population pairs ORF/PHF, WAW/WMI, TFS/TFN join metro groups with small shares (SOURCES.md), so each takes a limited slice of its metro instead of a whole metro.
- lane/difficulty (#23): Easy / Medium / Hard on the start screen (sim `rivals/config.ts DIFFICULTY`): starting cash 250 / 150 / 90M; world field 35 / 50 / 65 airlines, decision cycle 10 / 8 / 6 weeks, 1 / 2 / 3 entries per decision, entry size x0.8 / 1 / 1.2, overhead +3 / 0 / -3 points, 0 / 1 / 3 airlines placed at or nearest the home hub. Medium now also places one airline at the home hub. Two-year run, seed 2015: rival routes 427 / 820 / 1,173; starting routes contested 1 / 1 / 2 of 4.
- lane/passive-margin (built on lane/difficulty): the passive-start balance issue. Rival incumbents fly every starting market from day one (`WorldIntensity.startCoverage` Easy 0.65 / Medium 0.8 / Hard 1.0 of carried demand; legacy carriers first on long-haul; outstations within the 500 h cap) and in the world field the player pays the rivals' legacy indirect share, 15.5% of revenue (`finance/indirect.ts`, Finance shows it under Sales). Passive player, seed 2015, two years: net margin 14.4% / 11.5% / 2.8% (cash 250M to 342M, 150M to 220M, 90M to 105M); before 46% / 45% / 42%. Classic field unchanged. Tests: `sim/src/rivals/passiveStart.test.ts` (3); `world.test.ts` set-up allows incumbent outstations; `difficulty.test.ts` compares rival seats on the starting markets. Details: MODEL.md "Passive start in the world field". Still open: maintenance is suspended (re-check these margins when it returns); route margins in the inspector stay at 30-60% (contribution before fleet, corporate and indirect costs).
- Known flakes, unchanged: the rivals ten-year timing test and the metro cache timing test fail under the full parallel run and pass alone.

## lane/rivals-screen (20 Nov 2026; built on lane/rival-world)
- Renamed in the UI (owner, 20 Nov 2026): "Rivals" is now "Competitors" everywhere the player reads it (nav, page, campaign review, route screens, start screen, damaged-save message). Code names (`rivals`, `RivalAirline`) are unchanged.
- Rivals screen rebuilt around places and the player's own routes. By airport (default; chips for your hubs, outstations and route ends, or search any airport): every airline there with its role (Hub, Outstation, Flies here), where it flies from that airport with frequency, departures and seats, and recent moves there (entries, exits, orders, outstations, fare policy). Your routes: nonstop and one-stop competitors per route (one-stops through a rival's own base, same no-double-back rule as the sim). Airlines: hub, outstations, fleet band, routes, aircraft on order; detail grouped by base. Schedules only, no finances.
- App `rivals/helpers.ts`: `airportPresence`, `routeCompetitors`, `newsAt`; `RivalListItem` gains outstations and onOrder, `RivalsView` gains news. Tests: 4 new in `rivals/helpers.test.ts`. Checked in the preview browser on a world-field game (LAX: 1 hub airline, 14 more flying in) and at 390 px (no horizontal scroll). e2e not run.

## lane/rival-world (20 Nov 2026; built on lane/outstations)
- New games get a generated field of 50 rival airlines, each with its hub at a different airport of the top 100 by model demand (sim `rivals` world field, RIVALS.md "World field"). They follow the player's hub and outstation rules, order aircraft (routes wait for deliveries), open and close routes, and set a network fare policy. Each airline decides on its own week of an 8-week cycle. Startups refill the field.
- No invisible stand-in competitors in the world field: the player's routes and hub connections compete only with the rivals' nonstops and their one-stops through their own bases (`competitorItinerariesFor`). The classic field (sim default, old saves, calibration tests) is unchanged.
- Tests: `sim/src/rivals/world.test.ts` (12). Two-year run, seed 2015: 50 airlines, 534 to 945 routes, about 100 orders, 30 outstations, no bankruptcies, 34 ms per game day.
- Balance pass (RIVALS.md): rivals now size routes for 50-70% of the market (no stand-ins), fare ceiling 1.2, extra overhead; year-3 medians low-cost 16%, legacy 15%, regional 4%, rival routes 83% full. The player's starting routes are repriced against the real field (75% local load, at most 1.4x).
- Not done: rivals' P&L has no connecting passengers. The player's passive margin is about 40% in seed 2015 because three LAX starting routes have no rival at all in the generated field (open question for the owner). The Rivals screen still shows the old list (lane/rivals-screen).

## lane/outstations (20 Nov 2026)
- Outstations: `openOutstation` (USD 10M, sim `fleet/hubs.ts OUTSTATION_PARAMS`). Like a hub, aircraft can be based and delivered there and routes start there; unlike a hub, the player's flights touching the airport (either end, round-trip block hours on the planning type) are capped at 500 a week (`outstationBlockHours`, refused with `outstation_full` on open or edit). Hubs stay unlimited; `unlockHub` on an outstation upgrades it (full USD 50M). Stored in `SimState.outstations` (not contracts; old saves have none). Game-design figures, not real data.
- App: Hubs screen opens an outstation or a hub, and lists outstations with hours used / free, routes and "Make hub"; the new-route callout offers both; Fleet moves and Orders delivery list hubs and outstations.
- Tests: `sim/src/fleet/outstations.test.ts` (9). Checked in the preview browser: opening SEA charges USD 10M and lists it at 0 / 500 h. Not done: rivals do not use outstations yet (next lane).
## lane/half-speed (20 Nov 2026)
- Every game speed runs at half its old rate (owner request, to leave room for a larger rival field): speeds 1-5 are now 0.25 / 0.5 / 1.5 / 3.5 / 15 game days per real second (sim `time/clock.ts DAYS_PER_SECOND`). The real bridge clamps a frame to 500 ms (was 250), so the top speed still steps up to 7 days per frame. Tests and the e2e rate check updated; e2e not run locally.

## lane/categories-hub-filter (18 Nov 2026)
- Fleet: the Aircraft categories panel is open by default, above the fleet list. The Hub filter now applies to it: aircraft counts and block hours (used / available) are for the chosen hub, like the type rows (sim `categoryBlockHours(state, id, hub)`, app `categoryCounts`). The category dropdown counts follow the hub too.
- Test: `categoryCounts` in app `fleet/categories.test.ts`. Checked in the preview browser: panel open on arrival; LAX+SFO with 2 aircraft moved to SFO shows 2 aircraft, 133 h at SFO, matching the type table.
## lane/connecting-scale (17 Nov 2026; no cap on connecting markets)
- Every sensible through market (no double-back, at least 5 potential passengers a week) is now evaluated, so a hub's connecting traffic grows with its routes: each hub's 30 largest markets with the full model, every other one with a fast tier (`route/connectFast.ts`: same choice utilities, cached shares re-solved on a rolling weekly cycle, seats shared in proportion to demand). The network-wide cap of 12 and the per-route guarantee are gone. Details, calibration and cost in MODEL.md 9c.
- DXB test hub, 14 a week per spoke: 20 destinations 13% of boardings connecting (12 ms per game day), 60 destinations 42% (27 ms), 150 destinations 58% (76 ms). Fast tier vs full model: 0.93-1.02 in total; single markets vary from about half to twice.
- Route reports list their 25 largest markets plus `otherMarkets`; `viaHub` gives exact per-hub totals; the hub board uses them and says "And N smaller markets, included in the totals above". No contracts change.
- Tests: `sim/src/route/connectFast.test.ts` (8), hub board `buildConnectingAnalysis` (2). Balance harness: identical to main.
- Not verified: the hub board note in a browser; `pnpm perf` not run; the rivals ten-year timing test fails under the full parallel run (passes alone, 42 s), as before.

## lane/category-followups (18 Nov 2026)
- Routes list shows a categorised route's category in the Aircraft column (with "(category)"; the planning type in the tooltip).
- New-route previews opened into a category are priced as the scheduler would fly them (the category's aircraft and block-hour pool): `previewNewRoute(state, draft, day, categoryId)`. The scheduler now looks categories up by assignment, so a draft route can carry one.
- DC-8-10 photo (United DC-8-11, CC BY 3.0): all 120 types now have a tile photo.
- Globe performance, measured in a unit test (the browser pane was hidden, so frame rate was not measured): with 500 routes and 1,006 airports the per-refresh work is about 5-8 ms (marker choice 2 ms, horizon clipping 3 ms, layer rebuild 3 ms). The refresh while the globe moves is now capped at about 30 per second, with an exact pass when it stops. Map drawing time (MapLibre and deck.gl) is not included and was not measured.

## lane/aircraft-categories (17 Nov 2026; built on lane/start-fleet-menu)
- Aircraft categories (sim planner/categories.ts, commands createCategory, updateCategory, deleteCategory, setAircraftCategory, setRouteCategory, openCategoryRoute): player-made groups of aircraft. Aircraft join by type automatically (automatic types) or one by one (explicit placement wins; explicit none overrides). A route assigned to a category may be flown by any active aircraft of the category based at either end; categorised routes are scheduled before the others, each month ranked by average demand per departure (passengers who wanted the flight before seats ran out, plus connecting passengers), and the highest-ranked routes take the largest aircraft (by seats) first. Last month's order stands unless a lower route has over 12% more demand per departure and the live model says the network earns more with the swap (planner/rebalance.ts); this stops the monthly flip-flop that ranking by load factor caused. Route checks use the category block-hour pool. Old saves are unchanged (all planner fields optional).
- Fleet view: category filter, Aircraft categories panel (create, edit automatic types, delete, block hours), Set category in the selection bar, Seats F/J/W/Y and Category columns, types sorted A-Z with natural number order. Route creator: Fly with this type or a category. Route inspector: Aircraft category selector with the pool hours.
- Not done: the Routes list Aircraft column still shows the planning type, not the category; previews of a categorised route are priced on its planning type, not the mix the scheduler will fly. The demand figure still leans slightly on aircraft size (the choice model gives more seats a little more share).

## lane/start-fleet-menu (17 Nov 2026; built on lane/aircraft-photos)
- Starting fleet: the start screen offers "Standard fleet and routes" or "Choose my own ($500M)": brand-new owned aircraft delivered on day one, up to $500M at list price and 40 aircraft, types in service in the start year (sim `startingScenario` option `startFleet`, `startFleetError`). No starting routes; cash is the usual $150M. The campaign grade baseline is starting cash plus the fleet's list value. Not done: no routes are suggested for a chosen fleet.
- Game menu in the top bar: Quick save, Save to a slot or file, Load a game, Quit to main menu (autosaves first; Continue brings the game back).
- A300B2 and A300B4-100 maxSeats 281/336 to 345 (same fuselage and doors as the B4-200; source note in data SOURCES.md).

## lane/owner-backlog (owner's list of 15 Nov 2026; on top of lane/connecting-floor)
- Pandemic: the 2020-23 demand shock now applies only to games that started in 1990 or earlier (`pandemicEnabled`, sim `demand/pandemic.ts`); `SimParams.pandemic` true/false still forces it. Existing saves from later start years lose the shock on the next day. The balance harness therefore runs without it unless `pandemic: true` is passed.
- New route panel: a small card (21rem, top right) while the two airports are being picked, and the map keeps its full width; it grows to the full sandbox once both ends are set.
- Map: globe projection (maplibre-gl 4.7 to 5.24, deck.gl overlay interleaved). deck.gl draws without the depth test; far-side markers, aircraft and line parts are removed from the data (`clipPaths`, `transform.isLocationOccluded`). Airport labels are HTML over the map. "World" preset = whole globe turned to the current view.
  Regressions to revisit: icon and text layers do not draw in this mode, so aircraft are discs (no plane icon, no heading) and the near-zoom airport glyph is a disc. LOD, labels and clipping are recomputed on every animation frame while the globe moves; frame rate with a large network was not measured.
- Seat maps: 747 family and A380 show an upper and a main deck (`cabin/decks.ts`). Display only: rows from the front of the layout are drawn upstairs. The upper-deck share of length and its width are ESTIMATES, not sourced. The 747-8 Intercontinental was added afterwards (`B747-8I`, lane/aircraft-747-8; sources in packages/data/SOURCES.md; runway and fuel burn are derived, no tile photo).
- Hub board: "Connecting passengers at <hub>" section (passengers changing planes a week, share of passengers, seats they fill, through revenue, table of through markets); the route table shows connecting passengers a week as well as the share.
- Aircraft tile photos (replaced 17 Nov 2026, lane/aircraft-photos; superseded 25 Nov 2026 by lane/aircraft-sideviews drawings): one Wikimedia Commons photo per type (CC BY, CC BY-SA, CC0 or public domain only) for 119 of 120 types, chosen for a whole aircraft in side view and a white or mostly white livery where one exists; every pick was looked at. Manifest with author, licence and Commons link in `app/src/aircraft/images.json`; credits in Settings and as tile tooltips. Some types show a close variant of the family (e.g. A330-800 shows an A330-900, 707-120 shows a 707-320B). No photo: DC-8-10 (drawn side view). Several older types have colourful liveries because no white one was found.
- Gate: typecheck, test (data 83, sim 471, app 261), build green. Checked in the preview browser: globe, compact panel and expansion, hub board section, A380 two-deck map. Not checked: light theme, e2e (map checks will need updating for the globe), 747 seat map on screen, dragging performance.

## lane/connecting-floor (connecting passengers never exactly 0 when an onward connection exists; 15 Nov 2026)
- Cause: only the 12 largest through markets of the whole network were evaluated, so a small spoke into a busy hub (MRY-LAX with 8 routes out of LAX) got 0; full flights and sub-0.5 results also gave 0; the inspector then said "no hub connections on this route" although connections existed. Hub ownership was not a cause.
- Fix (sim `route/network.ts`, details and sources in MODEL.md 9b): each route's 2 largest sensible through markets are always evaluated; a small floor (`CONNECTING_FLOOR`: up to 1% of local passengers, at least 2 a week each way) tops up the rest, taking seats from local passengers on a full flight; connections that double back (over 2x the direct distance) get no floor. No contracts change. Inspector "Connecting" line now gives the real reason for a 0 (`onwardConnectionStatus`, `connectingText`).
- Tests: `sim/src/route/connectingFloor.test.ts` (8), `connectingText` in app `helpers.test.ts`. Gate: typecheck, test (data 83, sim 470, app 259), build green. Balance harness: passive margins within 0.2 points of before.
- Not verified: the inspector text in a browser; e2e not run; `pnpm perf` not run (up to 2 extra market evaluations per route per day); the hub board was not changed (it shows 0.0% when there is nothing to connect, with no reason). The real-data figures come from one secondary tabulation of the DOT survey; no sourced per-route share for small spokes was found, and the floor's slope, minimum and circuity limit are assumptions.
## Desktop port for Steam, step 2: Steamworks and achievements (15 Nov 2026; not committed)
- Desktop: `packages/desktop/src/steam.ts` wraps `steamworks.js` 0.4.0 (runtime dependency, external in the esbuild bundle, Windows binaries unpacked from the asar; Linux/macOS binaries excluded in `electron-builder.yml`). Steam is off unless an app id is set: env `ARG_STEAM_APP_ID`, else `steam_appid.txt` next to the exe (packaged) or in `packages/desktop` (dev, gitignored). No default id, on purpose (480 would show the owner as playing another game). With an id: init before app ready, overlay switches, relaunch through Steam when packaged and started outside it, `unlockAchievement(id)` (ids `/^[A-Z0-9_]{1,64}$/`). Bridge contract unchanged.
- Upload tooling: `packages/desktop/steam/` (VDF templates, README with partner-site steps, Auto-Cloud settings: root WinAppDataRoaming, `Air Route Game/saves`, `*.json`) and `pnpm --filter @arg/desktop steam:upload` (dry run prints the steamcmd command; `--run` executes; needs `STEAM_APP_ID`, `STEAM_DEPOT_ID`, `STEAM_USERNAME`). Never run so far.
- App: `packages/app/src/achievements/` has 13 achievements (`definitions.ts` is the id list to create in the Steam partner site): FIRST_ROUTE, ROUTES_25, FLEET_10/50/100, SECOND_HUB, FIVE_HUBS, FIRST_PROFITABLE_YEAR, LONG_HAUL (over 6,000 km), PANDEMIC_SURVIVOR, DISTRESS_RECOVERY, CAMPAIGN_GRADE_B, CAMPAIGN_GRADE_A. Pure `evaluate.ts`, facts from the bridge snapshot and `getSim()` (sim untouched), evaluated when the day, routes, hubs or review change. Unlocked ids, per-game progress and a desktop "pending for Steam" list (retried once per app start) live in localStorage `arg-achievements-v1`. Toast on unlock, "Achievements" list in Settings (web too). Off with `?mock`, `?fleetdemo`, `?stress`, `?ff`.
- Gate: typecheck, test (desktop 25, data 83, sim 462, app 296) and build all green. Smoke passes from the repo and from a packaged build (363 MB), logging `[steam] disabled: no app id configured` and `[smoke] steamworks module: found`.
- Not verified: anything on the real Steam path (init, overlay, unlocks, relaunch, Auto-Cloud, upload) since there is no app id yet; the achievement toast and Settings list were not looked at in a browser or Electron; DISTRESS_RECOVERY, PANDEMIC_SURVIVOR, the grade and large-fleet achievements are tested on constructed facts, not by playing to that state.
- electron-builder gotcha: a `files` list under `win:` replaces the top-level one and packs the whole package folder (1.4 GB asar). Keep file rules at the top level.
- Next: partner account and app id, create the 13 achievements and Auto-Cloud in the partner site, test with `steam_appid.txt`, app icon and exe metadata, installer or direct depot upload, browser-save import, Steam Deck check.

## Desktop port for Steam, step 1 (branch claude/game-steam-desktop-port-096ccc, 15 Nov 2026; not committed)
- New `packages/desktop` (`@arg/desktop`): Electron 45 shell. `src/main.ts` serves `packages/app/dist` on a custom `app://game/` scheme (app's Vite config untouched), sandboxed renderer, single instance, F11 fullscreen, external links open in the system browser. `src/preload.ts` exposes `window.argDesktop` (contract in `src/bridge.ts`; matching copy in `packages/app/src/platform/desktopBridge.ts`, keep both in sync). Saves are `<key>.json` files in `%APPDATA%\Air Route Game\saves` (`src/saves.ts`, atomic writes, strict key check). `src/steam.ts` is a stub (returns false).
- New `packages/app/src/platform/`: `getPlatform()` picks desktop when `window.argDesktop` exists, else web (IndexedDB as before). `save/store.ts getStore()` returns `getPlatform().saves`; slots map to `slot-auto`, `slot-1`..`slot-5`, list metadata is derived from the save text. Settings shows a Fullscreen switch and "Quit to desktop" (autosaves first) on desktop only.
- Commands: `pnpm desktop` (run), `pnpm --filter @arg/desktop smoke` (loads the game, checks bridge, save round trip and WebGL2, exits 0/1; `ARG_SMOKE_SHOT=<png path>` also skips the start screen and writes a screenshot), `pnpm desktop:dist` (electron-builder `--win dir` to `packages/desktop/release`).
- Gate on this branch: typecheck and build green; tests desktop 11, data 83, app 265, sim 461 of 462 under `pnpm test` (`world.test.ts` "a million lookups are cheap" is a 500 ms timing test that failed under parallel load and passes alone). Smoke passes from the repo and from the packaged exe (361 MB unpacked); the map renders.
- Electron 33 crashed its GPU process on this machine (Intel UHD) and left the map blank; Electron 45 does not. Do not downgrade.
- Machine notes: Node 26 + pnpm 10.28.0 installed 15 Nov (Node 26 has no corepack; pnpm came from `npm i -g`). Electron's postinstall can leave `dist` half-unpacked under Node 26: run `node install.js` in the electron package folder again. A running Bionic.exe on this PC holds `.asar` files open, which blocks deleting `node_modules/.pnpm/electron@33*` and `packages/desktop/release/win-unpacked`; the install here used `npm_config_virtual_store_dir=node_modules/.pnpm-v10` to get round it. Close Bionic, delete those folders and reinstall normally.
- Not done: Steamworks (init, overlay, achievements, Auto-Cloud on the saves folder, steamcmd upload scripts), import of existing browser saves, app icon and exe metadata (`signAndEditExecutable: false`), NSIS installer not built, resolution settings, quit prompt on window close, Steam Deck 1280x800 check, `ARG_DEV_URL` mode, e2e not run. Saving and loading through the game UI inside Electron was not exercised by hand (unit tests with a fake bridge plus the bridge round trip in smoke only).

## lane/finance-fixes, lane/fare-preview-fixes, lane/ui-fixes2 (follow-ups from the two verification playthroughs, 11 Nov 2026)
Two fresh 15-year playthroughs (careful: grade A, 112 aircraft; aggressive: 64 aircraft, grade F) found these; fixed here:
- Finance: campaign score counts undelivered purchase orders at price paid minus balance owed (a late widebody order no longer sinks the grade); `returnLease` folds its fee into the overdraft within the credit line and, in distress, still charges it when fee <= 12 months of the lease and overhead it stops (`distressReturnPaybackMonths`); one deposit rule (`depositRefusal`, error `credit_limit`) for purchases, leases and offers; every deposit is in `cashLog` ("Aircraft deposit", "Lease down payment (not refunded)") with a Finance "Aircraft deposits" panel. Not done: purchase balances paid at delivery are not in `cashLog`.
- Fares and previews: `previewNewRoute` returns requested/achievable frequency and hours needed/free and the creator says so; weekly fare controller never cuts below max(0.9 x cost-covering fare, 0.5 x benchmark fare) (`floorBreakEvenFraction`, `floorBenchmarkFraction`), with a "Floor binding" indicator and at most one notice per route per 91 days; suggested opening fare clears about 85% load; "Route is full" warning after 4 weeks at >=98% load with no target; profit labelled before/after ownership.
- UI: review and bankruptcy dialogs scroll with the grade header sticky and focus on the heading; Place order locks 1.5 s and asks for confirmation for purchases or deposits over $10M; inline notes when inputs are clamped (`shell/inputNotes.ts`; the 84/wk frequency cap is global); `usdM` switches to $B at 1e9; Move-aircraft list shows compatible movable aircraft first; one aircraft display name helper; start-year range from `earliestStartYear()`; cabin "Projected on" lists only the player's routes.
- Still open from these playthroughs: no balance sheet; delivery cards always suggest "add N/wk" on a fixed route; weekly rival frequency changes flood the feed and rivals add capacity during the pandemic; margins still 20-40% in good years and cash piles up (grade A at 3x start cash is trivial; buying is cheaper than leasing); fuel jumps to $4.1/gal in 2026 (series seam); sim text such as "(A320) delivered" uses raw ids; cabin-designer pill overlap at 1280x720 not verified in a browser; route preview figures are still the scheduler's capped result.

## lane/hub-move (fix a missing or empty origin hub from the route creator)
- The creator's Plan section shows a callout when the origin is not an unlocked hub ("Unlock hub for $50M", disabled if cash is short) or has no aircraft of the chosen type or too few free block hours ("Move aircraft to <ORIGIN>": multi-select with tail, type, age, current hub and +h/wk free). Aircraft on routes, on order, in the hangar or stored are disabled with a reason. Reuses `unlockHub` and `setAircraftHub`; `setAircraftHub` itself does not check routes, so the idle-only guard is app-side (`routes/hubMove.ts`). Preview and Open route update at once. e2e check: LAS to PHX.
- Not done: the frequency default is not recomputed after a move ("Use best" covers it).

## lane/balance-calibration (pandemic, fuel, margins, used offers)
Answers the QA open items on balance. Details and sources: MODEL.md "Pandemic shock and margin calibration", fuel and offers sections.
- (Superseded 15 Nov 2026: the shock now applies only to games started in 1990 or earlier, see lane/owner-backlog.) 2020-23 pandemic demand shock (`demand/pandemic.ts`, sourced anchors BTS/IATA, intra-year path and 2022-24 recovery are assumptions), five dated notices, off via `SimParams.pandemic=false` / `startingScenario(..., {pandemic:false})`; games starting after it are untouched. Passive airline revenue falls 45-55% in 2020.
- Fuel series now runs past 2040 (FRED annual means to 2025, BTS 2026, then +2%/yr, flagged as assumption). `corporateOverheadPerDay` 8,000 to 32,000. Used offers: about 6 a year (was about 24), max 5 open, discounts capped at 50% (launch deals 10-20%).
- Harness: `pnpm --filter @arg/sim balance -- --games 2 --years 15`. Passive bot margin mostly 7-19% outside 2020; aggressive "greedy" bot is erratic (-20% to +18%) and one seed goes bankrupt in 2022 after the pandemic.
- Approximations: West Coast fuel premium, within-year fuel shape, post-Oct-2026 fuel path, pandemic recovery curve, offer discount bands. Maintenance is still suspended; re-check margins when it returns.

## lane/fleet-sales (sell aircraft, return leases, fleet-diversity cost)
Answers the QA open items "no aircraft sale or early return" and "no cost for a mixed fleet". Details: MODEL.md.
- Sim: `sellAircraft` (owned outright, paid immediately; value = min(book, price paid rolled forward) x 0.88 x 0.92 widebody x 0.8 obsolete; refused on a route, leased, on order or in the hangar, or if it would shrink the credit line while cash is below zero) and `returnLease` (3 months of lease as a fee, `DISPOSAL_PARAMS.leaseTerminationMonths`; no lease end dates exist, so no fee-free return). Diversity overhead: types beyond 4 cost $250k + $14k per aircraft per extra type per month (about 1% of revenue at 5 types, 5% at 12); `SimState.diversity`.
- App: Sell / Return in Fleet rows and bulk bar with a confirm dialog, "Fleet types" panel and P&L column in Finance; distress banner mentions selling.
- Not done: settlement delay, fee-free return at lease end.

## lane/campaign-end (campaign length and end-of-campaign review)
Answers the QA open item "no end of campaign".
- Start screen "Campaign length" (10 / 15 / 25 / Endless, default 15). `SimState.campaign` (absent = endless, so old saves load endless). The sim pauses on 1 Jan of the end year and shows a once-only review: score (equity = cash + depreciated owned aircraft - purchase balances owed; grade A 3x start cash, B 2x, C 1x, D 0x, F below zero), profit by year, fleet, routes, rival rank. Keep playing (endless) / Load / New game. Not shown for a bankrupt game.
- Not done: 25-year games end in 2040, past the 2025 data range (untested); `validateSimState` does not check the campaign field.

## lane/ui-polish (names and sandbox)
- One short aircraft name everywhere (`typeShortName`: A321ceo, A320neo, B737-800). The route sandbox has a visible "Close sandbox" button that restores the prior speed; Escape closes it (an open airport dropdown takes Escape first).

## lane/credit-bankruptcy (credit line, order guard, distress, bankruptcy)
Answers the QA open item "no credit limit or bankruptcy" (cash had reached -$567M to -$727M with no consequence). Details and parameters: MODEL.md "Credit line, distress and bankruptcy".
- Sim: credit limit (base $25M + 50% of owned-aircraft value + 1.5 months of revenue), 8% daily-charged overdraft interest, order funding guard (`credit_limit`), distress (cash below minus the limit) with monthly reminders, bankruptcy after 90 days of distress (sim freezes, commands refused with `bankrupt`), `cancelOrder` command (forfeits deposit). No contracts change (state lives in `SimState.credit`, commands in sim's `FinanceCommand`).
- App: Finance "Credit line" panel and an Interest column, distress banner under the top bar, game-over card (load or new game; no autosave of a bankrupt game), order quote shows the credit line and sim's verdict and disables Place order when refused, Pending orders has a confirmed Cancel.
- Not done: aircraft sales (another lane; once a sell command exists it is a natural third cure), no distress surcharge rate, no rival-style forced liquidation, e2e not extended, offers (accept) are not funding-guarded because they owe nothing at delivery.

## lane/fare-swing (weekly target-load-factor fare controller)
- Cause: the weekly solve priced for the day's random demand noise and matched one day's seasonal demand exactly, ignoring that the fare holds a week. Now: expected demand at mid-week, seasonal swing followed 70%, fare moved 85% of the log gap per week, at most 8% a week (FARE_SOLVER_PARAMS in route/routeModel.ts, rationale in its comment). Tests: route/fareController.test.ts. Annual mean load factor within 1.5 points of target; seasonal load factor floats up to ~8 points (seasonalFollow 1 restores tracking at the cost of the old swings).

## lane/qa-playtest-fixes (two scripted 15-year playthroughs, 8-10 Nov 2026; app plus small sim message changes)
Two agents played 2015-2029 from LAX with no context beyond "build a semi-realistic airline" (one drove `RealSimBridge` from a script, one drove the UI with Playwright). Fixed here:
- Route creator: Enter in an untouched airport field kept the airport but used to take the list's first row (LAX became ATL); `resolveEnter` (routes/airportSearch.ts, tested). Open route is disabled, with the reason as its tooltip, when the pair is already flown, the draft is invalid or the origin hub lacks block hours (the preview said feasible, the command refused). "Use best" is capped to what the hub can fly and priced on the same live model as the headline, and is hidden when it is not better. The chart note says it is the standalone model.
- Hubs: "Unlock a hub" is the searchable airport field, not a 1,000-entry select.
- Money text: `usdM`/`usdK` (sim/src/money.ts) so refusals read "-$167.5M", not "$-167.5M"; the duplicate-route message no longer says "route route-1".
- Orders: quantity must be a whole number 1-max (no silent rounding of 2.5, 0 or -3); the quote shows the balances already owed at delivery on open purchase orders and cash after all of them (`orderExposure.ts`). The sim still does not check cash at delivery (see open).
- Feed: "Offer expired" and "Offer expiring soon" are quiet notices; the 60-item trim drops routine notices before alerts; the cash alert repeats monthly while overdrawn and says what to do. Dock pill no longer shows "0" next to "5 new".
- Fare policy: the route inspector shows the effective target and its source ("88% from fare policy ...") and warns that a typed fare will be overwritten weekly (`describeEffectiveTarget`).
- Decision cards: a frequency increase is offered only when the route's own forecast says it adds profit, and in steps of at most half the current frequency (no more "add 37 a week" on a 180 km route).
- Start screen: the hint no longer shifts the label grid; New game starts paused. Autosave also runs on `pagehide` (best effort). Cabin designer warns at 100% length. "Connections -0%" reads "Connections at full fare". Order and unlock inputs are themed in dark mode. Unused `COMMAND_PARAMS.depositFraction` (0.15) removed; the live deposit is `FINANCING_PARAMS.purchaseDownFraction` (20%).
- Gate: `pnpm install --frozen-lockfile`, typecheck, test (data 82, sim 382, app 202), build all green; e2e 48/48 (24 checks x 2 themes, no console errors). The Hubs e2e check now types the code into the "Unlock a hub" field instead of using a select.
Still open after the follow-up lanes (credit/bankruptcy, fleet sales, balance, campaign end, fare swing, UI polish are done; see their entries):
- Greedy-bot margins are erratic; maintenance (A/B/C/D) is suspended; 25-year campaigns run past the 2025 data range; `validateSimState` does not check the campaign field.
- Seasonal load factor floats up to ~8 points under the fare controller (`seasonalFollow` is the dial).

## lane/start-year (optional start year, prior-generation aircraft)
- Start year: the new game form has a Start year field (default 2015). The sim takes `startYear` and `presentYear` in `startingScenario` (`startYearError` in sim/src/time/startYear.ts validates them; the sim never reads a clock). The campaign calendar is absolute (day 0 = 2015-01-01, negative before), so `jan1Day(year)` gives the start day and every year-keyed rule still works. 2015 is byte-identical to before.
- Floor: MIN_START_YEAR = 1965, but the effective earliest start is 1972: the data has no sourced aircraft in production before the DC-10-30 (introduced 1972). Confirmed and omitted types (707, DC-8, DC-9, 727, 737-100/200, 747-100/200/300, L-1011, 767-200, A300) are listed in packages/data/SOURCES.md with the missing fields. Adding them lowers the floor automatically.
- Next step for 1965: sourced unit prices (and the other missing fields) for the 707, DC-8, DC-9 and 727 are required before a 1965 start has a fleet; until then the effective earliest start stays 1972.
- Tests: no existing test asserted the old 2015-only order list, so none were changed. The 2015 order list now includes types recently out of production (767-300ER, endYear 2014). The Start year field is covered by one realBridge test, not by e2e.
- Availability: `canOrderNew` (sim/src/fleet/availability.ts) is the one order rule, used by the sim's orderAircraft, the app's order list and the picker. A type is orderable in production, or for RECENT_OUT_OF_PRODUCTION_YEARS (1) after its endYear, and introduced within the order lead. Used sales need a type built within 25 years (USED_SALE_MAX_YEARS_AFTER_END). Behaviour change in 2015: the 767-300ER (endYear 2014) can be ordered new in 2015.
- Production end field: the existing `endYear` (AircraftType in contracts) is the production-end field; no new field and no contract change. The econ-fleet lane's obsolescence and 30-year cap read the same `endYear`.
- Era starts: for start years other than 2015 the starting fleet and routes use the type in production that year closest in seats (same wide/narrow body); deriveHubRoutes takes that plan. Rival entrants launch relative to the start (RivalsState.originDay, absent = 0 in old saves).
- Known limits: fuel and carbon series clamp before 2015 (no pre-2015 price sourced); demand growth runs backward from 2015; rival field and fares are 2015 calibration; DC-10 cabin geometry is an ESTIMATE.

## lane/hub-fleet (hub rules, fleet multiselect; from Mark's backlog)
- Only the home hub is owned at the start. `unlockHub` (cost `COMMAND_PARAMS.hubUnlockUsd` = $50M) adds a hub, charges cash and writes a `world.cashLog` entry. Errors: `already_hub`, `insufficient_cash`, `unknown_airport`.
- `world.ownedHubs` is the hub list. Saves without it keep the old derived set (home, aircraft bases, terminal keys), see `ownedHubsOf` in sim fleet/hubs.ts.
- `setAircraftHub` and `orderAircraft` (new optional `deliveryHubId`, default home) refuse non-owned hubs with `not_a_hub`.
- Fleet: move selects list owned hubs only; row checkboxes with a bulk bar (move to hub, cabin change for one type). Orders: delivery hub select. Hubs view: unlock control.
- Not done: offers still deliver to the home hub (acceptOffer has no hub field); hub board airport dropdown still lists all airports; `setHubTerminal` is not limited to owned hubs.
- Gate (lane/hub-fleet): `pnpm install --frozen-lockfile`, typecheck, test (data 82, sim 338, app 190), build all pass with no lane fixes needed; e2e 48/48 (24 checks x 2 themes) against a dev server on port 5260.

## lane/open-tickets (route inspector load factor, cleanup)
- Route inspector: "Target load factor" row (value or "off") in Schedule and fares, and a field in Adjust (50-95, blank = off) that dispatches `updateRoute` with `targetLoadFactor` number or null; sim errors (`invalid_target_load_factor`) shown inline and as a toast. Parse/format/describe helpers in `routes/helpers.ts` (shared with the creator, tested in `helpers.test.ts`). RouteCreator no longer carries a local cast (fixed in 94e1cb5).
- Removed the "Auto-pause on events" setting: store field and localStorage key, `useSim` feed, bridge `setAutoPause` and `autoPause` option, Settings switch, and the e2e toggling around the speed checks.

## lane/sim-policy (fare policies, connection markdown, hub slots, terminal fees; sim side only)
- Implemented in packages/sim (details in MODEL.md "lane/sim-policy"): commands `setFarePolicy` / `removeFarePolicy` / `setHubTerminal` (typed errors `invalid_fare_policy`, `unknown_policy`, `unknown_terminal`), `routeCategories`, `effectiveTargetLoadFactor` (weekly solve now uses route target, else policy target), `connectionMarkdown` in route/network.ts (0 = byte-identical), `hubCongestion`, slot fees (company-level daily cost, ledger line "Slot and terminal fees" via `weeklySlotFees`), `insufficient_slots` on open/update route (non-notional fleet only).
- UI API: `dispatch({kind:"setFarePolicy", policy})`, `dispatch({kind:"removeFarePolicy", id})`, `dispatch({kind:"setHubTerminal", airportId, terminalId})` on the real bridge (already generic, nothing to add); read `hubCongestion(bridge.getSim(), airportId)`, `weeklySlotFees(sim)`, `routeCategories(route, sim.airports, playerHubs(sim))`, `effectiveTargetLoadFactor(route, sim.world.farePolicies, sim.airports, playerHubs(sim))`. The mock bridge ignores the new commands.
- Slot and fee constants are estimates (SLOT_PARAMS). Terminal data arrives from another lane in packages/data; without it every airport has the implicit terminal "MAIN".
- Tests: route/policy.test.ts (15). Soak `--games 3 --years 3`: 0 violations, cash identity exact (3279 days), replays identical. Slot fees lower all cash figures slightly versus earlier runs.

## lane/fleet-fix (owner feedback)
- Route inspector banner: `typeOwnership` / `ownershipReason` (routes/helpers.ts, tested) count owned, free and on-route aircraft from the fleet. "You own no X" only when none is owned; otherwise "your N X are all flying other routes" or the free count.
- Fleet view is the type table only: cards and sort bar removed (fleetSort.ts deleted). Each aircraft row in the expansion has "Move to hub" and "Cabin" (opens the cabin/refit dialog, same as before).
- Notifications: only aircraft deliveries raise a card (`sim/decisions.ts`). Rival fare-cut, low-load and heavy-check cards were removed by owner request (fareCut.ts deleted). No delivery or notice pauses the clock; the dock no longer auto-opens or auto-expands. The Settings "Auto-pause on events" switch was removed (lane/open-tickets): it had no trigger and no effect.
## lane/lf-sim (target load factor per route)
- `Route.targetLoadFactor?` (0.5..0.95). Weekly step (day % 7 === 0) re-prices routes with a target: `fareScaleForTargetLoadFactor` (bisection, 30 steps, 0.4x..2.5x of the current fares) through the same week evaluation as the live report; all fare classes scale together. Fares written back to `route.fares`; routes without a target are untouched.
- `updateRoute` patch takes `targetLoadFactor` number or null (clears); out of range returns `invalid_target_load_factor`.
- Tests: `route/fareSolver.test.ts` (7). Gate: typecheck green; sim 301 (293 excl. qa + 8 qa), app 149, data 23; build green.
- Note: load factor falls as economy fares rise, so a higher target lowers fares (the spec's "fare rises when target is raised" was not implemented).

## lane/fleet-app (fleet type table, route block hours)
- Fleet view: type table (in service, on order, free block h/wk, used/available h, Order button per type), hub filter, inline expansion to aircraft with a per-aircraft "Move to hub" select (dispatches setAircraftHub). Card list and sort bar kept below.
- Route sandbox: type picker lists only owned or on-order types; block hours needed vs free at the origin hub shown live; default frequency capped to what the origin hub can fly; insufficient_block_hours shown inline.
- Pure helpers: `packages/app/src/fleet/typeTable.ts` (tested), `typeBlockHours` in sim `fleet/hubs.ts` (tested).
- Gate: install, typecheck, test (data 23, sim 294, app 149), build, e2e 46/46. e2e route check now bases one B737-800 at SFO via the Fleet view first.

## Route creation layout (lane/route-ui)
- Route sandbox is 880 px wide and fits 1280x720 and 1440x900 without scrolling: Plan column (aircraft, flights/wk with +/-, block-hour readout, fares) and Market/Projection column; messages and buttons in a footer.
- New "Target load factor" field (percent 50-95, blank = off, hint "Fares adjust to hit this"). It is sent on openRoute as `targetLoadFactor` via a widened draft type; it has no effect until Route.targetLoadFactor merges in contracts (lane/lf-sim). Inspector and updateRoute patch not wired here.
- Gate: install, typecheck, test (data 23, sim 294, app 149), build, e2e 46/46.

# Build status (update at the end of every work session)

Last updated: Wed 11 Nov 2026 (lane/qa-playtest-fixes). Gate green on the lane: typecheck, test (data 82, sim 462, app 247), build, e2e 50/50. Credit/bankruptcy, fare-swing, UI polish, aircraft sales, campaign end, balance calibration and hub-move and the three follow-up lanes are all merged on this lane. Not yet merged to main.

Last updated: Fri 6 Nov 2026: globe (1,006 airports, tiers, presets), terminals, slots, fare policy, Hubs and Fare policy panels merged on lane/integration-globe; gate green (data 82, sim 330, app ~176). e2e full suite not re-run.

Last updated: Thu 5 Nov 2026 (merged lane/save-safe, lane/hub-board). Gate green: typecheck, test (data 23, sim 301, app 156), build. e2e not re-run. B01, B05, B06, B10 verified already fixed on main.

Last updated: Tue 3 Nov 2026 (lane/world-int). Gate green: install --frozen-lockfile, typecheck, test (data 23, sim 279, app 143), build, e2e 46/46 (23 checks x 2 themes). Soak `--games 8 --det 1`: 8 games x 10 y, 0 violations, cash identity exact over 29144 days, determinism replay byte-identical, 373 s total (mean 42 s/game). See "World integration lane" below.

Last updated: Tue 3 Nov 2026 (lane/qa-ui). On lane/qa-ui typecheck, test (data 15, sim 197, app 97) and build pass, and the Playwright e2e passes (22 checks per theme). `main` itself was last verified before this lane.

Legend used below: **implemented** = code exists and works in play; **tested** = unit/e2e/soak coverage exists (stated per item); **known broken** = a reproduced defect, listed under "Known issues". "done" in the table means implemented.

Last updated: Mon 2 Nov 2026 (UTC morning). `main` passes typecheck, test (data 13, sim 197, app 82; on lane/nomaint) and build.
Last updated: Mon 2 Nov 2026 (UTC morning). `main` passes typecheck, test and build. lane/orwa: data 15, sim 191, app 82 tests.
lane/qa-save: data 15, sim 224, app 94; typecheck, test, build pass.

## lane/qa-forecast (SQA B02, B04, B11, suggestion 7)
- Route inspector previews, the seasonal chart and the type-swap comparison now run the live model (`previewRoutePatch`, `seasonalRouteProfit`, see MODEL.md "Route forecasts"); route sandbox headline uses `previewNewRoute` (own fleet, rivals, network) and falls back to the standalone projection, labelled "Planned, not yet operating", when no aircraft could fly it.
- Substituted aircraft: capacity and costs follow the aircraft that fly (weighted by round trips); inspector shows "Planned A321, flown by 2 x B737-800" with a banner; open-route warnings are toasted.
- Planner header: "N current, M upcoming" (current = short all along). Aircraft picker and route sandbox show nominal and usable range (`usableRangeKm`).
- Open: sandbox frequency sweep and best-type search are still the standalone model; network re-price omits cabin service multipliers; QA.md not refreshed.

## lane/world-app (app side of the US + Europe expansion)
- Fleet view sorts (type, status, tail, age; asc/desc) live in the UI store; comparators in views/fleetSort.ts (tested).
- Map: land.json now holds all US states plus Europe (focus) and world context from world-atlas 50m (about 1.0 MB raw, +316 KB gzip vs 35 KB / 9 KB before; script `pnpm --filter @arg/app exec node scripts/build-geo.mjs`). Western Aleutians (lon > 0) are dropped from land and Aleutian airports are drawn at lon - 360 (displayLon) so arcs stay continuous.
- Presets: West Coast, United States, Europe, Alaska, Hawaii, World (fit all airports); last camera remembered in localStorage `arg-camera`; palette entries "Map: show ...".
- LOD (map/lod.ts): markers chosen by rank, screen spacing and a zoom budget; labels are decluttered from that set; hit-testing only sees drawn markers. Hubs now scale (up to 24) and keep one per land mass.
- Pickers: AirportField searches code/city/name/state/country (accent-folded), filter chips (continent, country, state) appear when the data has more than one option. Names in routes/geoNames.ts fall back to raw codes. Rivals market table is capped, scrolls and filters.
- Dev stress: `node scripts/dev-stress-airports.mjs <OurAirports airports.csv>` writes gitignored src/dev/stress-airports.local.json (fabricated economics); open `?mock=1&stress=600`. `node scripts/screenshots.mjs --world` takes the world shots.
- Caveats: far band (zoom < 4.7) still shows hub corridors, so Europe and US presets show corridors until zoomed; Aleutian land is not drawn; sim/route creation do not know stress-only airports.

## Task table (T1-T18 from the Week-One Build Plan doc)
| Task | State | Notes |
| --- | --- | --- |
| T1 scaffold | done | pnpm workspaces, CI |
| T2 contracts | done | packages/contracts |
| T3 airports | done | 42 CA/HI airports, plus 18 OR/WA airports (lane/orwa), see packages/data/SOURCES.md |
| T4 aircraft | done | 29 types, verified against Wikipedia/Boeing docs; unverified items listed in SOURCES.md |
| T5 map shell | done | offline MapLibre+deck.gl, light/dark, semantic zoom |
| T6 route layers | done | arcs, aircraft glyphs, selection. Overlapping arcs and crude coastline remain |
| T7 demand/choice | done | packages/sim, see MODEL.md |
| T8 connections/hubs | done | hub connecting passengers in stepDay (route/network.ts), see MODEL.md 9a |
| T9 finance and time | done | ledger, clock, speeds 0-5 |
| T10 UI shell | done | top bar, toolbar, feed, decision cards, command palette |
| T11 route inspector/creation | done | sandbox, inspector, why-ledger lines |
| T12 fleet/order book/checks | done | orders with delivery delays, A-D checks, scheduler, Fleet/Orders views, cabin layout in order form and refits |
| T13 offers panel | done (lane/offers) | launch, end-of-life, flash-sale and used offers; Offers tab, popup, badge. See MODEL.md "Offers" |
| T14 basic rivals | done: sim and UI wired; tested by sim tests and rivals helper unit tests | sim + Rivals view, competition block in route inspector, map competitor layer, rival fare-cut decision cards (match / partial + frequency / hold; one at a time) |
| T15 why ledger and hub board | done (lane/hub-board) | ledger in inspector; hub board view (Alt+0, palette) with departures/arrivals board and block-hour panel; no per-flight times in sim |
| T16 save/load, cabin sliders, light polish | done | Cabin sliders done: designer view, order and refit editors (lane/cabin, see MODEL.md "Cabin"); save/load done (lane/saveui): IndexedDB 5 slots + autosave (monthly, tab hide), Ctrl+S, export/import, start screen (skip with ?newgame/?seed/?nostart/?ff/?mock/?paused) |
| T17 QA and balance bots | done (first pass) | bots + BALANCE.md; soak (30 games), fuzz, Playwright e2e (22 checks x 2 themes since lane/qa-ui: modal focus, narrow widths, pill overlap added), QA.md with manual checklist. Tested: sim invariants, save round-trip (unit), rivals helpers (unit). Not covered by e2e: save/load, start screen and rivals flows. Independent SQA 2 Nov 2026: 6.5/10, findings in QA.md |
| T18 deploy and hardening | partly done (lane/ship) | manualChunks vendor split, build:single, deploy.yml, netlify.toml, DEPLOY.md, build stamp in Settings. Nothing deployed yet; needs Mark's Cloudflare secrets |

## Fleet planner notes (lane/planner)
- Planner view (toolbar, Alt+4, palette "Go to Planner"): swimlane timeline, Issues with suggested cover, route fallback types, aircraft panel. Sim side in packages/sim/src/planner, see MODEL.md "Fleet planner". `?fleetdemo` loads a 36-aircraft fleet.
- TODO for the uifix lane: the heavy-check decision card (app/src/sim/decisions.ts checkCard + shell/DecisionCard.tsx) should offer "Plan cover" calling `usePlanner.getState().focus(aircraftId)` (planner/store.ts opens the planner on that aircraft).
- Data limit: widebodies cannot serve OGG (runway 2133 m vs 2650-3200 m needed), so LAX-OGG cannot be swapped to an A330 by any means; the planner shows the reason in the pin list.

## Maintenance suspended (lane/nomaint)
- `MAINTENANCE_ENABLED = false` in packages/sim/src/fleet/maintenance.ts suspends A-D checks, check clocks, deferrals, heavy-check decision cards, check costs and the per-hour maintenance ledger line. Flip to `true` to bring it all back; nothing was deleted. Cabin refits still work (own downtime and cost, no check slot). Details: MODEL.md section 7, QA.md "Maintenance switch".
- Tests that exercise maintenance switch it on with `setMaintenanceEnabledForTests(true)` (fleet, planner, economics, one scenario test); `fleet/maintenanceOff.test.ts` covers the off state (3-year run, zero events).
- App hides it when off: heavy-check cards, Planner B/C/D/A legend entries, Fleet "Next check" and "In check" wording, Finance Maintenance column. Planner keeps assignments, deliveries, pins, spares and coverage gaps from deliveries and refits.
- Balance: removing maintenance raises margins slightly (see BALANCE.md note); re-run bots and soak when re-enabling.

## Known issues to fix next
Known broken (reproduced by the independent SQA, 2 Nov 2026; details and locations in QA.md "Open issues"):
- B01 a damaged save can replace and break the running game (validate, then swap).
- B02 route-change profit deltas mix preview and live models; fare-cut estimates inherit this and are labelled "est.".
- B03 no player bankruptcy rule or credit limit: 8 of 12 SQA games and 23 of 30 bot games end with negative cash.
- B04 substituted aircraft use the requested type's economics. B05 three default cabins fail cabin rules. B06 regular-order discounts have no lasting effect. B10 an unchanged refit charges money. B11 planner header counts 0 issues while the Issues tab shows one.
Not built yet: first-session tutorial, goals and end-of-campaign review, hub board (T15), why-ledger beyond the inspector, deploy (needs Mark's Cloudflare secrets), Web Worker for the sim (about 0.9 ms/day on the main thread).
Other notes:
- Rival bankruptcies are rare (only Ember Air in the seed-2015 baseline); the 2020 pandemic is not modelled; rivals now react to player fares only through the fare-cut cards.
- Balance lane (packages/sim/BALANCE.md): aircraft order discount has no economic effect (B06); starting fleet is 8 aircraft (3x 737-800, A320, 2x 757, 2x 777).
- Bundle split into react/maplibre/deckgl/app chunks; the map is the home view so all chunks load up front.
- Decision cards expire after 45 days. An opened (peeked) notification dock still floats over page content until minimised with Esc or J. Finance cash chart y-axis labels may clip; toasts can overlap page headers on non-map views.
- Fixed in lane/qa-ui: B07, B08, B09 and the dock-overlap note (see below).

## QA/UI lane notes (lane/qa-ui)
- Supported minimum width 360 px (desktop is the target). Top bar: two rows below 560 px, date moves to the time pill between 561 and 900 px, sparkline hidden below 900 px, airline name truncates. Settings controls stack below 700 px; the map zoom control moves to the right edge at narrow widths.
- `--pill-clear` (5.25 rem, shell.css) is the bottom strip reserved under every view for the time pill and the collapsed notification pill; the full-width route panel (narrow) stops above it.
- `shell/Modal.tsx` + `shell/focusTrap.ts`: the only modal implementation (portal to body, inert background, Tab trap, Escape/backdrop close, focus return). Use it for any new dialog; do not hand-roll `aria-modal`.
- Notification dock: decision cards carry `routeId` (fare cut, low load, delivery) and link to the route in Routes; unresolved decisions sort above offers and routine notices (`sortDecisions`), "Decide later" ones after the active ones. Fare-cut options show estimated weekly profit change and load (`sim/fareCut.ts`).
- Screenshots: take your own with Playwright at 1280x720, 633x615, 390x844 in both themes; QA e2e also saves `qa-<theme>-narrow-*.png`.

- Player bankruptcy rule missing (QA.md bug 1): 23 of 30 bot games end with negative cash and nothing happens.
- Hub board (T15) not built. First-party SQA by the owner is next: follow the checklist in QA.md.
- Rivals UI not wired (market view of competitors, rival news cards); bankruptcies rare in normal play, so few distressed lots (see RIVALS.md).
- Save/load (IndexedDB), hub board, QA Playwright smoke tests, deploy not started. Sim still on main thread.
- Rival bankruptcies: only Ember Air fails in the seed-2015 baseline; consider shocks (2020 pandemic is not modelled).
- Balance lane (see packages/sim/BALANCE.md): rivals do not react to player fares; no bankruptcy rule in the sim; no pandemic shock.
- Balance lane changed the starting fleet to 8 aircraft (3x 737-800, A320, 2x 757, 2x 777) and edited two app tests (realBridge.test.ts) that depended on the old LAX-SAN bug and the 13-aircraft fleet.
- Sim runs on the main thread (about 0.9 ms/day); move to a Web Worker later.
- Bundle split into react/maplibre/deckgl/app chunks (T18); initial load still fetches all since the map is the home view.
- Toasts overlap page headers on non-map views; Finance cash chart y-axis labels may clip.
- Decision cards expire after 45 days.

## Fleet hubs lane (lane/fleet-sim, sim only)
- Block-hour pools per hub and type (`packages/sim/src/fleet/hubs.ts`): `hubBlockHours`, `routeHourSummary` (live figures for the UI), `blockHoursPerFrequency`, `stampAircraftHubs`.
- `Aircraft.hubId` and `WorldState.homeHub` are optional. Absent means the home hub (`baseAirport`, else LAX). Scheduler: an aircraft flies only routes that touch its hub (origin or destination); no cross-hub substitution.
- `openRoute` and `updateRoute` refuse with `insufficient_block_hours` (needed vs free shown) when the origin hub's pool is short. The check is skipped when `notionalFleet` is on (sandbox). Pools count active aircraft only, so a route on a type still on order is refused until delivery.
- `setAircraftHub` command. Saves: no SAVE_VERSION bump (fields optional; load stamps `hubId` on every aircraft).
- Test fixtures that opened routes with no hub-based aircraft now add one (`testing/basedAircraft.ts`). Routes with no hub-based aircraft are underSupplied, not substituted. App UI for hubs is not built.

## Offers lane notes
- Ownership cost scales by net price / list (`ownershipFactor`) for offer orders and, since lane/qa-save, for ordinary orders too (volume discount 8-40% now lowers daily cost).
- Used/distressed aircraft arrive with age and hours but their check clocks start fresh.
- Offer popup has no screenshot yet (screenshots.mjs captures the Offers tab only).

## Usage rules from the owner
Mon afternoon/evening: keep about 30% free. Tue: unrestricted. Wed: none. Thu: after 3pm Pacific only. Fri-Sun: up to 80%. Finish early with cheaper models; quality can be revised later.

## Cabin lane notes
- Default layouts now validate for every type (A220 5-abreast, A350-1000 9-abreast); `fleet/layout.ts validateLayout` delegates to `cabin/rules.ts`, so orders, offers, refits and the designer share one rule set.
- Cabin geometry values are estimates (header of packages/sim/src/cabin/geometry.ts).
- Merge points: index.ts (export cabin, stepDay refit message), routeModel simulateRouteWeek (quality, fill ratios, cabinCost), ledger CabinInput.fillWeight and RouteInputs.cabinCost, commands.ts AnyCommand.

## Save/UI lane notes
- Save envelope in packages/sim/src/serialize.ts (SAVE_VERSION 1); bridge extras (feed, ledger, pending cards, decision engine) saved beside SimState. Loading starts paused.
- Screenshots: `node scripts/screenshots.mjs --saveui` (saveui-* files).
- Known: toasts overlap page headers; Delete-slot not offered; no Web Worker yet; extras are now validated (lane/qa-save).

## UIFIX lane notes (lane/uifix)
- Owner play-test feedback: AircraftPicker tile browser (manufacturer > family > variant, `packages/app/src/aircraft/`, `familyOf` in families.ts) replaces every type dropdown (orders, route sandbox, cabin designer, route swap); remembers last choice per picker in localStorage.
- Route inspector has an Aircraft section with guided type swap (updateRoute typeId, live projection, no-owned-aircraft warning and order link); also Routes table row action and command palette entries.
- Notification dock (`packages/app/src/notify/`) replaces EventFeed, Decisions and OfferPopup: draggable, minimizable, J toggles, Esc minimizes, corner and reset in Settings; auto-collapses to a pill on non-map views. Toasts are compact at top-center.
- Time controls are a floating pill at the bottom-right of the main area (class `time-pill`); date/cash/profit stay in the top bar.
- Screenshots: `node scripts/screenshots.mjs --uifix` (uifix-* files). Known: e2e speed-rate checks are timing-sensitive.

## Session note (post-playtest 1)
- Merged lane/uifix (aircraft picker tiles, route aircraft swap, notification dock, bottom-right time pill) and lane/planner.
- Runway rule: widebodies now use a stage-length requirement (`runwayRequiredM` in data, `simRunwayM` in sim) so A330/787 can serve OGG from the mainland; narrowbodies unchanged. 777s still cannot.
- Heavy-check decision cards link to the planner ("Plan cover in the planner").
- Open: hub board (T15), player bankruptcy rule, substituted-flight pricing uses requested type.

## Oregon/Washington lane notes (lane/orwa)
- Contracts: `Airport.region` is now "CA" | "HI" | "OR" | "WA" (first commit, contracts only).
- Data: 8 OR + 10 WA commercial-service airports (SEA PDX GEG BFI PAE BLI PSC EUG MFR RDM SLE OTH YKM ALW PUW LMT EAT PDT), generated by packages/data/scripts/gen_airports.py; sources and caveats in SOURCES.md. metroPopulation/gdp/tourism/slots are estimates; only SEA/PDX GDP has a fetched anchor.
- Region logic: `isLandPair` (data/geo.ts) = both ends in CA/OR/WA. `isOverwaterRoute` is false for any mainland pair and true mainland<->HI. sim `hasSurfaceAlternative` uses it (ground damping and the drive outside option now apply to CA-OR-WA pairs). Fuel: OR/WA priced like CA (no Pacific Northwest series). Random startup hubs may now be SEA/PDX.
- Demand: new Seattle metro in `DEFAULT_METROS` (SEA 0.88, PAE 0.08, BFI 0.04, tuning weights); Portland is single-airport so needs no entry. Calibration targets unchanged.
- Rivals: SFO-SEA/PDX for Pacific Crown, OAK/SAN-SEA/PDX for Kestrel, SMF/SJC-SEA/PDX for Sierra Jet, SFO-MFR/RDM/EUG/OTH for Golden State Express, plus a scheduled entrant Cascade Connect (regional, SEA/PDX, about mid 2015). LAX-SEA/PDX for Pacific Crown was dropped: the extra LAX connecting flow moved LAX-HNL yields enough to break the rival memory-relax test (test not loosened). The "five starting rivals" test is why Cascade Connect is an entrant, not a sixth starting airline.
- Map: new "Oregon/Washington" camera preset; "Both" is now "All" (bounds extended north to 49.3). land.json now has WA and OR as focus land plus MT as context (rebuild with `node packages/app/scripts/build-geo.mjs`). pickHubs guarantees a hub per region.
- Open: no annual-passenger or elevation columns exist for any airport; PAE is playable from 2015 though its terminal opened in 2019; Canadian cross-border demand at BLI is not modelled.

## QA-save lane notes (lane/qa-save, from SQA report B01/B05/B06/B10)
- B01: `validateSimState` (sim/serialize.ts) checks types and references in the whole state; `validateExtras` (app realBridge.ts) checks feed, ledger, pending cards, engine. `loadGame` validates, trial-steps one day on the loaded state, then swaps; any failure restores the previous bridge fields and the error shows in the Save UI. Old layouts are checked structurally only, so saves with pre-fix 6-abreast A220 cabins still load.
- B05: A220 defaults 5-abreast (A220-100 112 seats, was 114), A350-1000 9-abreast; order, offer and refit all use the cabin rules. Test iterates all types (cabin/consistency.test.ts, cabin.test.ts).
- B06: regular orders set `ownershipFactor = net / list`. Bots (12 x 10y): passive 351/658M (was 335/616), greedy 311/399M (was 274/285), bankruptcies 8/12, exploits 0, no recalibration needed.
- B10: `refitAircraft` with an identical layout returns `no_change` (no cash, no downtime); CabinDialog `requireChange` disables Start refit in the Fleet view. The Planner view's refit dialog does not pass `requireChange` yet (planner lane): the command still rejects it with a toast.

## World data lane notes (lane/world-data)
- Data only: packages/data now has 496 airports (233 US incl. AK/HI/DC, 263 Europe), `metros.ts` (26 multi-airport groups, shares are tuning weights), landmass-based `isLandPair`/`isOverwaterRoute`, and `canFlyOverwater` (ETOPS-radius alternate coverage, lets 180-minute narrowbodies and the 757 cross the North Atlantic via Newfoundland/Greenland/Iceland/Ireland). Conventions, formulas, evidence table and caveats are in packages/data/SOURCES.md ("World expansion"). All passenger counts, populations and GDP figures are recalled, not fetched (Wikipedia, FAA, Eurostat, World Bank were unreachable): spot-check.
- Data tests: 23 pass. Sim: 235 pass, 1 FAILS: `rivals.test.ts` "runs fast, keeps a plausible industry..." (a rival ends a 10-year run with cash 241M, above 3x its initial cash). Cause is in sim, not data: rivals expand over `ctx.airports` (engine.ts: hub filter `metroPopulation > 900_000 && slots >= 30`, route search over every airport), so the 496-airport world gives them far more profitable routes. Not fixed here (sim lane). App: 114 pass.
- Sim/app still treat the world as CA/HI/OR/WA in places (map camera presets, pickHubs, calendar/fuel by region "CA"|"HI"...): a later lane must scope or generalise them. Airports flagged X in SOURCES.md (TXL SXF RYG DSA) close during the campaign; the sim has no airport end dates yet.

## World sim lane notes (lane/world-sim)
- Sim is region-generic (docs: MODEL.md section 12, RIVALS.md "World field", BALANCE.md "Whole US and Europe world"). Gate runs green with all sim tests. SAVE_VERSION 2 (reads 1 and 2; `migrateV1` fills country/landmass and appends the airports a v1 save lacks).
- Open for other lanes: (done in lane/world-int: BER added, app uses `benchmarkFareFor`, overwater/closed errors shown, camera and hubs checked.)
- Regional constants are estimates, flagged in MODEL.md section 12. Alaska has no surface alternative. Kestrel Air shrinks to a few routes.

## World integration lane (lane/world-int)
Playtested the expanded world through the UI (Playwright, `packages/app/scripts/playtest.mjs`: fresh 2015 game, orders 2 B787-9, opens LAX-JFK, JFK-LHR, LHR-CDG, FRA-MAD, ANC-FAI, SEA-ANC, HNL-OGG, runs 90 days, dumps Routes/Fleet/Planner/Rivals/Finance/Orders text and screenshots, fails on console errors). All seven routes open, show regional fares (FRA-MAD $135 market, LHR-CDG $86), load factors and profits, previews work, the map draws them, the rivals view lists the 13 carriers incl. the European ones, no console errors or warnings.
- Defects found and fixed: (1) route sandbox, route inspector, cabin projection and rival presence used the US-only `benchmarkFare(km)`; now `benchmarkFareFor(a, b)` (`marketFares(km, a, b)`). (2) Sandbox default aircraft ignored the owned fleet (LAX-JFK came up as a B777-300ER the airline did not own, LHR-CDG as an E175, HNL-OGG as a 777 that then starved the existing 777 routes); it now defaults to the most profitable type the airline has in service. (3) Sandbox default frequency came from the standalone model and fell to 1 a week whenever nothing paid; it is now sized with `previewNewRoute` on the live network (own profit plus effect on other routes, full schedule preferred), standalone only as fallback. (4) The app's draft validation reported a generic `cannot_fly`; it now uses the sim's `routeFeasibilityError` (new export in commands.ts, shared with the open-route command), so closed airports, range, runway and overwater limits give the specific messages (`airport_closed`, `out_of_range`, `runway_too_short`, `overwater_limit`) in the sandbox and the toast of the real command. (5) Far-zoom map drew hub corridors for any network, so LHR-ZRH looked like LHR-FRA and LHR-MAD like LHR-IBZ; networks of 30 routes or fewer now draw their real routes at every zoom (`AGG_ROUTE_THRESHOLD`). (6) The map camera did not follow the home airport: starting at another hub flies to the matching preset (`presetForAirport`).
- Starting airline selectable: start screen has an airline name field (default Skybridge Pacific) and a home airport list (60 largest, US and Europe groups, LAX default); see MODEL.md 12a. `startingScenario(..., { hub, name })`, `hubCandidates`, `deriveHubRoutes`. LAX default is byte-identical (tested by comparing the whole state).
- BER added to packages/data (OurAirports EDDB, runway 4000 m, EU-MAINLAND, flag C, pax 25000 placeholder), metro BER group TXL/SXF/BER, SOURCES.md updated and evidence table regenerated. Two existing world tests that assumed "no BER" were moved to a window (26-30 Oct 2020) where it is still true; new tests: Berlin served after Nov 2020 and FRA-BER refused before opening.
- Flaky e2e '[light] speed 4': root cause is not sim cost. Measured: the clock runs at the right rate (speed 4: 25 days in 3.6 s; speed 5: 28 days/s) and a day costs about 7 ms, so the main thread keeps up. With 13 rivals in a 496-airport world a rival decision card appears within a few days and auto-pause stops the game, so the measurement read "4 days in 3.5 s". The rate checks now switch auto-pause off in Settings (restored afterwards), dismiss open cards and report whether the game was paused in the failure message; the speed-5 check still runs with auto-pause on. No change to the clock loop was needed.
- E2E now has 23 checks per theme (start-screen hub check added).
- Caveats: derived hub routes are single-origin from the hub (no inter-hub network); LGA, DCA, STN, MDW and OAK get three routes; AGP has one marginal route; hub choice is cosmetic apart from the routes and fleet (no hub-specific costs or slots in the sim); `playtest.mjs` opens 7 routes with 8 aircraft, so later routes starve the earlier ones (scheduler priority), which is the player's over-extension, not a bug. Frequency defaults in unprofitable markets (LHR-CDG, ANC-FAI) are still 1 a week because every option loses money in the model (rail/rivals).

## lane/globe-data (whole-globe airport set; branched from lane/integration-policy)
- packages/data now has 1,006 airports (498 US/Europe + 508 new): Canada 25, Mexico 28, Central America + Caribbean 39 (92 N. America incl. Canada/Mexico with PR/VI), South America 73, Africa 55, Middle East + Turkey + Caucasus + Central Asia 45, South/East/Southeast Asia 191, Oceania + Pacific 53. Hawaii and Alaska unchanged. Lists: `scripts/world_airports_{amer,afme,asoc}.tsv`; generator extended (country GDP/tourism tables, `COUNTRY_LAND`, island map). Existing 498 rows regenerate byte-identically.
- Sourced from OurAirports (fetched 2026-11-06): id, lat, lon, runwayM, name, country. ESTIMATED/RECALLED and flagged in SOURCES.md "Globe expansion": pax (selection only), metroPopulation, gdpPerCapita, tourismIndex, slotsPerHour. Nothing in contracts or terminals.ts touched.
- geo.ts: `isOverwaterRoute` treats land-joined blocks as one (`LAND_CONNECTED`: North America; Europe-Asia-Africa); `isLandPair` unchanged. 14 metro groups added (Tokyo, Osaka, Seoul, Shanghai, Istanbul, Sao Paulo, ...).
- Tests: data 82 (new "globe expansion" block: unique ids and coordinates, country/region/landmass/runway on every row, continent counts, island overwater rules, long-haul feasibility), sim 316, app 156; typecheck and build green. Three older tests changed because the Canadian airports now serve as ETOPS alternates: ANC-BIS E175 is no longer an overwater example (app tests use SYD-AKL), the sim fuzz accepts `overwater_limit`/`airport_closed`, data ETOPS test now expects E175 JNU-MSP to be allowed.
- Perf: 1,006 airports cost 4.5 ms per sim day in `qa/perf.test.ts` (printed as PERF; limit 40); soak `--games 4 --det 1`: 0 violations, cash identity exact, replay byte-identical, 17 s per 10-year game.
- Caveats for other lanes: sim `isEurope = country !== "US"` (world/regions.ts) so every new airport gets European fees, fuel, labour tier and fare level; `RAIL_QUALITY_BY_COUNTRY`, `ETS_COUNTRIES`, rivals scopes, `REG_PREFIX` and hub list have no entries for the new countries (defaults used); `surfaceAlternative` sees no road/rail across borders (isLandPair unchanged); app `geoNames.ts` `continentOf` returns "Other" and raw ISO codes for countries it does not list (picker chips), map `land.json` is world-atlas 50m so coastlines exist but LOD/presets are untuned for Asia/Africa/South America (no preset); no closure/opening calendar for new airports (e.g. new Istanbul, Daxing); recalled pax/GDP tables are low-confidence for small countries.

## lane/save-safe (B01 follow-up)
- B01 validation (validateSimState, validateExtras, loadGame validate-trial-swap with rollback) already existed from lane/qa-save; this lane adds app-level tests only (saves.test.ts): corrupt JSON, empty, truncated, wrong version (future and string), wrong format tag, missing state/world, null and NaN/Infinity cash, negative day. Each rejects with a message and leaves the running game byte-identical and steppable. No source, contracts or sim changes.
## lane/hub-board (T15 hub board, read-only)
- Hub board view (toolbar, palette "Go to Hub board", Alt+0 as the tenth view; `viewKey`/`viewIndexForKey` in shell/views.ts). Hub select (home first). Left: departures/arrivals board (route, type, freq/wk with scheduled vs requested, load factor, connecting share, weekly profit). Right: block hours used/available/free per type with bars. Header: routes, weekly profit, connecting pax/wk and share.
- Built from `reports`, `routes`, `fleet` and sim `typeBlockHours`; no sim or contracts changes. Pure helpers `packages/app/src/hubboard/hubBoard.ts` (tested). Routes without a report show "n/a".
- Unavailable / caveats: no per-flight times or delays (sim has no timetable); `hubBlockHours` counts routes by origin only, so arrivals use the origin hub's pool; connecting share is passengers carried on that route (`RouteReport.connecting`), not a per-market split. Playwright e2e not run.

## lane/hubs-ui (Hubs and Fare policy panels, app only)
- Toolbar order is now Fleet, Hubs, Fare policy, Planner...; palette "Go to Hubs" / "Go to Fare policy". Shortcuts: digits are used up (Alt+1..9, 0 = Hub board), so Hubs = Alt+- and Fare policy = Alt+= (`VIEWS` entries now carry an explicit `key`/`code`; `viewForKey`, `viewShortcut` in shell/views.ts, tested; old digit shortcuts unchanged). Toolbar is tighter below 800 px height so all 12 buttons fit at 1280x720.
- Hubs (views/HubsView.tsx, hubs/hubs.ts): home hub as a header note, then a card per other hub from `playerHubs(sim)`: slots you / all airlines / available with a bar (`hubCongestion`), terminal table (fee tier, source or "Estimate" for sources starting "estimate:", your slots, capacity, weekly fee or fee if moved), premium tag, a select to move (`setHubTerminal`) with the weekly fee difference and a Modal confirm. Airports without terminals show the single implicit terminal and no select. Empty and ?mock states are handled (mock has no `getSim`, panel explains and disables editing).
- Fare policy (views/FarePolicyView.tsx, farepolicy/policy.ts): list/create/edit/delete (`setFarePolicy`/`removeFarePolicy`, Modal confirm for delete), name, target 50-95% slider+field or Off, connection markdown 0-50% with explanatory hint, scope All / categories / hand-picked routes (checklist with search), live preview of every route's covering policies and effective target (route target > last matching policy), reorder with up/down (the sim has no reorder command: the changed tail is removed and re-added in order, `reorderPlan`).
- Integration fix: packages/data keeps terminals in their own table and nothing attached them to the sim's airports, so every airport had only "MAIN". realBridge.ts now builds `dataAirports` with `terminalsFor(id)` attached; this changes slot fees at big hubs (default terminal = first non-premium).
- e2e: new check "Hubs and Fare policy" in e2e/run.mjs (base an aircraft at SFO, palette, move terminal, Alt+=, create/reorder/delete policies, 1280x720 screenshots); `--only <text>` runs a single check. Passed in dark and light; other e2e checks not re-run. Screenshots in packages/app/screenshots/qa (git-ignored).
- Not done: no UI to add a hub at an airport without aircraft based there (a hub appears once an aircraft is based there or a terminal is chosen).
## lane/globe-app (fixes the lane/globe-data caveats; branched from lane/globe-data)
- Sim: `isEurope = country !== "US"` is gone. `regionGroupOf(country)` (world/regions.ts) puts all 178 data countries in us / northAmerica / europe / latinAmerica / middleEast / africa / southAsia / eastAsia / southeastAsia / oceania; each non-US/Europe group has fuel, airport-fee, handling, crew and fare-level tiers (`TIERS`, plus a few country fuel overrides). All values are labelled estimates with rationale in MODEL.md 12b. US and Europe use the old constants unchanged (tested to equality); `benchmarkFareFor` and so the app's default fares follow the tiers. Rivals and random start-ups stay US/Europe (`inScope` "EUROPE" = the Europe group), which restores the pre-globe rival behaviour that the 1,006-airport world had changed.
- App: `continentOf` / `countryName` cover every country (North America, South America, Europe, Africa, Asia, Oceania; Turkey, Caucasus and Central Asia count as Asia; Russia as Europe), so picker chips and `placeLabel` have no "Other" or raw codes. Camera presets added: Canada / Mexico (also Caribbean and Central America), South America, Africa, Middle East, Asia, Oceania; `presetForAirport` picks them for a home hub. `pickHubs` keeps the 4 biggest airports of every continent (cap 24 -> 32 hubs for the 1,006 set; identical result for sets of 60 or fewer), so far-zoom corridors always have a cluster centre per continent; a US/Europe network still draws only US/Europe corridors (tested). LOD tested on all 1,006 airports in every preset (budget, time, largest airport always drawn). The preset row wraps.
- Start screen: home airport list is `hubCandidates(airports, 150)` grouped by continent (SIN, GRU, DXB, SYD, JNB, HND, DEL, MEX, YYZ... included; `save/startHubs.ts`). `hubCandidates` now drops runways under 2,000 m (Congonhas), and `deriveHubRoutes` accepts the least-losing feasible routes as a last resort so JNB, GIG, BSB and DMK start with three routes (all 150 candidates checked: at least three, each passes the open-route command). Registration prefixes added for 30 more countries.
- Soak (`pnpm --filter @arg/sim soak --hub SIN ...`, new `--hub` flag): SIN 4 games x 5 years, 0 violations, cash identity exact, replay identical; GRU, DXB, SYD 4 games x 10 years each: 0 violations, cash identity exact, replays byte-identical.
- Rival data MISSING for non-US/non-European regions: no sourced airline list, fleets or route networks for Asia, Middle East, Africa, Latin America or Oceania, so none was invented. A hub there plays against the existing 13 US/European carriers only (they do not enter that region) and no local rivals; the rivals view is correspondingly empty there. A later lane needs sourced carriers (RIVALS.md "World field") per region.
- Caveats left: demand still uses the Europe income reference (`europeIncomeRefUsd`) for every non-US pair, ground/rail alternatives and `groundKm` are US/Europe-only (no road or rail across new borders), no seasonality tags outside US/Europe, no closure/opening calendar for new airports, Europe camera preset is unchanged (Canaries and northern Scandinavia fall outside it), Pacific islands east of the date line (Samoa, Tonga, Cook Islands) fall outside the Oceania preset. Playwright e2e and screenshots not run.

## Backlog from Mark (Nov 6, not started)
- Bug: map is gray outside US and Europe (leftover from when the world was only partly available).
- Hubs: only the starting airport is free; unlocking a hub costs money (about $50M proposed). Aircraft can only be assigned to hub airports. At order time, pick the delivery hub (new aircraft currently all land at LAX). Multiselect for aircraft being redesigned.
- Retire the planning panel (disable; code may stay).
- Start year optional, 1965 to present. Endless play after the present day with current aircraft; add prior types (707, DC-9, and others) for earlier starts.
- Remove the routes panel on the right of the map screen (the openable routes panel stays).
- Map: globe/flat toggle (low priority).
- Airport maps for hubs (simple, matching style). Terminal selection for the starting hub is broken.
- Route and cabin load factor reporting: overall LF, LF by cabin (empty business should be visible), percent of passengers connecting.
- Remove the auto-zoom region selector at the top of the map.
- Orders and aircraft-order pages: make the All > Airbus > A350 breadcrumb card-based, not hyperlink-style.
- Seat maps: two-deck aircraft (747, A380) show both decks in the cabin designer.
- Hub board: the airport dropdown shows all airports; should show only owned hubs. %connecting reads 0 everywhere. Check whether this is faulty logic or faulty reporting (10% connecting-fare markdown in effect).
- Economy: order options for lease (down payment, higher operating cost at delivery) or purchase (20% down, 80% at delivery).
- Aircraft lifecycle: hard cap at 30 years. Price rises considerably 15 years after out of production (parts shortage). Passenger-experience penalty.
- Passenger experience: cabin config and service quality drive fares (e.g., 1-2-1 business with superior service commands a higher fare than 2-2-2 with weaker service).

## lane/map-views (Backlog from Mark: map, hubs, cabin)
- Hubs: the home hub now has a card on the Hubs panel (listed first, marked "home") with its own terminal choice. The bug was in the panel, not the sim: `HubsView` dropped the home hub, so the starting hub's terminals could not be selected. `hubCardIds` in `hubs/hubs.ts` orders the cards.
- Airport schematic on each hub card (`hubs/AirportSchematic.tsx`): longest runway from `runwayM` (bar to a fixed 4,500 m display scale) and the terminals as a list, current terminal highlighted, staged move target dashed. Terminals are not placed on a map because the data has no terminal geometry. Light and dark via CSS variables.
- Skipped, globe/flat toggle: MapLibre GL 4.7.1 (the version the app pins) has no globe projection; the globe branch is not in this version. Toggle not added.
- Skipped, two-deck seat maps: the sim treats the 747 as one equivalent cabin length with the upper deck counted as extra length (`sim/src/cabin/geometry.ts`), and `packages/data` has no deck field. There is also no A380 in the data. A real two-deck view needs a deck field in data and per-deck sections in the layout (sim and contracts changes), so it is left for a sim lane.
- e2e: the Hubs test asserted the home hub was absent from the table; it now asserts the home card and terminal selector exist, and scopes the SFO move checks to the SFO card.

## lane/ui-cleanup (backlog items from Mark, app only)
- Map land: `land.json` context countries were drawn in the muted gray `--map-land` and the cutoff `MIN_AREA.ctx` dropped small land (Singapore, Maldives, Barbados, Bermuda, Tonga, ...). Now all land uses the playable land style (`style.ts`, one fill, one coast glow, one border); `--map-land` removed from theme.css. `build-geo.mjs` ctx cutoff lowered to 1e-4 deg^2 and land.json rebuilt (280 features, was 251). Source unchanged (us-atlas, world-atlas 50m).
- Map screen: the right-side "Network" routes list is removed (shown only for a selected airport). Routes panel (openable) untouched. Camera preset bar removed from the map (presets still in the command palette). Map padding unchanged.
- Planner retired: `PLANNER_ENABLED = false` in shell/views.ts hides the toolbar entry, Alt+4, palette entry and page; PlannerView code kept.
- Hub board dropdown: options are `playerHubs(sim)` (home, aircraft hubs, terminal hubs; the same list as the Hubs view), no longer airports touched by two routes. `boardHubOptions` takes the hub list.
- %connecting: sim logic checked, not faulty. Default start (LAX, 2015, 10% connecting markdown) gives 1 to 7% connecting per route after 30 days to 2 years; the board's formula (2 x one-way / passengers) and summary match. Display rounded to whole percent, so 0.4% showed as 0%; connecting shares now show one decimal. An all-zero board was NOT reproduced; if it recurs, check a hub with a single route (no connecting market) and the report's `connecting` field.
- Aircraft picker: breadcrumb "All > Airbus > A350" is pill-style buttons (bordered, no underline); tile cards and Back behaviour unchanged.
- e2e: "Planner" removed from the view lists in run.mjs (it is no longer in the toolbar).

## lane/pax-cabin (passenger experience, cabin load, connecting share; from Mark's backlog)
- Service level per cabin (basic, standard, superior) is airline-wide: `WorldState.serviceLevels`, set with the sim command `setServiceLevel` and the selector at the top of the cabin designer. Default standard.
- Passenger experience (`sim/src/cabin/experience.ts`): comfort x service index x (1 - age penalty), against the type's default cabin (standard, new = neutral: multiplier 1, score 60). Premium fare multiplier bounded 0.85 to 1.25; economy stays 1 (the choice model prices off the economy fare). `ageServicePenalty` is a local equivalent (no other lane had added one): 0 up to 5 years, 1% a year beyond, capped at 15%. Service index 0.92 / 1.00 / 1.10 and these age figures are balance assumptions, not sourced data.
- The multiplier moves the premium fare; the fill penalty for pricing above the going multiple now measures against the experience-supported multiple, so a superior cabin is not penalised for its own premium.
- Reports: `RouteEvaluation.cabinLoads` (seats and passengers per cabin, merged across fleet groups), `loadByCabin` (empty cabins show 0%, cabins not flown show no load), `connectingShare` (2 x one-way through pax / all pax), `RouteReport.experience`. Inspector "Passengers" section and a "By cabin" column on the hub board read these.
- Connecting share: the sim figure was not zero in the starting network (2 to 8% of route passengers in a 30-day probe). The hub board now uses the same sim function as the inspector. Through passengers are spread over cabins by empty seats (their own cabin mix is not modelled).
- Not done: planner and rival projections outside the route model still use standard service where no airline context is passed; the market snapshot's connectingShare (rival one-stops) is unchanged; experience is not yet in the route list or the fleet view.

## lane/econ-fleet (aircraft economics, sim + order UI)
- Financing: `orderAircraft` takes `financing: "purchase" | "lease"` (default purchase), stored on the order and aircraft. Purchase: 20% of net price at order, 80% at delivery, no lease-equivalent charge afterwards. Lease: 10% of list price down at order, lease-equivalent from delivery plus a 15% uplift on `overheadPerAircraftPerDay`. Starting fleet and offer/legacy orders keep the old deposit-credit and lease-equivalent behaviour. Orders page shows both as cards.
- Lifespan: aircraft retire at 30 simulated years (removed from fleet and their order lists, with a notice). Fleet view shows the retirement year.
- Obsolescence: 15 years after `endYear` the maintenance cost (route ledger and check costs) and the lease basis of that type rise 40%. Ordering is blocked after production end, so the price rise cannot reach new orders; it applies to existing leased aircraft. Types with `endYear` null are unaffected.
- Passenger penalty: `ageServicePenalty(aircraft, day, asOfDay)` exported from `fleet/lifecycle.ts`; not wired into fares.
- Not modelled: depreciation or resale of purchased aircraft, offer orders keep the old 15% deposit, cash may go negative on a delivery balance.

## Aircraft catalogue expansion (lane/aircraft-*, merged)
- Catalogue grown from 30 to about 120 types, 1958 onward: Boeing 707/720/717/727/737-100..-600/747/757/767/777 variants, Douglas DC-8/DC-9/DC-10/MD-80/MD-90/MD-11, L-1011, Convair, BAC One-Eleven, Trident, Caravelle, F28/F100, BAe 146, Concorde, Airbus A300 (B2, B4, -600, -600R), A310, A318, A330-800, A340, A380. Each has a source note in packages/data/SOURCES.md; fuel burn, runway, cabin geometry, many prices and end years are flagged ESTIMATE/DERIVED.
- Data now carries `aircraftFamilyById` and `aircraftVisualById`; the ordering picker derives manufacturers and families from data (manufacturer tiles at left, family tabs on top, variant tiles with white-tail side views).
- Not added (no usable source or no model support): VC10/Super VC10 (no four-rear-engine layout), Comet 4, A300B1, freighters (no cargo model), 707-138/-220, DC-9-20, some One-Eleven and Caravelle variants.
- Earliest start year is the 1965 policy floor (first fleet year is now 1958). Pre-2015 fuel and demand are still not historically calibrated; rival fleet type lists and 1960s airports are unchanged and need a review.
- Gate: typecheck, test (data 83, sim 462, app 257), build, e2e 52/52.
