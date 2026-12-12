// Block-hour pools per hub and aircraft type, and the hub helpers the open-route check and the UI use.
// Pure. Absent `hubId` / `homeHub` mean the home hub, so older saves need no version bump (see serialize.ts).
import type { Aircraft, AircraftType, Airport, Id, Route } from "@arg/contracts";
import { blockHours } from "../finance/ledger";
import { distanceKm } from "../geo";
import type { SimState } from "../state";
import { DEFAULT_HOME_HUB, hubOfAircraft, weeklyCapacityHours } from "./scheduler";
import { categoryMembers, routeCategoryOf } from "../planner/categories";

/** Home hub of a state: world.homeHub, else the start airport, else LAX. */
export function homeHubOf(state: { world: { homeHub?: Id }; baseAirport: Id | null }): Id {
  return state.world.homeHub ?? state.baseAirport ?? DEFAULT_HOME_HUB;
}

/**
 * Hubs the player owns, sorted, home hub included. Only the home hub is owned at the start; others are bought with
 * unlockHub. Saves from before unlocks have no `ownedHubs`: their hubs are the old set (home hub, aircraft bases, terminal choices).
 */
export function ownedHubsOf(state: { world: { homeHub?: Id; ownedHubs?: Id[]; fleet: readonly { hubId?: Id }[]; hubTerminals?: Record<Id, Id> }; baseAirport: Id | null }): Id[] {
  const home = homeHubOf(state);
  if (state.world.ownedHubs) return [...new Set<Id>([home, ...state.world.ownedHubs])].sort();
  const set = new Set<Id>([home]);
  for (const ac of state.world.fleet) if (ac.hubId) set.add(ac.hubId);
  for (const id of Object.keys(state.world.hubTerminals ?? {})) set.add(id);
  return [...set].sort();
}

/** Is the airport one of the player's hubs (aircraft may be based there, routes count it as a hub)? */
export function isOwnedHub(state: Parameters<typeof ownedHubsOf>[0], airportId: Id): boolean {
  return ownedHubsOf(state).includes(airportId);
}

/**
 * Outstations (owner, 20 Nov 2026): a cheaper base than a hub. Aircraft can be based there and routes can start there, like a
 * hub, but the player's flights touching the airport (either end) may use at most `blockHoursPerWeek` a week. Hubs are unlimited.
 * Game-design figures, not real-world data.
 */
export const OUTSTATION_PARAMS = { costUsd: 10_000_000, blockHoursPerWeek: 500 } as const;

/** The player's outstations, sorted (an airport that has become a hub is no longer an outstation). */
export function outstationsOf(state: Parameters<typeof ownedHubsOf>[0] & { outstations?: Id[] }): Id[] {
  const hubs = new Set(ownedHubsOf(state));
  return [...new Set(state.outstations ?? [])].filter((id) => !hubs.has(id)).sort();
}

/** Is the airport one of the player's outstations? */
export function isOutstation(state: Parameters<typeof outstationsOf>[0], airportId: Id): boolean {
  return outstationsOf(state).includes(airportId);
}

/** Airports where the player can base aircraft and start routes: hubs and outstations, sorted. */
export function basesOf(state: Parameters<typeof outstationsOf>[0]): Id[] {
  return [...new Set([...ownedHubsOf(state), ...outstationsOf(state)])].sort();
}

/** Is the airport a hub or an outstation of the player? */
export function isBase(state: Parameters<typeof outstationsOf>[0], airportId: Id): boolean {
  return basesOf(state).includes(airportId);
}

/**
 * Weekly block hours of the player's routes touching an outstation (origin or destination), against its cap. Each route counts
 * its round trips on its planning type. `excludeRouteId` leaves one route out (for editing it).
 */
export function outstationBlockHours(state: SimState, airportId: Id, excludeRouteId?: Id): HubBlockHours {
  const airports = new Map(state.airports.map((a) => [a.id, a]));
  const types = new Map(state.aircraftTypes.map((t) => [t.id, t]));
  let used = 0;
  for (const r of state.world.routes) {
    if (r.id === excludeRouteId || (r.origin !== airportId && r.destination !== airportId)) continue;
    const t = types.get(r.typeId), a = airports.get(r.origin), b = airports.get(r.destination);
    if (t && a && b) used += r.weeklyFrequency * blockHoursPerFrequency(r, t, distanceKm(a, b));
  }
  const available = OUTSTATION_PARAMS.blockHoursPerWeek;
  return { available, used, free: available - used };
}

