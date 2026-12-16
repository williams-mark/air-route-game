import type { Aircraft, AircraftType, Airport, CabinClass, Day, FarePolicy, Fares, Id, Route, ServiceLevel } from "@arg/contracts";
import { amenityQualityOf, type AmenityQuality } from "../amenities/amenities";
import { categoryBlockHours } from "../planner/categories";
import { effectiveConnectionMarkdown, effectiveTargetLoadFactor, playerHubs } from "./farePolicy";
import { assign, type AssignPrefs, type ScheduleResult } from "../fleet/scheduler";
import { plannerPrefs } from "../planner/forecast";
import { homeHubOf, routeHourSummary } from "../fleet/hubs";
import { competitorItinerariesFor, rivalItinerariesFor } from "../rivals";
import type { RivalsState } from "../rivals/types";
import type { RouteReport, SimState } from "../state";
import { dayToDate, daysInMonth } from "../time/calendar";
import { benchmarkFareFor } from "../demand/fares";
import { evaluateNetwork } from "./network";
import { controlledFareScale, FARE_SOLVER_PARAMS, fareScaleForTargetLoadFactor, scaleFares, simulateRouteWeek, type RouteWeek, type RouteWeekOptions } from "./routeModel";
import { fuelCostWeekly, type RouteEvaluation } from "../finance/ledger";
import { fuelSeedOf, type FuelSeed } from "../finance/fuel";

export interface LiveModelInput {
  routes: readonly Route[];
  fleet: readonly Aircraft[];
  airports: ReadonlyMap<string, Airport>;
  types: ReadonlyMap<string, AircraftType>;
  day: Day;
  notionalFleet: boolean;
  rivals: RivalsState | null;
  prefs: AssignPrefs | undefined;
  /** Home hub for aircraft without a base (fleet/hubs.ts). */
  homeHub?: Id;
  /** Demand noise factor for a route; called once per route in route order (the daily step draws it from its rng). */
  noise: (route: Route) => number;
  /**
   * Re-price routes that carry a targetLoadFactor (the weekly fare solve). Only on weekly steps; routes without a target keep their fares.
   * The solver runs through the same week evaluation as the report, so the returned report matches the solved fares.
   */
  solveFares?: boolean;
  /** Fare policies (WorldState.farePolicies): effective targets for the weekly solve and connection markdown. Absent = none. */
  farePolicies?: readonly FarePolicy[];
  /**
   * The routes' latest reports (SimState.routeReports). The fare solve models local passengers only; hub connecting passengers
   * are added afterwards, so the solve learns from the last report how far the whole flight ended from the target
   * (see FARE_SOLVER_PARAMS.bias...). Absent = no correction.
   */
  previousReports?: Readonly<Record<Id, RouteReport>>;
  /** Player hub airport ids, for the "hub-spoke" policy category (see playerHubs). */
  hubs?: readonly Id[];
  /** The airline's service level per cabin (WorldState.serviceLevels). Absent = standard. */
  serviceLevels?: Partial<Record<CabinClass, ServiceLevel>>;
  /** The airline's amenities (amenities/amenities.ts amenityQualityOf). Absent = none. */
  amenity?: AmenityQuality;
  /** World seed for the fuel market wobble (finance/fuel.ts). Absent = the sourced fuel path alone. */
  fuelSeed?: FuelSeed;
}

export interface LiveModelResult {
  schedule: ScheduleResult;
  reports: Record<Id, RouteReport>;
  weeks: Record<Id, RouteWeek>;
  /** Fares written by the target-load-factor solve this step (route id to fares); empty when nothing was solved. */
  solvedFares: Record<Id, Fares>;
  /** Routes whose fare cut was stopped by the fare floor this solve (see FARE_SOLVER_PARAMS.floor...): the floor fare and the target. */
  floorBinding: Record<Id, { floorFare: number; target: number }>;
  /** Daily totals over the routes (weekly / 7), before fleet-level costs. */
  revenue: number;
  routeCosts: number;
}

/**
 * The one route model the game runs every day and every forecast reuses: schedule the fleet onto the routes, simulate each route
 * with the aircraft actually assigned (mixed types weighted by the round trips each flies), the modelled rivals, then add hub
 * connecting traffic. `stepDay` and the previews below both call this, so a preview of an unchanged route is the live report.
 */
