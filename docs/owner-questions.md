# Questions for the owner (running log)

Started 20 Dec 2026 (session claude/inspiring-dirac-q8tv8h). The owner asked not to be prompted mid-session, so each item records the
judgement call made in the meantime. Answer any of them and the next session will act on it.

| # | Question | What I did for now |
|---|---|---|
| 1 | Which time zone is "4AM" in? | Scheduled the check-in for 4:00 AM America/Los_Angeles (12:00 UTC, 20 Dec), because your GitHub merges are stamped -0800. |
| 2 | This work builds on open PR #34 (Model Airport look, light only), which is not merged. Should PR #34 merge first, or should this branch replace it? | Branched from PR #34's head (84134b3), so merging this branch also brings in #34. |
| 3 | "Equivalent starting conditions" for rivals: same cash, same route count, at most the same fleet size. Should rivals also own their aircraft as you do? (They lease today; you own 8 aircraft worth tens of millions.) | Kept rival leasing. Cash, route count and fleet cap match yours. |
| 4 | With equal starts, no rival is big enough to bid for you in the first year (they can't pay a premium on $150M). Takeover bids now arrive from about year 2. Is that OK, or should early bids stay possible? | Accepted as a consequence of fairness. |
| 5 | Archetypes (legacy, low-cost, regional) still differ in strategy and costs. Should every rival be the same kind of airline as you? | Kept the mix: equal start, different playbooks. |
| 6 | Profits in the first hour look easy (one round-1 tester made +$300K a week on LAX–SEA). Is that the fun you want early, or should early routes be thinner? | Left the economics alone; logged as backlog item 11 for a sourced check. |
| 7 | The sim keeps the old "classic" rival field (13 big rivals) as its API default; the game no longer uses it. Can it be deleted? | The app always asks for the equal-start world field; backlog item 9 tracks removing or capping classic. |
| 8 | Rivals now start exactly as you do (same cash, routes and fleet size; checked on day 0). But your starting network is handed to you and loses money, while rivals choose their own routes and grow fast. Should your starter routes be picked as well as theirs, or should you choose them at setup? | Logged as priority backlog item 29; no change yet, because it is a balance call. |
