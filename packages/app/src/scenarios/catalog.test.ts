import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { DIFFICULTY, hubCandidates, runDays, startingScenario, startYearError } from "@arg/sim";
import type { CampaignReview } from "@arg/sim";
import { AIRCRAFT_DRAWINGS } from "../aircraft/images";
import { START_HUB_COUNT } from "../save/startHubs";
import { goalMet, goalText, SCENARIOS } from "./catalog";

describe("scenario catalog", () => {
  const hubs = new Set(hubCandidates(airports, START_HUB_COUNT).map((h) => h.id));
  for (const s of SCENARIOS) {
    it(`${s.id}: a start the new-game screen accepts, with a picture of an aircraft flying that year`, () => {
      expect(hubs.has(s.hub), s.hub).toBe(true);
      expect(startYearError(s.year, 2026, aircraftTypes)).toBeNull();
      expect(AIRCRAFT_DRAWINGS.has(s.picture)).toBe(true);
      expect(aircraftTypes.find((t) => t.id === s.picture)!.introYear).toBeLessThanOrEqual(s.year);
      expect(goalText(s.goal).length).toBeGreaterThan(0);
      const sim = startingScenario(airports, aircraftTypes, s.seed, { hub: s.hub, startYear: s.year, presentYear: 2026, campaignYears: s.campaignYears, difficulty: s.difficulty, rivalField: "world", pandemic: s.pandemic });
      expect(sim.world.routes.length).toBeGreaterThanOrEqual(3);
      expect(sim.world.cash).toBe(DIFFICULTY[s.difficulty].startingCashUsd);
      runDays(sim, 7);
    }, 60_000);
  }
  it("the takeover scenario gets a real bid about three months in", () => {
    const s = SCENARIOS.find((x) => x.takeoverBidDays !== undefined)!;
    const sim = startingScenario(airports, aircraftTypes, s.seed, { hub: s.hub, startYear: s.year, presentYear: 2026, campaignYears: s.campaignYears, difficulty: s.difficulty, rivalField: "world", takeoverBidDays: s.takeoverBidDays });
    const after = runDays(sim, s.takeoverBidDays! + 3);
    expect(after.deals?.active).toMatchObject({ direction: "inbound", status: "offered" });
  }, 120_000);
  it("ids are unique", () => expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(SCENARIOS.length));
  it("each scenario has its own fictional airline name, short enough for the top bar, unlike any rival's", () => {
    expect(new Set(SCENARIOS.map((s) => s.airline)).size).toBe(SCENARIOS.length);
    for (const s of SCENARIOS) {
      expect(s.airline.length).toBeGreaterThan(3);
      expect(s.airline.length).toBeLessThanOrEqual(40);
      const sim = startingScenario(airports, aircraftTypes, s.seed, { hub: s.hub, startYear: s.year, presentYear: 2026, difficulty: s.difficulty, rivalField: "world" });
      const rivals = (sim.rivals?.airlines ?? []).map((a) => a.name.toLowerCase());
      expect(rivals).not.toContain(s.airline.toLowerCase());
    }
  }, 120_000);
});

describe("goalMet", () => {
  const review = (p: Partial<CampaignReview>): CampaignReview => ({ profitByYear: [], finalCashUsd: 0, rivals: null, ...p } as CampaignReview);
  it("profitable years counts the last N years only", () => {
    const r = review({ profitByYear: [{ year: 1, profitUsd: -5 }, { year: 2, profitUsd: 3 }, { year: 3, profitUsd: 4 }] });
    expect(goalMet({ kind: "profitableYears", years: 2 }, r, 1)).toBe(true);
    expect(goalMet({ kind: "profitableYears", years: 3 }, r, 1)).toBe(false);
    expect(goalMet({ kind: "profitableYears", years: 4 }, r, 1)).toBe(false);
  });
  it("ranks need the rival comparison; cash is a multiple of the start", () => {
    expect(goalMet({ kind: "fleetRank", rank: 1 }, review({}), 1)).toBe(false);
    expect(goalMet({ kind: "fleetRank", rank: 3 }, review({ rivals: { fleetRank: 3, routeRank: 9 } as CampaignReview["rivals"] }), 1)).toBe(true);
    expect(goalMet({ kind: "routeRank", rank: 1 }, review({ rivals: { fleetRank: 3, routeRank: 2 } as CampaignReview["rivals"] }), 1)).toBe(false);
    expect(goalMet({ kind: "cashMultiple", multiple: 2 }, review({ finalCashUsd: 200 }), 100)).toBe(true);
    expect(goalMet({ kind: "cashMultiple", multiple: 2 }, review({ finalCashUsd: 199 }), 100)).toBe(false);
  });
  it("sustained routes needs that many routes at or past the streak", () => {
    const g = { kind: "sustainedRoutes", routes: 2, weeks: 12 } as const;
    expect(goalMet(g, review({ routeProfitWeeks: [30, 12, 11] }), 1)).toBe(true);
    expect(goalMet(g, review({ routeProfitWeeks: [30, 11] }), 1)).toBe(false);
    expect(goalMet(g, review({}), 1)).toBe(false);
  });
  it("short scenarios run one to three years", () => {
    expect(SCENARIOS.filter((s) => s.campaignYears <= 3).length).toBeGreaterThanOrEqual(3);
  });
});