export function evaluateLiveRoutes(inp: LiveModelInput): LiveModelResult {
  const { routes, fleet, airports, types, day } = inp;
  const schedule = assign(routes, fleet, { airports, types, prefs: inp.prefs, homeHub: inp.homeHub });
  const fleetById = new Map(fleet.map((ac) => [ac.id, ac]));
  const ownedTypes = new Set(fleet.filter((ac) => ac.status !== "delivery").map((ac) => ac.typeId));
  const reports: Record<Id, RouteReport> = {};
  const weeks: Record<Id, RouteWeek> = {};
  const routeFleet: Record<Id, Aircraft[]> = {};
  const routeFlights: Record<Id, Record<Id, number>> = {};
  const routeFraction: Record<Id, number> = {};
  const solvedFares: Record<Id, Fares> = {};
  const floorBinding: Record<Id, { floorFare: number; target: number }> = {};
  const pricedRoutes: Route[] = [];
  let revenue = 0;
  let routeCosts = 0;
  for (const route of routes) {
    const notional = inp.notionalFleet && !ownedTypes.has(route.typeId);
    const sched = schedule.routes[route.id];
    const fraction = notional || !sched ? 1 : sched.scheduledFrequency / route.weeklyFrequency;
    const flying = sched ? sched.aircraftIds.map((id) => fleetById.get(id)!).filter(Boolean) : [];
    const layoutSource = flying.length > 0 ? flying : fleet.filter((ac) => ac.typeId === route.typeId && ac.status !== "delivery");
    const noise = inp.noise(route);
    const a = airports.get(route.origin);
    const b = airports.get(route.destination);
    const flights = notional || flying.length === 0 ? undefined : sched?.roundTripsByAircraft;
    const weekOpts: RouteWeekOptions = {
      fleetAircraft: notional ? [] : layoutSource,
      fleetFlights: flights,
      operatedFraction: fraction,
      demandScale: noise,
      chargeOwnership: notional,
      rivalItineraries: a && b ? rivalItinerariesFor(inp.rivals, a, b, types) : undefined,
      competitors: a && b ? competitorItinerariesFor(inp.rivals, a, b, types, airports) : undefined,
      serviceLevels: inp.serviceLevels,
      amenity: inp.amenity,
      fuelSeed: inp.fuelSeed,
    };
    const weekAt = (r: Route) => (a && b ? simulateRouteWeek(r, airports, types, day, weekOpts) : null);
    let priced = route;
    // Carried on non-solve days; replaced on the weekly solve.
    let bias = inp.previousReports?.[route.id]?.fareSolveBias ?? 0;
    const target = inp.solveFares && a && b ? effectiveTargetLoadFactor(route, inp.farePolicies, airports, inp.hubs) : undefined;
    if (target !== undefined && a && b) {
      // Solve against expected demand (no noise), with the seasonal part of it only partly followed, then move a capped step.
      const { midWeekDays, iterations, seasonalFollow, yearSamples } = FARE_SOLVER_PARAMS;
      const probeOpts: RouteWeekOptions = { ...weekOpts, demandScale: 1 };
      const probeDay = day + midWeekDays;
      const demandOn = (d: number) => simulateRouteWeek(route, airports, types, d, probeOpts)?.snapshot.weeklyDemand ?? 0;
      let yearSum = 0;
      for (let k = 0; k < yearSamples; k++) yearSum += demandOn(probeDay + Math.round((k * 364) / yearSamples));
      const now = demandOn(probeDay);
      // Demand the fare is solved for: the annual mean plus `seasonalFollow` of the way to today's seasonal demand (geometric).
      const level = now > 0 && yearSum > 0 ? Math.pow(now / (yearSum / yearSamples), seasonalFollow) * (yearSum / yearSamples) / now : 1;
      const solveOpts: RouteWeekOptions = { ...weekOpts, demandScale: level };
      // The target is for the whole flight, connections included, but the solve sees local passengers only. Integrate the last
      // report's error into a bias and aim the local passengers that far below the target (a slow integral term, so connecting
      // traffic that refills freed seats does not make it overshoot).
      const prev = inp.previousReports?.[route.id];
      // Connecting passengers asked for last time, as a share of seats (demand above what the load cap lets fly; no local demand
      // noise in it). The bias follows it with a lag, so the solve aims local passengers that far below the target and fares rise.
      const asked = prev ? Math.max(0, (prev.demandLoadFactor ?? prev.evaluation.loadFactor) - (prev.localLoadFactor ?? prev.evaluation.loadFactor)) : 0;
      const prevBias = prev?.fareSolveBias ?? 0;
      bias = Math.min(FARE_SOLVER_PARAMS.biasMax, Math.max(0, prevBias + FARE_SOLVER_PARAMS.biasGain * (asked - prevBias)));
      const localTarget = Math.max(FARE_SOLVER_PARAMS.minLocalTarget, target - bias);
      const solution = fareScaleForTargetLoadFactor(route.fares, localTarget, (f) => {
        const w = simulateRouteWeek({ ...route, fares: f }, airports, types, probeDay, solveOpts);
        return w && w.evaluation.feasible ? w.evaluation.loadFactor : null;
      }, iterations);
      let scale = controlledFareScale(solution);
      if (scale < 1) {
        // Fare floor: never chase the load factor below it. The floor only stops cuts; it never raises a fare that is already under it.
        // Cost-covering fare at the volume the target implies: the solved fares, then costs over revenue there (revenue is then proportional to fare).
        const probe = simulateRouteWeek({ ...route, fares: scaleFares(route.fares, solution) }, airports, types, probeDay, solveOpts);
        const breakEven = probe && probe.evaluation.revenue > 0 ? solution * probe.evaluation.costs / probe.evaluation.revenue : 0;
        const bench = benchmarkFareFor(a, b) * FARE_SOLVER_PARAMS.floorBenchmarkFraction / route.fares.Y;
        const floorScale = Math.min(1, Math.max(breakEven * FARE_SOLVER_PARAMS.floorBreakEvenFraction, bench));
        if (scale < floorScale) {
          scale = floorScale;
          floorBinding[route.id] = { floorFare: route.fares.Y * floorScale, target };
        }
      }
      if (scale > 1) {
        const ceiling = benchmarkFareFor(a, b) * FARE_SOLVER_PARAMS.ceilingBenchmarkMultiple / route.fares.Y;
        scale = Math.max(1, Math.min(scale, ceiling));
      }
      priced = { ...route, fares: scaleFares(route.fares, scale) };
      solvedFares[route.id] = priced.fares;
    }
    pricedRoutes.push(priced);
    const week = weekAt(priced);
    if (!week) continue;
    weeks[route.id] = week;
    routeFleet[route.id] = notional ? [] : layoutSource;
    if (flights) routeFlights[route.id] = flights;
    routeFraction[route.id] = fraction;
    revenue += week.evaluation.revenue / 7;
    routeCosts += week.evaluation.costs / 7;
    reports[route.id] = {
      routeId: route.id,
      day,
      evaluation: week.evaluation,
      market: week.snapshot,
      operatedFraction: fraction,
      notionalFleet: notional,
      demandScale: noise,
      scheduling: notional ? null : sched ?? null,
      experience: week.experience,
      demandOneWay: week.choice.itineraries[0]?.unconstrained ?? week.playerPassengersOneWay,
      localLoadFactor: week.evaluation.loadFactor,
      ...(bias > 0 ? { fareSolveBias: bias } : {}),
    };
  }
  // Hub connecting passengers (SAN-HNL via LAX ...): extra revenue and cost on the legs, load factors updated.
  let markdown: Record<Id, number> | undefined;
  if (inp.farePolicies && inp.farePolicies.length > 0) {
    markdown = {};
    for (const r of routes) markdown[r.id] = effectiveConnectionMarkdown(r, inp.farePolicies, airports, inp.hubs);
  }
  const competitorsFor = inp.rivals?.field === "world" ? (x: Airport, y: Airport) => competitorItinerariesFor(inp.rivals, x, y, types, airports) : undefined;
  // Routes with a target load factor hold seats above it back from connecting passengers (NetworkInput.loadCap).
  let loadCap: Record<Id, number> | undefined;
  for (const r of routes) {
    const t = effectiveTargetLoadFactor(r, inp.farePolicies, airports, inp.hubs);
    if (t !== undefined) (loadCap ??= {})[r.id] = t;
  }
  const net = evaluateNetwork({ loadCap, competitorsFor, connectionMarkdown: markdown, routes: pricedRoutes, airports, types, day, weeks, fleet: routeFleet, flights: routeFlights, operatedFraction: routeFraction, serviceLevels: inp.serviceLevels, amenity: inp.amenity, fuelSeed: inp.fuelSeed });
  revenue += net.deltaRevenue / 7;
  routeCosts += net.deltaCosts / 7;
  for (const [id, evaluation] of Object.entries(net.evaluations)) {
    const rep = reports[id];
    if (rep) reports[id] = { ...rep, evaluation, connecting: net.connecting[id], demandOneWay: (rep.demandOneWay ?? 0) + (net.connecting[id]?.passengersOneWay ?? 0) };
  }
  for (const [id, n] of Object.entries(net.askedOneWay)) {
    const rep = reports[id], w = weeks[id];
    const seats = w ? w.evaluation.seatsPerWeek / 2 : 0;
    if (rep && seats > 0) reports[id] = { ...rep, demandLoadFactor: (w!.evaluation.passengersPerWeek / 2 + n) / seats };
  }
  return { schedule, reports, weeks, solvedFares, floorBinding, revenue, routeCosts };
}

