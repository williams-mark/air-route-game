import type { AircraftType, Airport, Route } from "@arg/contracts";
import { makeRng, mixSeed } from "../rng";
import type { SimState } from "../state";
import { pandemicEnabled, pandemicFactor } from "../demand/pandemic";
import { makeContext, stepRivalsWeek } from "./engine";
import { fuelSeedOf } from "../finance/fuel";

export * from "./types";
export * from "./config";
export { createRivals, rivalItinerariesFor, competitorItinerariesFor, topAirportsByDemand, worldName, marketKey, canServe, evaluateMarket, makeContext, weeklyFixed, scopeOf, inScope, candidatePairs, CANDIDATE_TOP_K, REACT_CUT_SHARE, REACT_COOLDOWN_DAYS, FUEL_SHOCK_RISE, FUEL_REVIEW_COOLDOWN_DAYS, fuelShockRise } from "./engine";
export { rivalReports, rivalNews, rivalIndustry, rivalValueReports, rivalModelValueUsd, rivalAnnualProfitUsd, marginBand, cashBand, rivalTrend, rivalTrendRatio, RIVAL_TREND_THRESHOLD, type RivalValueReport } from "./reports";

/** Called at the end of `stepDay` for the day just simulated. Acts on days divisible by 7; returns the same state otherwise. */
export function stepRivals(state: SimState, day: number): SimState {
  if (!state.rivals || day % 7 !== 0) return state;
  const airports = new Map(state.airports.map((a: Airport) => [a.id, a]));
  const types = new Map(state.aircraftTypes.map((t: AircraftType) => [t.id, t]));
  const rng = makeRng(mixSeed(state.world.seed, 0x7a15 + day));
  const ctx = makeContext(
    airports, types, day, rng, state.world.routes as Route[],
    (id) => state.routeReports[id]?.operatedFraction ?? 1,
    (r) => state.routeReports[r.id]?.evaluation.seatsPerFlight ?? 0,
    pandemicEnabled(state.params.pandemic, state.rivals?.originDay ?? 0) ? (a, b) => pandemicFactor(day, a, b) : undefined,
  );
  ctx.fuelSeed = fuelSeedOf(state);
  const pending = state.deals?.active;
  if (pending && pending.status === "accepted") ctx.frozen = new Set([pending.rivalId]);
  if (state.rivals.field === "world") { ctx.world = true; if (state.rivals.intensity) ctx.intensity = state.rivals.intensity; }
  // Weeks since the field began, not since 2015: before 2015 days are negative, every `week > 0` guard failed and no rival in a
  // 1970 or 1979 start ever made a decision (deep dive on 8d01b88: 43 of 50 Open skies airlines idle three years in).
  const week = Math.floor((day - (state.rivals.originDay ?? 0)) / 7);
  const res = stepRivalsWeek(state.rivals, ctx, week, state.world.seed);
  const next: SimState = { ...state, rivals: res.rivals, bankruptcies: [...state.bankruptcies, ...res.bankruptcies] };
  return res.notices.length > 0 ? { ...next, pendingEvents: [...next.pendingEvents, ...res.notices].slice(-next.params.eventQueueLimit) } : next;
}
