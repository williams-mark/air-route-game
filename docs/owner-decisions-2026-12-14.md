# Owner decisions, 14 Dec 2026

There are five open calls. Each has the evidence, the options and my recommendation. None of them is changed in code. The first four are the ones the owner kept back. The fifth came out of the HND investigation.

## 1. Loyalty balance: "None" wins every window (loyalty report #15)

**Evidence.** The probe ran with cards off on the same seed.

| Start | Window | Miles vs None | Elite vs Miles |
|---|---|---|---|
| LAX 2015, 4 routes, 8 aircraft | 30 days | −$361K | −$235K |
| LAX 2015 | 180 days | −$2.24M | −$1.46M |
| LHR 2018 | 30 days | −$400K | −$261K |
| LHR 2018 | 180 days | −$2.70M | −$1.77M |

- At LAX, the passengers gained were +125 and +94 a week on about 24,000.
- The programme charges a fixed $6K a day (Miles) or $10K a day (Elite), plus its variable costs.
- The lift is scaled by network strength, which is routes over a reference and never below 0.3 (`amenities/params.ts:44-66`). A small network pays the full fixed cost for a third of the effect.

**Options.**
- **A.** Scale the fixed cost with the network, per route or per aircraft, so a programme costs little until there is something for members to fly.
- **B.** Raise the demand lift, especially on high-frequency business routes.
- **C.** Accept that None is right for small airlines, and say so on the card.

**Recommendation: A, with one aim written down first.** Miles should pay back at about 15 routes and Elite at about 30. That makes loyalty a growth decision rather than a trap or a free win. Then rerun the probe at a 4-route, a 15-route and a 40-route network. B alone would make loyalty dominant for big networks and still a loss for small ones.

## 2. Economy service level does nothing; Business "superior" costs nothing (d296682 #7)

**Evidence.**
- At HND (seed 411, 30 days), Economy basic, standard and superior gave identical passengers (3,090), revenue ($1,233,612) and profit ($190,806). Only the comfort score moved (52, 57, 62).
- Business superior adds about 10% to the J fare, while passenger services stayed at $28,810 at every level.
- The UI now says "comfort score only", so it is honest but pointless.

**Options.**
- **A.** Give every level a cost per passenger. Give Economy a small demand effect on long-haul. Make Business superior cost enough that it pays only on premium-heavy routes.
- **B.** Remove Economy from the selector, and give Business superior a cost.
- **C.** Leave it as disclosed.

**Recommendation: A.** It turns a dead control into a real fare-versus-cost choice. The costs per passenger are game parameters, so they would be labelled as design choices, like the 15.5% indirect share, not presented as data. B is the fallback if the effect can't be made legible on the route inspector.

## 3. Hard is not hard (d296682 #15)

**Evidence.**
- Hard means $90M cash instead of $150M, 65 rival airlines instead of 50, a 6-week decision cycle, 3 entries per decision, full coverage of the starting markets, and rivals 3 points cheaper on overhead (`rivals/config.ts:316-320`).
- STATUS's probe still has fare-and-load-policy play on Hard at HND reaching $174M–$442M, against $41M–$80M for passive play.
- The exploit is that rivals do not re-enter markets the player overprices or abandons.

**Options.**
- **A.** Rival re-entry into high-yield markets that the player overprices or leaves, on every difficulty, faster and more often on Hard.
- **B.** Tighter Hard numbers only: less cash and a lower fare ceiling.
- **C.** Hard-only rules, such as slot limits or a lower fare cap.

**Recommendation: A.** It closes the exploit at its cause instead of taxing everyone. Set the success test first: on Hard, policy play should beat passive by at most about 2x over two years across three seeds. B makes Hard punishing without making it harder to outthink.

## 4. The grade reads only equity (d296682 #20)

**Evidence.**
- The grade is equity divided by starting cash: A at 3x, B at 2x, C at 1x (`campaign/campaign.ts:1-12, 79-97`).
- A lean five-route airline can earn an A.
- Scenarios already judge their own goal (met or missed) on the review card.
- Game menu > Goal and standing now shows rank and progress during the run.

**Options.**
- **A.** Keep equity as the grade, and add a separate scale line to the review: fleet and route rank in the field.
- **B.** Blend equity and scale into one letter.
- **C.** In scenarios, let the goal set the grade.

**Recommendation: A.** Equity is the honest owner's measure and is hard to game. A lean, profitable airline deserving an A is a legitimate result. A blended letter invites padding the network with losing routes, the exact trade-off the new goal panel exposes. Scenarios keep their won/lost verdict beside the grade.

## 5. Starts away from LAX lose money from week one (found today)

**Evidence.**
- A default New game start (2015, any hub) keeps the same 8 aircraft and the same fixed company costs, about $1.39M a week. Scenario starts differ (HNL 2015 easy has 7 aircraft, MEX 2013 has 4).
- In the world field every start also pays 15.5% of revenue as indirect cost.
- LAX's hand-tuned network earns $2.23M a week before those costs. The network `deriveHubRoutes` picks for HND earns $1.09M.
- So the first week is +$44K at LAX and −$915K at HND.
- Across all 150 start hubs at seed 2015, 148 lose money in week one (median −$791K). Only LAX and HNL do not.
- The 22 Nov passive-start calibration was only ever run at LAX.
- One defect is real: the picker prices routes on a sim with no rivals. Fixing that alone raised HND's route profit to $1.41M but made the median hub worse (−$842K), so I reverted it.

**Options.**
- **A.** Accept a harder start away from LAX, and say so in New game with the expected first month.
- **B.** Calibrate derived starts to LAX's passive margin: more routes or frequency until the fleet's hours are earning, or a smaller fleet where the markets can't support 8 aircraft. Add a passive-start test over a sample of about 8 hubs.
- **C.** Give each hub a cash allowance that offsets its shortfall.

**Recommendation: B.** The hub picker is a headline feature. A start that bleeds from day one at 148 of 150 hubs reads as a bug to a beta tester, whatever the cause. C hides the problem in the balance sheet. A is acceptable only as a stop-gap label while B is built.