// ---------------------------------------------------------------------------
// Forecasts: the live model with a change applied
// ---------------------------------------------------------------------------

/** What a player can change on a route in the inspector. */
export interface RoutePatch {
  fares?: Fares;
  weeklyFrequency?: number;
  typeId?: Id;
}

/** The figures a preview compares. Weekly USD, both directions. */
export interface PreviewFigures {
  profit: number;
  revenue: number;
  costs: number;
  loadFactor: number;
  passengersPerWeek: number;
  seatsPerWeek: number;
  seatsPerFlight: number;
  flightsPerWeek: number;
  aircraftEquivalent: number;
  feasible: boolean;
  infeasibleReasons: string[];
  /** Weekly fuel cost (the ledger's fuel line) and the price it was bought at, USD per gallon at the route's origin. */
  fuelCost: number;
  fuelUsdPerGallon: number;
}

const figures = (e: RouteEvaluation): PreviewFigures => ({
  profit: e.profit, revenue: e.revenue, costs: e.costs, loadFactor: e.loadFactor, passengersPerWeek: e.passengersPerWeek,
  seatsPerWeek: e.seatsPerWeek, seatsPerFlight: e.seatsPerFlight, flightsPerWeek: e.flightsPerWeek,
  aircraftEquivalent: e.aircraftEquivalent, feasible: e.feasible, infeasibleReasons: e.infeasibleReasons,
  fuelCost: fuelCostWeekly(e), fuelUsdPerGallon: e.fuelUsdPerGallon,
});

