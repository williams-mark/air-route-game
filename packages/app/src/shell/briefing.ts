import { runDays, type SimState } from "@arg/sim";

export interface Briefing {
  /** The first week if nothing changes, from the sim itself (a pure run on a copy of the state). */
  revenue: number;
  costs: number;
  profit: number;
  cashAfter: number;
  routes: number;
  aircraft: number;
  /** The starting route that does worst in that week (the one decision to look at first); null with no routes. */
  weakest: { id: string; origin: string; destination: string; profit: number } | null;
}

export function briefingOf(state: SimState): Briefing {
  const after = runDays(state, 7);
  const week = after.snapshots.slice(-7);
  const sum = (k: "revenue" | "costs" | "profit") => week.reduce((t, s) => t + s[k], 0);
  let weakest: Briefing["weakest"] = null;
  for (const r of state.world.routes) {
    const rep = after.routeReports[r.id];
    if (!rep) continue;
    const profit = rep.evaluation.profit;
    if (!weakest || profit < weakest.profit) weakest = { id: r.id, origin: r.origin, destination: r.destination, profit };
  }
  return {
    revenue: sum("revenue"), costs: sum("costs"), profit: sum("profit"), cashAfter: after.world.cash,
    routes: state.world.routes.length, aircraft: state.world.fleet.filter((a) => a.status !== "delivery").length, weakest,
  };
}
