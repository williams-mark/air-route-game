import { modelRouteReports, runDays, type SimState } from "@arg/sim";

export interface Briefing {
  /** The first week if nothing changes, from the sim itself (a pure run on a copy of the state, day by day). */
  revenue: number;
  costs: number;
  profit: number;
  /** That week split: the routes' own results (their daily reports summed) and company costs no route carries. Sums to `profit`. */
  routesProfit: number;
  companyCosts: number;
  /** The routes at today's weekly rate (the figure the Routes list sums), for comparison with the simulated week. */
  routesToday: number;
  cashAfter: number;
  routes: number;
  aircraft: number;
  /**
   * The weakest starting route at today's weekly rate: the live model's report for today, the same figure the route inspector shows
   * (marked preliminary there) before the first daily report. Null with no routes.
   */
  weakest: { id: string; origin: string; destination: string; profit: number } | null;
}

export function briefingOf(state: SimState): Briefing {
  let s = state;
  let routesProfit = 0;
  for (let d = 0; d < 7; d++) {
    s = runDays(s, 1);
    for (const r of s.world.routes) routesProfit += (s.routeReports[r.id]?.evaluation.profit ?? 0) / 7;
  }
  const week = s.snapshots.slice(-7);
  const sum = (k: "revenue" | "costs" | "profit") => week.reduce((t, x) => t + x[k], 0);
  const today = modelRouteReports(state);
  let weakest: Briefing["weakest"] = null;
  let routesToday = 0;
  for (const r of state.world.routes) {
    const rep = state.routeReports[r.id] ?? today[r.id];
    if (!rep) continue;
    const profit = rep.evaluation.profit;
    routesToday += profit;
    if (!weakest || profit < weakest.profit) weakest = { id: r.id, origin: r.origin, destination: r.destination, profit };
  }
  const profit = sum("profit");
  return {
    revenue: sum("revenue"), costs: sum("costs"), profit, routesProfit, companyCosts: profit - routesProfit, routesToday, cashAfter: s.world.cash,
    routes: state.world.routes.length, aircraft: state.world.fleet.filter((a) => a.status !== "delivery").length, weakest,
  };
}