export interface RoutePreview {
  routeId: Id;
  /** The day the live report (and so the preview) is for. */
  day: Day;
  /** Where "current" comes from: the live report from the daily step, or the model run on demand when the route has no report yet. */
  source: "live" | "model";
  /** The live route result: exactly what the route report shows. */
  current: PreviewFigures;
  /** Current plus the effect of the change, with everything else held to the live context. An unchanged patch gives `current`. */
  proposed: PreviewFigures;
  /** Proposed minus current. */
  delta: { profit: number; revenue: number; costs: number; loadFactor: number; passengersPerWeek: number };
  /** Change in profit on the player's other routes (connecting traffic, aircraft shared with this route). */
  otherRoutesDelta: number;
  /** Largest effects on other routes, by absolute profit change. */
  otherRoutes: { routeId: Id; delta: number }[];
  /** Other routes the change would fly fewer round trips on, because it takes their aircraft hours. */
  displaced: DisplacedRoute[];
  /** Operating contribution = route revenue less route costs. Ownership of the owned fleet is charged at company level, not here. */
  ownershipIncluded: boolean;
  /** True when the change flips between owned-fleet and notional-fleet treatment (ownership cost enters or leaves the route figure). */
  ownershipTreatmentChanges: boolean;
  /** Live report profit minus the same model re-run today with no change (state drift since the report; 0 right after a step). */
  drift: number;
}

