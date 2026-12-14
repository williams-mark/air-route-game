import type { CampaignReview } from "@arg/sim";

/**
 * Scenarios (docs/design/policies-clock-scenarios.md, section 3). Each one is a start the sim already supports (year, hub,
 * difficulty, campaign length) plus a goal checked at the campaign review. No figures are invented here: the world, fleet and
 * rivals come from the sourced data and the normal starting scenario. Owner decision (Dec 2026): the player's airline in each
 * scenario has a fictional name, in a realistic situation for its place and year. Names were checked against well-known real
 * airlines; none is meant to stand for one.
 */
export type ScenarioGoal =
  | { kind: "profitableYears"; years: number } // the last N full years of the campaign all profitable
  | { kind: "fleetRank"; rank: number } // fleet among the largest N of the player and the active rivals
  | { kind: "routeRank"; rank: number }
  | { kind: "cashMultiple"; multiple: number } // final cash at least this multiple of the starting cash
  | { kind: "sustainedRoutes"; routes: number; weeks: number }; // at the end, this many routes each profitable this many weeks running

export interface Scenario {
  id: string;
  title: string;
  /** The player's airline: fictional, and plausible for the place and year. */
  airline: string;
  /** One or two short lines, shown under the cards. */
  brief: string;
  year: number;
  hub: string;
  difficulty: "easy" | "medium" | "hard";
  campaignYears: number;
  seed: number;
  /** Aircraft type whose side view illustrates the card; must be in service by `year`. */
  picture: string;
  goal: ScenarioGoal;
  /** Forces the scripted 2020-2023 pandemic demand shock on (it is otherwise on only for starts in 1990 or earlier). */
  pandemic?: boolean;
  /** A larger rival bids for the player this many days in (sim ScenarioOptions.takeoverBidDays). */
  takeoverBidDays?: number;
  /** Authored fuel supply shocks, days after the start (sim ScenarioOptions.fuelShocks). None of today's scenarios uses one. */
  fuelShocks?: ReadonlyArray<{ afterDays: number; size: number; phi?: number }>;
}

