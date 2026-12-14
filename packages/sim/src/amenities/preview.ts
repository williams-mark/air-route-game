// "What would this amenity setup do?" Runs the live route model twice on today's state, once with the airline's amenities as
// they are and once with a candidate setup, with the same fleet, scheduler, rivals, hub traffic and demand noise as the daily
// step (like previewRoutePatch). Direct costs come from the same cost lines the daily step charges.
import type { Id } from "@arg/contracts";
import { evaluateLiveRoutes, liveInput } from "../route/liveModel";
import type { SimState } from "../state";
import { AMENITY_PARAMS as P } from "./params";
import { amenitiesOf, amenityCostLines, amenityDayInput, type AmenityState } from "./amenities";

export interface AmenityPreview {
  /** Weekly change (candidate minus current) in passengers, ticket revenue and route costs, from the live route model. */
  weekly: { passengers: number; revenue: number; routeCosts: number };
  /** Direct amenity costs per day (current and candidate), and paid Wi-Fi sales per day. */
  dailyCost: { current: number; candidate: number };
  dailyWifiSales: { current: number; candidate: number };
  /** The loyalty programme's own line of dailyCost (running cost plus the rewards' share of ticket revenue). */
  dailyLoyalty: { current: number; candidate: number };
  /** Change in profit over the next 30 days at the candidate's full effect: route result plus direct costs and sales. */
  profit30: number;
  /** Change in passengers a week on each route (candidate minus current), from the same two runs. */
  byRoute: Record<Id, number>;
  /** The route whose passengers change most, as an example. */
  example: { routeId: Id; passengers: number; revenue: number } | null;
  /** Weeks of retrofits before an IFE or Wi-Fi change reaches its full effect (0 when nothing is fitted afresh). */
  fitWeeks: number;
}

/**
 * The candidate at full effect: a system that changes is shown fully fitted (`fitWeeks` says how long that takes); one that stays
 * keeps today's fitted share, so comparing loyalty tiers mid-retrofit does not credit the retrofit to the tier.
 */
function atFullEffect(cur: AmenityState, c: AmenityState): AmenityState {
  const ife = c.ife === "none" ? 0 : c.ife === cur.ife ? cur.ifeFitted : 1;
  const wifi = c.wifi === "none" ? 0 : cur.wifi !== "none" ? cur.wifiFitted : 1; // paid and free share the hardware
  return { ...c, ifeFitted: ife, wifiFitted: wifi };
}

/** Compare the airline's current amenities with `candidate` over the current network. Pure; deterministic. */
export function previewAmenities(state: SimState, candidate: AmenityState): AmenityPreview {
  const day = state.world.day;
  const cur = amenitiesOf(state);
  const cand = atFullEffect(cur, candidate);
  const noise = (r: { id: Id }) => state.routeReports[r.id]?.demandScale ?? 1;
  const types = new Map(state.aircraftTypes.map((t) => [t.id, t]));
  const run = (a: AmenityState) => {
    const s: SimState = { ...state, amenities: a };
    const live = evaluateLiveRoutes(liveInput(s, day, state.world.routes, noise));
    const inp = amenityDayInput(state.world.fleet, types,
      Object.values(live.schedule.aircraft).map((l) => l.blockHoursPerWeek),
      Object.values(live.reports).map((r) => r.evaluation.passengersPerWeek),
      live.revenue);
    const lines = amenityCostLines(a, a.ifeFitted, a.wifiFitted, inp);
    return {
      live,
      cost: lines.ife + lines.wifi + lines.lounges + lines.loyalty,
      loyalty: lines.loyalty,
      wifiSales: a.wifi === "paid" ? P.wifiRevenuePerPassenger * inp.passengers * a.wifiFitted : 0,
      aircraft: inp.aircraft.length,
    };
  };
  const a = run(cur);
  const b = run(cand);
  const pax = (x: typeof a) => Object.values(x.live.reports).reduce((t, r) => t + r.evaluation.passengersPerWeek, 0);
  const weekly = { passengers: pax(b) - pax(a), revenue: (b.live.revenue - a.live.revenue) * 7, routeCosts: (b.live.routeCosts - a.live.routeCosts) * 7 };
  let example: AmenityPreview["example"] = null;
  const byRoute: Record<Id, number> = {};
  for (const r of state.world.routes) {
    const ra = a.live.reports[r.id]?.evaluation;
    const rb = b.live.reports[r.id]?.evaluation;
    if (!ra || !rb) continue;
    const d = rb.passengersPerWeek - ra.passengersPerWeek;
    byRoute[r.id] = d;
    if (!example || Math.abs(d) > Math.abs(example.passengers)) example = { routeId: r.id, passengers: d, revenue: rb.revenue - ra.revenue };
  }
  const refit = (candidate.ife !== "none" && candidate.ife !== cur.ife) || (candidate.wifi !== "none" && cur.wifi === "none");
  const fitWeeks = refit ? Math.ceil(b.aircraft / P.retrofitPerWeek) : 0;
  const perDay = (weekly.revenue - weekly.routeCosts) / 7 - (b.cost - a.cost) + (b.wifiSales - a.wifiSales);
  return {
    weekly,
    dailyCost: { current: a.cost, candidate: b.cost },
    dailyWifiSales: { current: a.wifiSales, candidate: b.wifiSales },
    dailyLoyalty: { current: a.loyalty, candidate: b.loyalty },
    profit30: perDay * 30,
    byRoute,
    example,
    fitWeeks,
  };
}