/**
 * Weekly network result (route revenue less route costs) of the live model for a state, with no demand noise. Used to check
 * whether a change to the scheduler's steering (for example swapping two routes' ranking in an aircraft category) pays.
 */
export function networkWeeklyResult(state: SimState, day: Day = state.world.day): number {
  const r = evaluateLiveRoutes(liveInput(state, day, state.world.routes, () => 1));
  return (r.revenue - r.routeCosts) * 7;
}

/**
 * The live model's reports for the current day, with the demand noise of each route's last report (1 for a new route): the
 * figures the next daily step would show. The UI uses these for routes that have no report yet (opened today), so a new route
 * is shown on the same date, fleet, connection and cost basis as every other route and as the route editor's preview.
 */
export function modelRouteReports(state: SimState, day: Day = state.world.day): Record<Id, RouteReport> {
  return evaluateLiveRoutes(liveInput(state, day, state.world.routes, (r) => state.routeReports[r.id]?.demandScale ?? 1)).reports;
}

export function liveInput(state: SimState, day: Day, routes: readonly Route[], noise: (r: Route) => number): LiveModelInput {
  return {
    routes,
    fleet: state.world.fleet,
    airports: new Map(state.airports.map((a) => [a.id, a])),
    types: new Map(state.aircraftTypes.map((t) => [t.id, t])),
    day,
    notionalFleet: state.params.notionalFleet,
    homeHub: homeHubOf(state),
    rivals: state.rivals,
    prefs: plannerPrefs(state, day),
    farePolicies: state.world.farePolicies,
    hubs: playerHubs(state),
    serviceLevels: state.world.serviceLevels,
    amenity: amenityQualityOf(state),
    fuelSeed: fuelSeedOf(state),
    noise,
  };
}

const withPatch = (r: Route, p: RoutePatch): Route => ({
  ...r,
  fares: p.fares ?? r.fares,
  weeklyFrequency: p.weeklyFrequency ?? r.weeklyFrequency,
  typeId: p.typeId ?? r.typeId,
});

/**
 * "What happens if I change this route?" Runs the live model twice on the report's day, once as the network is and once with
 * `patch` applied to the route, with the same fleet, scheduler, rivals, hub traffic and demand noise as the daily step, and adds the
 * difference to the live report. So an unchanged patch equals the live report exactly, and a one-dollar fare change shows only
 * what that dollar does. Returns null for an unknown route.
 */
/** An existing route that a change would fly fewer round trips a week on (the scheduler takes its aircraft hours). */
export interface DisplacedRoute { routeId: Id; before: number; after: number }

/** Routes whose scheduled round trips fall between two runs of the live model, largest cut first. Notional fleets have no schedule. */
function displacedRoutes(base: LiveModelResult, next: LiveModelResult, skip?: Id): DisplacedRoute[] {
  const out: DisplacedRoute[] = [];
  for (const id of Object.keys(base.reports)) {
    if (id === skip) continue;
    const before = base.reports[id]!.scheduling?.scheduledFrequency;
    const after = next.reports[id]?.scheduling?.scheduledFrequency;
    if (before === undefined || after === undefined || after >= before) continue;
    out.push({ routeId: id, before, after });
  }
  return out.sort((x, y) => (y.before - y.after) - (x.before - x.after) || (x.routeId < y.routeId ? -1 : 1));
}

