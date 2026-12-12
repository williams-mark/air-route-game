import type { CampaignReview } from "@arg/sim";

/**
 * Scenarios (docs/design/policies-clock-scenarios.md, section 3). Each one is a start the sim already supports (year, hub,
 * difficulty, campaign length) plus a goal checked at the campaign review. No figures are invented here: the world, fleet and
 * rivals come from the sourced data and the normal starting scenario. History-inspired scenarios with real airlines wait for an
 * owner decision on names and a sourced data lane.
 */
export type ScenarioGoal =
  | { kind: "profitableYears"; years: number } // the last N full years of the campaign all profitable
  | { kind: "fleetRank"; rank: number } // fleet among the largest N of the player and the active rivals
  | { kind: "routeRank"; rank: number }
  | { kind: "cashMultiple"; multiple: number }; // final cash at least this multiple of the starting cash

export interface Scenario {
  id: string;
  title: string;
  /** One line, shown on the card. */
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
}

export const SCENARIOS: readonly Scenario[] = [
  { id: "jet-age", title: "The jumbo arrives", brief: "New York, 1970. The 747 is brand new and the Atlantic is waiting.", year: 1970, hub: "JFK", difficulty: "medium", campaignYears: 15, seed: 1970, picture: "B747-100", goal: { kind: "fleetRank", rank: 3 } },
  { id: "deregulation", title: "Open skies", brief: "Chicago, 1979. Deregulation is law; build a hub before the others do.", year: 1979, hub: "ORD", difficulty: "medium", campaignYears: 12, seed: 1979, picture: "B727-200ADV", goal: { kind: "routeRank", rank: 1 } },
  { id: "pacific", title: "Pacific gateway", brief: "Tokyo Haneda, 1988. Connect Asia to the world on long-range twins.", year: 1988, hub: "HND", difficulty: "medium", campaignYears: 15, seed: 1988, picture: "B767-300ER", goal: { kind: "profitableYears", years: 5 } },
  { id: "crossroads", title: "Desert crossroads", brief: "Dubai, 2005. Put a small airport between every continent.", year: 2005, hub: "DXB", difficulty: "medium", campaignYears: 15, seed: 2005, picture: "B777-300ER", goal: { kind: "fleetRank", rank: 1 } },
  { id: "pandemic", title: "Through the storm", brief: "London, 2018. A pandemic is coming; still be standing and profitable after it.", year: 2018, hub: "LHR", difficulty: "hard", campaignYears: 8, seed: 2018, picture: "A350-900", goal: { kind: "profitableYears", years: 2 }, pandemic: true },
  { id: "upstart", title: "The upstart", brief: "Las Vegas, 2015. Small fleet, cheap seats, double the money.", year: 2015, hub: "LAS", difficulty: "easy", campaignYears: 10, seed: 2015, picture: "B737-800", goal: { kind: "cashMultiple", multiple: 2 } },
];

export const scenarioById = (id: string | null | undefined): Scenario | undefined => SCENARIOS.find((s) => s.id === id);

export function goalText(g: ScenarioGoal): string {
  switch (g.kind) {
    case "profitableYears": return g.years === 1 ? "A profitable final year." : `Profitable in each of the final ${g.years} years.`;
    case "fleetRank": return g.rank === 1 ? "The largest fleet of any airline." : `A fleet among the ${g.rank} largest.`;
    case "routeRank": return g.rank === 1 ? "More routes than any other airline." : `Routes among the ${g.rank} largest networks.`;
    case "cashMultiple": return `Finish with ${g.multiple}x your starting cash.`;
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
  }
}
