# Design note: amenity policies, a cooler clock, and a Scenarios page

Status: proposal, 12 Dec 2026. Owner review before any build beyond the first prototype.

## 1. In-flight amenities as corporate policy

**Today.** Each cabin class has a service level (basic, standard, superior). It multiplies seat comfort into an experience score, moves premium fares by up to 25% either way, and changes service cost (`sim/src/cabin/experience.ts`). Economy service only changes the comfort score; the economy fare anchors the market.

**Proposal.** Replace the bare service level with an *amenity policy* that the airline sets once and can override per fleet type. Four levers:

| Lever | Choices | Effect in the sim | Cost |
|---|---|---|---|
| Catering | Buy on board / Meal / Premium meal | Experience by class, as today's service levels | per passenger |
| Entertainment (IFE) | None / Streamed to devices / Seatback screens | Experience on flights over 3 h; screens add weight | screens are a one-off retrofit per aircraft, with downtime |
| Wi-Fi | None / Paid / Free | Business segment experience; paid Wi-Fi earns ancillary revenue | equipment per aircraft, data per flight |
| Lounges | None / At hubs / At every base | Business segment choice at the airport, not per flight | rent per airport |

Why policy and not per route: real airlines set these company-wide, and one decision with visible consequences fits the four-to-five-sentence rule better than a per-route grid. Per-type overrides cover the real exception: no screens on regional jets.

Rules: retrofits take aircraft out of service for days (a reason to plan, see section 2); the era gates what exists (no seatback IFE before about 1988, no in-flight Wi-Fi before 2008). Sourced dates are needed before this ships. All effect sizes are game-balance assumptions and must be labelled as such, as `EXPERIENCE_PARAMS` already is.

**Build order.** (a) A contracts-only PR adding an `AmenityPolicy` type. (b) Sim: map the policy onto the existing experience model, catering first, so today's service levels become the catering lever. (c) A policy page in the departure-hall look: four tiles, each with a picture and one line. (d) IFE and Wi-Fi with retrofit downtime. (e) Lounges.

## 2. Cooling the clock

The game accelerates because money compounds and nothing asks for a pause: once routes are profitable, five-times speed is the dominant way to play, and decisions arrive in bursts. Options, best first:

1. **Planning horizons that take real time (recommended first).** Orders already have lead times. Add *retrofits* (section 1), *route launches* (a new route sells tickets from day one but carries a ramp-up: demand grows over about 8 weeks) and *crew hiring* lead time for a new base. Waiting then has texture: there is always something maturing to watch.
2. **Auto-slow on events.** When something needs a decision, the clock drops to normal speed instead of stopping. *Conflicts with an earlier owner request:* deliveries and decision cards must not slow or pause the clock (realBridge.test.ts). Not built; listed only in case that view has changed.
3. **The quiet week digest.** At the end of each week, a one-card summary (the first-week briefing, every week, behind a setting): best and worst route, one suggestion. It gives slow weeks a reason to exist.
4. **Seasonality you can feel.** Demand already swings seasonally. Surface it: a winter-schedule decision every October (cut frequencies or hold), with the cost of holding visible. A natural rhythm of two decisions a year.
5. **Soft caps on growth.** Airport slots, crew and maintenance capacity per base growing slowly with investment. Fast growth needs patience rather than only cash.

Not recommended: raising costs or difficulty to slow growth. That makes the game harder, not calmer.

**Recommended first build:** route ramp-up (option 1): a new route's demand grows over about 8 weeks. It is the change most likely to make waiting interesting, and it penalises reckless expansion without raising difficulty. It changes the economy's calibration (new routes earn less at first), so it waits for an owner yes. Starting routes would be exempt. The weekly digest (option 3) is the cheap app-only follow-up.

## 3. A Scenarios page, including historical airlines

**Page.** A new top-level page in the departure hall: scenario cards with a picture, a year, a one-line brief, a goal and a difficulty. Starting a scenario uses the existing new-game path (`startingScenario` already takes a start year from 1965, a hub, a starting fleet, a campaign length and a difficulty). A goal is checked at the campaign review: for example "Profitable for 3 straight years by 1985" or "Fly 10 transatlantic routes".

**First scenarios (no new data needed):** era starts the sim already supports: a 1970s widebody start at a big hub, a 2020 pandemic recovery, a low-cost start at a secondary airport.

**Historical airlines (owner idea: keep Pan Am alive after deregulation).** Strong premise, two conditions:

- *Data:* the repo rule is "never invent figures". A Pan Am 1979 start needs its fleet, routes, hubs and finances from sources, with a source note, like every airport and aircraft. That research is a lane of its own; this session cannot reach the usual sources through the network allowlist.
- *Names:* real airline names and liveries are trademarks (Pan Am's brand is still held and licensed). For a game that may ship on Steam, the safe pattern is history-inspired scenarios with fictional names: "A transatlantic flag carrier, 1979: deregulation is coming". Use real names only after a decision, ideally with advice. The scenario mechanics are the same either way.

**Build order.** (a) Scenarios page with the era starts above and goal checks at the review. (b) Owner decision on names. (c) Sourced data lane for the first historical scenario.

## Open questions for the owner
1. Amenities: four levers as above, or start with catering plus Wi-Fi only?
2. Clock: build route ramp-up first? Has the earlier "never slow the clock for deliveries" view changed?
3. Historical scenarios: fictional names on real history, or real names?

## Owner answers (12 Dec 2026) and what was built
1. Amenities: all of them, plus loyalty and co-brand cards. Built as a Service & loyalty page (Alt+[):
   - Catering is the existing per-cabin service level (moved into a shared control, also on the Cabin page).
   - Entertainment (none, streaming, seatback) and Wi-Fi (none, paid, free) are retrofitted 3 aircraft a week; cost and quality scale with the fitted share. Paid and free Wi-Fi share the hardware.
   - Lounges open at hub airports only. Their value grows with the route's premium-seat share.
   - Loyalty (none, miles, miles + elite tiers) adds quality everywhere and more on routes touching a hub, scaled by network size. It costs a fixed amount a day plus a share of ticket revenue.
   - Co-brand cards (classic, premium, business) are deals with fictional banks: three seeded offers a year per product, trading a signing payment against the fee per cardholder. Cardholders grow toward a market sized from the airline's travellers, region (EU interchange cap from 2016) and tier. Deals run 5 years; cardholders stay if the deal is renewed. A deal needs a loyalty programme.
   - Era gates are sourced (params.ts): seatback 1988, Wi-Fi 2008, frequent-flyer 1981, co-brand cards 1987. Streaming 2011 and every cost and effect size are ESTIMATES.
   - Code: packages/sim/src/amenities (state in SimState.amenities, absent until first used, so old saves and tests are unchanged).
   - Not yet: rivals have no amenities (they sit at neutral quality); no per-route amenity override.
2. Clock: deliveries must not slow or pause the clock; speed 5 stays.
3. Scenarios: fictional airline names in realistic situations (scenarios/catalog.ts).