/** Round-trip block hours per weekly frequency on a pair: 2 x one-way block hours. */
export function blockHoursPerFrequency(_route: Pick<Route, "origin" | "destination">, type: AircraftType, distanceKm: number): number {
  return 2 * blockHours(distanceKm, type);
}

export interface HubBlockHours {
  /** Weekly block hours of the active aircraft of the type based at the hub. */
  available: number;
  /**
   * Weekly block hours committed: what the routes of that type starting at the hub need as planned, plus those aircraft's planned
   * share of category routes (which plan against the category's pool, not the type's). Planned, not flown: see hubFlownHours.
   */
  used: number;
  /** available - used (may be negative when the fleet is over-committed). */
  free: number;
}

/**
 * Weekly block hours flown in yesterday's schedule (the route reports' aircraft assignments) by aircraft for which `aircraft` is
 * true, on routes for which `route` is true. Each assigned round trip counts with the aircraft's own type. 0 before the first report.
 */
export function flownBlockHours(state: SimState, aircraft: (ac: Aircraft) => boolean, route: (routeId: Id) => boolean = () => true): number {
  const airports = new Map(state.airports.map((a) => [a.id, a]));
  const types = new Map(state.aircraftTypes.map((t) => [t.id, t]));
  const fleet = new Map(state.world.fleet.map((ac) => [ac.id, ac]));
  let flown = 0;
  for (const r of state.world.routes) {
    const trips = state.routeReports[r.id]?.scheduling?.roundTripsByAircraft;
    if (!trips || !route(r.id)) continue;
    const a = airports.get(r.origin), b = airports.get(r.destination);
    if (!a || !b) continue;
    const km = distanceKm(a, b);
    for (const [id, n] of Object.entries(trips)) {
      const ac = fleet.get(id);
      const t = ac && types.get(ac.typeId);
      if (ac && t && aircraft(ac)) flown += n * blockHoursPerFrequency(r, t, km);
    }
  }
  return flown;
}

/**
 * Planned weekly block hours that routes take from a set of aircraft (`inSet`), whichever pool planned the routes. A route draws on
 * the aircraft the scheduler would give it first: its category's members, else the aircraft of its own type, active and based at
 * either end. Its planned hours (frequency x round-trip block hours of its type) are split by the set's share of those aircraft's
 * weekly capacity. Unlike flown hours, this is known on day zero and does not shrink when a route is already cut short.
 */
export function plannedShareHours(state: SimState, inSet: (ac: Aircraft) => boolean, route: (r: Route) => boolean): number {
  const airports = new Map(state.airports.map((a) => [a.id, a]));
  const types = new Map(state.aircraftTypes.map((t) => [t.id, t]));
  const home = homeHubOf(state);
  const members = categoryMembers(state.planner, state.world.fleet);
  const memberSets = new Map([...members].map(([c, ids]) => [c, new Set(ids)]));
  let hours = 0;
  for (const r of state.world.routes) {
    if (!route(r)) continue;
    const t = types.get(r.typeId), a = airports.get(r.origin), b = airports.get(r.destination);
    if (!t || !a || !b) continue;
    const cat = routeCategoryOf(state.planner, r.id);
    const pool = cat ? memberSets.get(cat) : undefined;
    let all = 0, mine = 0;
    for (const ac of state.world.fleet) {
      if (ac.status !== "active") continue;
      if (pool ? !pool.has(ac.id) : ac.typeId !== r.typeId) continue;
      const base = hubOfAircraft(ac, home);
      if (base !== r.origin && base !== r.destination) continue;
      const at = types.get(ac.typeId);
      if (!at) continue;
      const cap = weeklyCapacityHours(at);
      all += cap;
      if (inSet(ac)) mine += cap;
    }
    if (all > 0 && mine > 0) hours += r.weeklyFrequency * blockHoursPerFrequency(r, t, distanceKm(a, b)) * (mine / all);
  }
  return hours;
}