export function previewRoutePatch(state: SimState, routeId: Id, patch: RoutePatch): RoutePreview | null {
  const route = state.world.routes.find((r) => r.id === routeId);
  if (!route) return null;
  const live = state.routeReports[routeId];
  const day = live?.day ?? state.world.day;
  const noiseOf = (id: Id) => state.routeReports[id]?.demandScale ?? 1;
  const baseRoutes = state.world.routes;
  const patched = baseRoutes.map((r) => (r.id === routeId ? withPatch(r, patch) : r));
  const base = evaluateLiveRoutes(liveInput(state, day, baseRoutes, (r) => noiseOf(r.id)));
  const next = evaluateLiveRoutes(liveInput(state, day, patched, (r) => noiseOf(r.id)));
  const b = base.reports[routeId], n = next.reports[routeId];
  if (!b || !n) return null;
  const cur = live?.evaluation ?? b.evaluation;
  const sub = (f: (e: RouteEvaluation) => number) => f(n.evaluation) - f(b.evaluation);
  const delta = {
    profit: sub((e) => e.profit), revenue: sub((e) => e.revenue), costs: sub((e) => e.costs),
    loadFactor: sub((e) => e.loadFactor), passengersPerWeek: sub((e) => e.passengersPerWeek),
  };
  const current = figures(cur);
  const proposed: PreviewFigures = {
    ...figures(n.evaluation),
    profit: cur.profit + delta.profit, revenue: cur.revenue + delta.revenue, costs: cur.costs + delta.costs,
    loadFactor: Math.max(0, cur.loadFactor + delta.loadFactor), passengersPerWeek: Math.max(0, cur.passengersPerWeek + delta.passengersPerWeek),
    fuelCost: Math.max(0, fuelCostWeekly(cur) + sub(fuelCostWeekly)),
  };
  const others = Object.keys(base.reports)
    .filter((id) => id !== routeId && next.reports[id])
    .map((id) => ({ routeId: id, delta: next.reports[id]!.evaluation.profit - base.reports[id]!.evaluation.profit }))
    .filter((x) => Math.abs(x.delta) >= 1)
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
  return {
    routeId,
    day,
    source: live ? "live" : "model",
    current,
    proposed,
    delta,
    otherRoutesDelta: others.reduce((s, x) => s + x.delta, 0),
    otherRoutes: others.slice(0, 5),
    displaced: displacedRoutes(base, next, routeId),
    ownershipIncluded: (live ?? b).notionalFleet,
    ownershipTreatmentChanges: b.notionalFleet !== n.notionalFleet,
    drift: live ? live.evaluation.profit - b.evaluation.profit : 0,
  };
}

/** Preview of a route the player has not opened yet, added to the live network (fleet, rivals, hub traffic as in the daily step). */
export function previewNewRoute(state: SimState, draft: Omit<Route, "id">, day: Day = state.world.day, categoryId?: Id): {
  figures: PreviewFigures; ownershipIncluded: boolean; otherRoutesDelta: number; otherRoutes: { routeId: Id; delta: number }[];
  /** Existing routes that would fly fewer round trips a week once this one takes its aircraft hours. */
  displaced: DisplacedRoute[];
  /** What the scheduler would assign (null for a notional fleet): which owned aircraft would fly it, and how many round trips. */
  scheduling: RouteReport["scheduling"];
  /** Share of the planned round trips the fleet can fly. */
  operatedFraction: number;
  /** The frequency asked for, before any cap. */
  requestedFrequency: number;
  /** Most weekly round trips the origin hub's free block hours allow for this type (the requested figure when hours are not limiting, or with a notional fleet). */
  achievableFrequency: number;
  /** Block hours a week the requested frequency needs, and the hours free at the origin hub for this type. */
  hoursNeeded: number;
  hoursFree: number;
  /** True when the request exceeds what the hub can fly: `figures` are then for `achievableFrequency`, not the request. */
  capped: boolean;
} | null {
  const id = "__preview__";
  const noiseOf = (rid: Id) => state.routeReports[rid]?.demandScale ?? 1;
  const base = evaluateLiveRoutes(liveInput(state, day, state.world.routes, (r) => noiseOf(r.id)));
  // A route opened into an aircraft category is previewed as the scheduler would fly it: any aircraft of the category, the pool's hours.
  const cat = categoryId && state.planner?.categories?.[categoryId] ? categoryId : undefined;
  const withCat: SimState = cat ? { ...state, planner: { ...state.planner!, routeCategory: { ...(state.planner!.routeCategory ?? {}), [id]: cat } } } : state;
  const next = evaluateLiveRoutes(liveInput(withCat, day, [...state.world.routes, { ...draft, id }], (r) => noiseOf(r.id)));
  const rep = next.reports[id];
  if (!rep) return null;
  const typeHrs = routeHourSummary(state, draft.origin, draft.destination, draft.typeId, draft.weeklyFrequency);
  const pool = cat ? categoryBlockHours(state, cat, draft.origin) : null;
  const hrs = pool ? { needed: typeHrs.needed, free: pool.free } : typeHrs;
  const perFlight = draft.weeklyFrequency > 0 ? hrs.needed / draft.weeklyFrequency : 0;
  const hoursLimited = !state.params.notionalFleet && perFlight > 0 && hrs.needed > hrs.free + 1e-9;
  const achievable = hoursLimited ? Math.max(0, Math.floor((hrs.free + 1e-9) / perFlight)) : draft.weeklyFrequency;
  const others = Object.keys(base.reports)
    .filter((rid) => next.reports[rid])
    .map((rid) => ({ routeId: rid, delta: next.reports[rid]!.evaluation.profit - base.reports[rid]!.evaluation.profit }))
    .filter((x) => Math.abs(x.delta) >= 1)
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
  return {
    figures: figures(rep.evaluation), ownershipIncluded: rep.notionalFleet, scheduling: rep.scheduling, operatedFraction: rep.operatedFraction,
    requestedFrequency: draft.weeklyFrequency, achievableFrequency: achievable, hoursNeeded: hrs.needed, hoursFree: Math.max(0, hrs.free), capped: hoursLimited,
    otherRoutesDelta: others.reduce((s, x) => s + x.delta, 0), otherRoutes: others.slice(0, 5), displaced: displacedRoutes(base, next, id),
  };
}