export const SCENARIOS: readonly Scenario[] = [
  { id: "jet-age", title: "The jumbo arrives", airline: "Hudson Atlantic Airways", brief: "New York, 1970. The 747 has just entered service. Hudson Atlantic, a small East Coast carrier, has won rights across the Atlantic.", year: 1970, hub: "JFK", difficulty: "medium", campaignYears: 15, seed: 1970, picture: "B747-100", goal: { kind: "fleetRank", rank: 3 } },
  { id: "deregulation", title: "Open skies", airline: "Lakefront Air", brief: "Chicago, 1979. Deregulation is law and Washington is letting go of route awards. Lakefront Air, a Midwest regional, can grow at last.", year: 1979, hub: "ORD", difficulty: "medium", campaignYears: 12, seed: 1979, picture: "B727-200ADV", goal: { kind: "routeRank", rank: 1 } },
  { id: "pacific", title: "Pacific gateway", airline: "Kanto Pacific Airways", brief: "Tokyo, 1988. Japan now lets more than one airline fly abroad. Kanto Pacific, a domestic carrier, buys long-range twins.", year: 1988, hub: "HND", difficulty: "medium", campaignYears: 15, seed: 1988, picture: "B767-300ER", goal: { kind: "profitableYears", years: 5 } },
  { id: "crossroads", title: "Desert crossroads", airline: "Dunes Air International", brief: "Dubai, 2005. The Gulf is building airports for the whole world. Dunes Air, a new carrier, wants to link every continent.", year: 2005, hub: "DXB", difficulty: "medium", campaignYears: 15, seed: 2005, picture: "B777-300ER", goal: { kind: "fleetRank", rank: 1 } },
  { id: "pandemic", title: "Through the storm", airline: "Albion Skyways", brief: "London, 2018. Albion Skyways is a mid-size Heathrow carrier, two years before a pandemic. Be standing and profitable after it.", year: 2018, hub: "LHR", difficulty: "hard", campaignYears: 8, seed: 2018, picture: "A350-900", goal: { kind: "profitableYears", years: 2 }, pandemic: true },
  { id: "takeover", title: "The bid", airline: "Bayline Air", brief: "San Francisco, 2016. Bayline Air is small and still finding its feet, and a larger rival is about to make an offer for it. Sell, hold out for more, or stay independent.", year: 2016, hub: "SFO", difficulty: "medium", campaignYears: 6, seed: 2016, picture: "A320", goal: { kind: "profitableYears", years: 3 }, takeoverBidDays: 95 },
  // Short starts (deep dive #37): one to three years, for a single sitting or two. Goals set against a passive run of the same
  // start (Dec 2026): the four starting routes all hold a 12-week streak, Mexico City loses money in its first two years.
  { id: "island-network", title: "Island network", airline: "Nene Air", brief: "Honolulu, 2015. Nene Air flies four routes, all of them paying. Grow to eight that make money week after week.", year: 2015, hub: "HNL", difficulty: "easy", campaignYears: 2, seed: 4215, picture: "B717-200", goal: { kind: "sustainedRoutes", routes: 8, weeks: 12 } },
  { id: "high-country", title: "High country", airline: "Highline Air", brief: "Denver, 2017. Highline Air has a young fleet and plenty of empty map to the west. Two years to show its routes can stand on their own.", year: 2017, hub: "DEN", difficulty: "medium", campaignYears: 2, seed: 4217, picture: "A320N", goal: { kind: "sustainedRoutes", routes: 7, weeks: 12 } },
  { id: "turnaround", title: "The turnaround", airline: "Altiplano Air", brief: "Mexico City, 2013. Altiplano Air is losing money, and the board gives you three years. End them with two profitable ones.", year: 2013, hub: "MEX", difficulty: "medium", campaignYears: 3, seed: 4213, picture: "A319", goal: { kind: "profitableYears", years: 2 } },
  { id: "upstart", title: "The upstart", airline: "Mojave Jet", brief: "Las Vegas, 2015. Mojave Jet is a start-up selling cheap seats to a city that never sleeps. Double the money.", year: 2015, hub: "LAS", difficulty: "easy", campaignYears: 10, seed: 2015, picture: "B737-800", goal: { kind: "cashMultiple", multiple: 2 } },
];

export const scenarioById = (id: string | null | undefined): Scenario | undefined => SCENARIOS.find((s) => s.id === id);

export function goalText(g: ScenarioGoal): string {
  switch (g.kind) {
    case "profitableYears": return g.years === 1 ? "A profitable final year." : `Profitable in each of the final ${g.years} years.`;
    case "fleetRank": return g.rank === 1 ? "The largest fleet of any airline." : `A fleet among the ${g.rank} largest.`;
    case "routeRank": return g.rank === 1 ? "More routes than any other airline." : `Routes among the ${g.rank} largest networks.`;
    case "cashMultiple": return `Finish with ${g.multiple}x your starting cash.`;
    case "sustainedRoutes": return `End with ${g.routes} routes that have each made money ${g.weeks} weeks running.`;
  }
}

/** Whether the review meets the goal. `startCashUsd` is the cash the campaign started with. */
export function goalMet(g: ScenarioGoal, r: CampaignReview, startCashUsd: number): boolean {
  switch (g.kind) {
    case "profitableYears": {
      const last = r.profitByYear.slice(-g.years);
      return last.length === g.years && last.every((y) => y.profitUsd > 0);
    }
    case "fleetRank": return !!r.rivals && r.rivals.fleetRank <= g.rank;
    case "routeRank": return !!r.rivals && r.rivals.routeRank <= g.rank;
    case "cashMultiple": return r.finalCashUsd >= g.multiple * startCashUsd;
    case "sustainedRoutes": return (r.routeProfitWeeks ?? []).filter((w) => w >= g.weeks).length >= g.routes;
  }
}