/** Weekly block hours flown yesterday by the type's aircraft based at a hub, on every route: the operated figure beside `used`. */
export function hubFlownHours(state: SimState, hubId: Id, typeId: Id): number {
  const home = homeHubOf(state);
  return flownBlockHours(state, (ac) => ac.typeId === typeId && ac.status === "active" && hubOfAircraft(ac, home) === hubId);
}

/**
 * Block hours a hub has for one aircraft type. `excludeRouteId` leaves one route out of `used` (for editing that route).
 */
export function hubBlockHours(state: SimState, hubId: Id, typeId: Id, excludeRouteId?: Id): HubBlockHours {
  const airports = new Map(state.airports.map((a) => [a.id, a]));
  const home = homeHubOf(state);
  const type = state.aircraftTypes.find((t) => t.id === typeId);
  const based = state.world.fleet.filter((ac) => ac.status === "active" && ac.typeId === typeId && hubOfAircraft(ac, home) === hubId);
  const available = type ? based.length * weeklyCapacityHours(type) : 0;
  let used = 0;
  if (type) {
    for (const r of state.world.routes) {
      // Routes assigned to an aircraft category draw on that category's pool (categoryBlockHours), not their type's.
      if (r.origin !== hubId || r.typeId !== typeId || r.id === excludeRouteId || routeCategoryOf(state.planner, r.id)) continue;
      const a = airports.get(r.origin), b = airports.get(r.destination);
      if (!a || !b) continue;
      used += r.weeklyFrequency * blockHoursPerFrequency(r, type, distanceKm(a, b));
    }
    // The same aircraft also fly category routes: their planned share of those hours is taken whichever pool planned them.
    const ids = new Set(based.map((ac) => ac.id));
    used += plannedShareHours(state, (ac) => ids.has(ac.id), (r) => r.id !== excludeRouteId && !!routeCategoryOf(state.planner, r.id));
  }
  return { available, used, free: available - used };
}

/**
 * Block hours of one type summed over every hub it is based at or flies from (`hubId` omitted), or over one hub.
 * The hub list is the bases of the active aircraft of the type plus the origins of its routes.
 */
export function typeBlockHours(state: SimState, typeId: Id, hubId?: Id): HubBlockHours {
  const home = homeHubOf(state);
  const hubs = new Set<Id>();
  for (const ac of state.world.fleet) if (ac.typeId === typeId && ac.status === "active") hubs.add(hubOfAircraft(ac, home));
  for (const r of state.world.routes) if (r.typeId === typeId) hubs.add(r.origin);
  const list = hubId !== undefined ? [hubId] : [...hubs];
  return list.reduce<HubBlockHours>((sum, h) => {
    const p = hubBlockHours(state, h, typeId);
    return { available: sum.available + p.available, used: sum.used + p.used, free: sum.free + p.free };
  }, { available: 0, used: 0, free: 0 });
}

export interface RouteHourSummary extends HubBlockHours {
  /** Weekly block hours the proposed frequency needs on this type. */
  needed: number;
}

/** Live figures for a proposed route, for the UI: needs and hub pool at the origin. */
export function routeHourSummary(
  state: SimState,
  origin: Id,
  destination: Id,
  typeId: Id,
  weeklyFrequency: number,
  excludeRouteId?: Id,
): RouteHourSummary {
  const airports = new Map(state.airports.map((a) => [a.id, a]));
  const type = state.aircraftTypes.find((t) => t.id === typeId);
  const a: Airport | undefined = airports.get(origin), b = airports.get(destination);
  const pool = hubBlockHours(state, origin, typeId, excludeRouteId);
  const needed = type && a && b ? weeklyFrequency * blockHoursPerFrequency({ origin, destination }, type, distanceKm(a, b)) : 0;
  return { needed, ...pool };
}

/** Stamp every aircraft with an explicit hubId (migration of saves that predate hubs). Returns the same state when nothing changes. */
export function stampAircraftHubs(state: SimState): SimState {
  const home = homeHubOf(state);
  if (state.world.fleet.every((ac) => ac.hubId !== undefined)) return state;
  const fleet: Aircraft[] = state.world.fleet.map((ac) => (ac.hubId === undefined ? { ...ac, hubId: home } : ac));
  return { ...state, world: { ...state.world, homeHub: state.world.homeHub ?? home, fleet } };
}