/**
 * Highest weekly frequency, at most `draft.weeklyFrequency`, at which the route (new, or `routeId` when editing one) takes no round
 * trips from the player's other routes. Scheduler only (no demand model), so it is cheap enough to call on a click. 0 when even one
 * round trip would cut another route.
 */
export function protectedFrequency(state: SimState, draft: Omit<Route, "id">, opts: { routeId?: Id; categoryId?: Id; day?: Day } = {}): number {
  const id = opts.routeId ?? "__preview__";
  const day = opts.day ?? state.world.day;
  const cat = opts.categoryId && state.planner?.categories?.[opts.categoryId] ? opts.categoryId : undefined;
  const withCat: SimState = cat && !opts.routeId ? { ...state, planner: { ...state.planner!, routeCategory: { ...(state.planner!.routeCategory ?? {}), [id]: cat } } } : state;
  const others = state.world.routes.filter((r) => r.id !== id);
  const run = (rs: readonly Route[]) => {
    const inp = liveInput(withCat, day, rs, () => 1);
    return assign(rs, inp.fleet, { airports: inp.airports, types: inp.types, prefs: inp.prefs, homeHub: inp.homeHub });
  };
  // Editing a route compares with today's schedule (the route at its current frequency), as the preview's `displaced` does.
  const base = run(opts.routeId ? state.world.routes : others);
  const keeps = (f: number) => {
    const res = run([...others, { ...draft, id, weeklyFrequency: f }]);
    return others.every((r) => (res.routes[r.id]?.scheduledFrequency ?? 0) >= (base.routes[r.id]?.scheduledFrequency ?? 0));
  };
  for (let f = Math.max(0, Math.floor(draft.weeklyFrequency)); f >= 1; f--) if (keeps(f)) return f;
  return 0;
}

/** Weekly route profit by month of the year containing `day`, from the live model on the 15th of each month (no daily noise). */
export function seasonalRouteProfit(state: SimState, routeId: Id, day: Day, patch: RoutePatch = {}): { month: number; weekly: number; monthly: number }[] {
  const cal = dayToDate(day);
  const jan1 = Math.floor(day) - cal.dayOfYear;
  const routes = state.world.routes.map((r) => (r.id === routeId ? withPatch(r, patch) : r));
  let offset = 0;
  const out: { month: number; weekly: number; monthly: number }[] = [];
  for (let month = 0; month < 12; month++) {
    const dim = daysInMonth(cal.year, month);
    const d = jan1 + offset + 14;
    offset += dim;
    const res = evaluateLiveRoutes(liveInput(state, d, routes, () => 1));
    const weekly = res.reports[routeId]?.evaluation.profit ?? 0;
    out.push({ month, weekly, monthly: weekly * (dim / 7) });
  }
  return out;
}
