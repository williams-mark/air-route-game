# Deep dive features #31–37: what shipped and what is scoped

Written Dec 2026 for the owner. The deep dive on 8d01b88 listed seven features (#31–37). This round built the three that are cheap and
self-contained. The other four are product work, each needing a design pass first. Each is scoped below with a recommended first slice.

## Shipped this round

| # | Feature | What was built |
|---|---------|----------------|
| 37 | Short scenarios | Three new 1–3 year starts. *Island network*: HNL 2015, easy, 2 years. *High country*: DEN 2017, medium, 2 years. *The turnaround*: MEX 2013, medium, 3 years. Cards now show the campaign length, and the grid fits ten cards at 1280×720. |
| 33 | Sustained-routes goal | Each route report counts its weeks of profit in a row (`profitWeeks`, checked weekly, reset by a losing week). A new goal kind, `sustainedRoutes`, needs N routes at W weeks or more at the end. The goal panel shows how many have reached it, the closest streak, and the routes that are losing. Acquired routes wait their 12 weeks, as in the route-count goals. |
| 32 (part) | Expiry notices | Takeover commitments now say when they will end: a warning 14 days ahead, then a notice on the day. A decision card that lapses unanswered says so in the feed. Before, it vanished from the dock. Offers already warn before they expire. |

**How the goal targets were set.** They come from a passive run of each start. The four starting routes all hold a 12-week streak, so the
sustained goals ask for growth: 8 routes at HNL and 7 at DEN. Mexico City loses money in its first two years, so a passive player misses
*The turnaround*. Whether 8 and 7 are the right numbers needs a playtest. They are first guesses, not tuned figures.

## Scoped, not built

### #31 Network planning session (PARTLY: the MVP comparison exists)
**Missing:** a queue of staged changes, a before/after sheet, staging against deliveries, and explicit approval to displace.

**Recommended first slice:** a "staged changes" list in the route creator.
- Each Apply adds a change to the list instead of committing it at once.
- One sheet shows weekly profit before and after for the whole list, using the live preview the creator already uses.
- Displacement must be approved per line.

Staging against delivery dates comes second, because it needs schedule-by-date in the preview.

**Cost:** about two days with tests. **Risk:** the preview runs once per staged change; measure it before promising more than a handful of changes.

### #32 Operating inbox (the rest of it)
**Missing:** an opt-in pause for chosen notice kinds, and a link from a notice to the screen it concerns.

**Recommended first slice:** both of these:
- A Settings toggle, "Pause when a decision card arrives", off by default. The owner removed automatic pauses, so it must stay opt-in.
- Clickable notices for kinds with an obvious target: an under-supplied route opens the route, a delivery opens Fleet, a commitment opens the integration panel.

**Cost:** about one day. **Open question for the owner:** should the toggle also cover distress and campaign-end, which already pause?

### #34 Fleet succession and delivery calendar (NOT RESOLVED)
**Recommended first slice:** a read-only calendar on Fleet, with no new mechanics. It shows:
- aircraft reaching the age limit in the next 3 years, by quarter;
- deliveries due;
- the block hours each retirement takes out of the network.

**Cost:** about one day. The retirement rule already exists (`LIFECYCLE_PARAMS.maxAgeYears`).

### #35 Expansion shortlist and connection planner (NOT RESOLVED)
**Recommended first slice:** a "best next routes" list from each hub.
- Score every unflown destination in range with the creator's live preview at a default frequency, and show the top 10.
- **Cost:** one live preview per candidate (dozens per hub), so it must run deferred and cached, like the integration forecast.
- The connection planner (flows over the hub) comes later. It needs a view of connecting demand that the UI does not have yet.

### #36 Commercial strategies and a 90-day monitor (NOT RESOLVED)
This needs a design decision before any code: what a "strategy" is (a fare policy, a capacity stance, a service tier?) and what baseline it is
measured against. **Recommendation:** start with the monitor alone.
- Any route change records a baseline: the last 4 weeks of profit, load and share.
- For 90 days the route inspector shows actual results against that baseline.

The strategies can come later, as presets that write the same changes.

**Recommended order if the owner wants more:** #32 rest, then #34, #35, #36 monitor, #31. That order puts the cheapest and most visible
items first.
