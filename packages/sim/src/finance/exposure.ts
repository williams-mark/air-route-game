import type { Day, Id } from "@arg/contracts";
import { homeHubOf } from "../fleet/hubs";
import type { SimState } from "../state";
import { fuelSeedOf, jetAPriceUsdPerGallon } from "./fuel";
import { fuelCostWeekly } from "./ledger";

/** The adverse fuel case the planner and Finance show beside the base case: +20% on the fuel bill, everything else held. */
export const ADVERSE_FUEL_SHOCK = 0.2;

export interface FuelExposure {
  day: Day;
  /** Today's price at the home hub, USD per gallon (the seeded market price; nothing ahead of today). */
  priceUsdPerGallon: number;
  /** The same quote weekly for the last `trendWeeks` weeks, oldest first, ending today. */
  trend: { day: Day; price: number }[];
  /** Company fuel bill from the latest route reports, USD a week. */
  weeklyUsd: number;
  /** Fuel's share of route costs (0..1); 0 with no costs. */
  shareOfRouteCosts: number;
  /** Route profit a week now, and in the adverse case (ADVERSE_FUEL_SHOCK more on fuel, nothing else moved). */
  routeProfitWeekly: number;
  adverseRouteProfitWeekly: number;
  /** Routes by fuel bill, largest first. */
  routes: { routeId: Id; origin: Id; destination: Id; weeklyUsd: number }[];
}

/**
 * The airline's fuel exposure: what fuel costs it now, which routes burn it, and what a 20% rise would take from route profit.
 * Charges are the route reports' own fuel lines, so the figures match the P&L. The trend is the quote at the home hub.
 */
export function fuelExposure(state: SimState, trendWeeks = 26): FuelExposure {
  const day = state.world.day;
  const seed = fuelSeedOf(state);
  const home = state.airports.find((a) => a.id === homeHubOf(state));
  const quote = (d: Day) => jetAPriceUsdPerGallon(d, home ?? "CA", seed);
  const trend = Array.from({ length: trendWeeks }, (_, i) => {
    const d = day - 7 * (trendWeeks - 1 - i);
    return { day: d, price: quote(d) };
  });
  const live = new Set(state.world.routes.map((r) => r.id));
  const routes: FuelExposure["routes"] = [];
  let weekly = 0, costs = 0, profit = 0;
  for (const r of state.world.routes) {
    const rep = state.routeReports[r.id];
    if (!rep || !live.has(r.id)) continue;
    const f = fuelCostWeekly(rep.evaluation);
    weekly += f;
    costs += rep.evaluation.costs;
    profit += rep.evaluation.profit;
    if (f > 0) routes.push({ routeId: r.id, origin: r.origin, destination: r.destination, weeklyUsd: f });
  }
  routes.sort((a, b) => b.weeklyUsd - a.weeklyUsd);
  return {
    day,
    priceUsdPerGallon: quote(day),
    trend,
    weeklyUsd: weekly,
    shareOfRouteCosts: costs > 0 ? weekly / costs : 0,
    routeProfitWeekly: profit,
    adverseRouteProfitWeekly: profit - ADVERSE_FUEL_SHOCK * weekly,
    routes,
  };
}
