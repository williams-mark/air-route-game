import type { Aircraft, AircraftType, Airport, Day, Id, Route, SimEvent } from "@arg/contracts";
import { canFlyRoute } from "@arg/data";
import { airportEpoch, airportOpen, closureOf } from "../world/closures";
import { isEurope, regionGroupOf, TIERS, type RegionGroup } from "../world/regions";
import { runChoice, type Itinerary } from "../demand/choice";
import { benchmarkFareFor, outsideFor } from "../demand/fares";
import { baseWeeklyDemand, datedBaseWeekly, marketOnDay, segmentMap } from "../demand/market";
import { aircraftEquivalentFor, blockHours, evaluateRoute, isRangeFeasible, monthlyOwnershipUsd, type CabinInput } from "../finance/ledger";
import { marketJetAPriceUsdPerGallon, type FuelSeed } from "../finance/fuel";
import { OUTSTATION_PARAMS } from "../fleet/hubs";
import { defaultLayout } from "../fleet/layout";
import { distanceKm, simRunwayM } from "../geo";
import { makeRng, mixSeed } from "../rng";
import { buildRivals, DEFAULT_ROUTE_MODEL_CONFIG, ROUTE_CHOICE_PARAMS } from "../route/routeModel";
import { carriedShare } from "../route/rivalSizing";
import { dayToDate } from "../time/calendar";
import {
  ARCHETYPES, ENTRANT_NAME_POOL, RIVAL_PARAMS as RP, SCHEDULED_ENTRANTS, SCOPES, STARTING_RIVALS,
  EUROPE_LCC_TYPES, DIFFICULTY, WORLD_FIELD, type WorldIntensity, WORLD_NAME_FIRST, WORLD_NAME_SECOND,
  type ArchetypeSpec, type EntrantSpec,
} from "./config";
import type {
  Archetype, BankruptcyRecord, RivalAircraft, RivalAirline, RivalMemory, RivalNewsItem, RivalNewsKind, RivalRoute, RivalScope, RivalsState,
} from "./types";

// ---------------------------------------------------------------------------
// Home regions: where a rival looks for markets
// ---------------------------------------------------------------------------

const PACIFIC_STATES = new Set<string>(SCOPES.pacific.states);

/** The airline's search area. Airlines from older saves have none: the original West Coast field keeps the Pacific states, others their base country. */
export function scopeOf(air: Pick<RivalAirline, "scope" | "bases" | "archetype">, airports?: ReadonlyMap<string, Airport>): RivalScope {
  if (air.scope) return air.scope;
  if (air.archetype === "interisland") return SCOPES.hawaii;
  const baseAps = air.bases.map((b) => airports?.get(b)).filter((a): a is Airport => !!a);
  if (baseAps.length === 0 || baseAps.every((a) => a.country === "US" && PACIFIC_STATES.has(a.region))) return SCOPES.pacific;
  return baseAps[0]!.country === "US" ? SCOPES.us : SCOPES.europe;
}

/** True when the airport lies in the scope's home area. */
export function inScope(scope: RivalScope, a: Airport): boolean {
  if (scope.states && scope.states.length > 0) return a.country === "US" && scope.states.includes(a.region);
  if (scope.countries) return scope.countries.includes(a.country) || (scope.countries.includes("EUROPE") && isEurope(a));
  return true;
}

/** Intercontinental pair between the US and Europe. */
const crossAtlantic = (a: Airport, b: Airport) => (a.country === "US") !== (b.country === "US");
/** Shortest sector counted as transatlantic, and the longest candidate distance for such pairs (km). */
const TRANSATLANTIC_MIN_KM = 3500, TRANSATLANTIC_MAX_KM = 9500;
/** Candidates kept per (archetype, scope, base): the top markets by potential. Entry search works on this list, never on all airports. */
export const CANDIDATE_TOP_K = 60;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/**
 * Potential demand a new rival route is sized on: `baseWeeklyDemand` scaled down on pairs where most passengers drive
 * (carried share relative to the 0.8 an ordinary air market carries, capped at 1), so rivals do not fly empty on LAX-SAN.
 */
export function sizingDemand(ctx: RivalCtx, a: Airport, b: Airport): number {
  const dist = distanceKm(a, b);
  const m = marketOnDay(a, b, ctx.day);
  const share = carriedShare(a, b, dist, m.bySegment, benchmarkFareFor(a, b, dist), ROUTE_CHOICE_PARAMS);
  // Dated demand: the undated base is the 2015 market, so in a 1979 start every rival sized its routes on demand about 2.5 times
  // the real one, entered at its maximum frequency, flew at 38% load and found nothing that paid (probe, 12 Dec 2026: 43 of 50
  // Open skies airlines never flew).
  return datedBaseWeekly(a, b, ctx.day) * Math.min(1, share / 0.8);
}

export const marketKey = (a: string, b: string) => (a < b ? `${a}-${b}` : `${b}-${a}`);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function gauss(rng: () => number): number {
  const u = Math.max(1e-12, rng());
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export interface RivalCtx {
  airports: ReadonlyMap<string, Airport>;
  types: ReadonlyMap<string, AircraftType>;
  day: Day;
  year: number;
  rng: () => number;
  /** Player routes by market key, with the seats and fare they currently put in the market. */
  player: Map<string, { route: Route; seatsPerFlight: number; frequency: number }>;
  /** Demand multiplier for a pair today (the pandemic shock); absent = 1. */
  demandFactor?: (a: Airport, b: Airport) => number;
  /** The generated world field (RivalsState.field "world"): no synthetic one-stop rival, orders, outstations, fare policy. */
  world?: boolean;
  /** World field intensity (difficulty); absent = medium. */
  intensity?: WorldIntensity;
  /** World seed for the fuel market wobble (finance/fuel.ts): rivals pay the same price as the player. Absent = sourced path. */
  fuelSeed?: FuelSeed;
  /**
   * Airlines under an accepted deal waiting to close: they keep flying and pricing but make no network or fleet decisions, so what
   * closes is what the player agreed to (a cold review saw 22 aircraft and 18 routes in the deal, 29 and 20 at closing).
   */
  frozen?: ReadonlySet<string>;
}

/** Stricter of the data package's feasibility (`canFlyRoute`) and the ledger's own range/runway test. */
export function canServe(t: AircraftType, a: Airport, b: Airport): boolean {
  return canFlyRoute(t, a, b) && isRangeFeasible(distanceKm(a, b), t) && a.runwayM >= simRunwayM(t, distanceKm(a, b)) && b.runwayM >= simRunwayM(t, distanceKm(a, b));
}

const seatsFor = (spec: ArchetypeSpec, t: AircraftType) => Math.max(1, Math.floor(t.maxSeats * spec.seatDensity));

function cabinsOf(spec: ArchetypeSpec, seats: number, fare: number): CabinInput[] {
  const j = Math.round(seats * spec.premiumSeatShare);
  const out: CabinInput[] = [];
  if (j > 0) out.push({ cls: "J", seats: j, fare: fare * spec.premiumFareMult });
  out.push({ cls: "Y", seats: seats - j, fare });
  return out;
}

const typeAvailable = (t: AircraftType, year: number, owned: boolean) =>
  t.introYear <= year && (owned || t.endYear === null || t.endYear >= year - 14);

const monthlyLease = (t: AircraftType) => monthlyOwnershipUsd(t);
const weeklyLease = (t: AircraftType) => (monthlyLease(t) * 12) / 52 + RP.aircraftOverheadPerDay * 7;

function blockMin(dist: number, speedKmh: number) {
  return ((dist * 1.04) / (speedKmh * 0.93) + 0.5) * 60;
}

// ---------------------------------------------------------------------------
// Itineraries and market evaluation (same demand model, same ledger as the player)
// ---------------------------------------------------------------------------

export function rivalItinerary(air: RivalAirline, rt: RivalRoute, dist: number, t: AircraftType): Itinerary {
  const id = `rv:${air.id}:${marketKey(rt.origin, rt.destination)}`;
  return {
    id, carrier: air.id, fare: rt.fare, quality: ARCHETYPES[air.archetype].quality, marketDistanceKm: dist,
    legs: [{
      id, origin: rt.origin, destination: rt.destination, distanceKm: dist, blockMin: blockMin(dist, t.cruiseKmh),
      weeklyFrequency: rt.frequency, weeklySeats: rt.frequency * rt.seatsPerFlight,
    }],
  };
}

export interface RouteResult {
  passengers: number;
  revenue: number;
  /** Route-level costs from the ledger, no aircraft ownership. */
  costs: number;
  profit: number;
  loadFactor: number;
  seats: number;
  /** Fractional ownership + aircraft overhead + indirect costs for this route (used for decisions). */
  ownership: number;
}

interface Entry { air: RivalAirline; route: RivalRoute }

function playerItinerary(ctx: RivalCtx, key: string, a: Airport, b: Airport, dist: number): Itinerary | null {
  const p = ctx.player.get(key);
  if (!p || p.frequency <= 0) return null;
  const t = ctx.types.get(p.route.typeId);
  if (!t) return null;
  const id = `player:${p.route.id}`;
  return {
    id, carrier: "player", fare: p.route.fares.Y, quality: 0.5, marketDistanceKm: dist,
    legs: [{
      id, origin: a.id, destination: b.id, distanceKm: dist, blockMin: blockMin(dist, t.cruiseKmh),
      weeklyFrequency: p.frequency, weeklySeats: p.frequency * p.seatsPerFlight,
    }],
  };
}

/** Evaluate every rival entry in one market (plus the player and the synthetic one-stop) with the shared choice model. */
export function evaluateMarket(ctx: RivalCtx, a: Airport, b: Airport, entries: Entry[]): Map<RivalRoute, RouteResult> {
  const dist = distanceKm(a, b);
  const key = marketKey(a.id, b.id);
  const market = marketOnDay(a, b, ctx.day);
  const shock = ctx.demandFactor ? ctx.demandFactor(a, b) : 1;
  const demand = segmentMap((s) => market.bySegment[s] * shock);
  const its: Itinerary[] = [];
  const index: (RivalRoute | null)[] = [];
  const pl = playerItinerary(ctx, key, a, b, dist);
  if (pl) { its.push(pl); index.push(null); }
  const live: Entry[] = [];
  for (const e of entries) {
    const t = ctx.types.get(e.route.typeId);
    if (!t) continue;
    its.push(rivalItinerary(e.air, e.route, dist, t));
    index.push(e.route);
    live.push(e);
  }
  if (!ctx.world) {
    for (const c of buildRivals(a, b, dist, market, DEFAULT_ROUTE_MODEL_CONFIG).filter((i) => i.id.startsWith("conn:"))) {
      its.push(c); index.push(null);
    }
  }
  const choice = runChoice({
    demand, itineraries: its,
    outside: outsideFor(a, b, dist),
    params: ROUTE_CHOICE_PARAMS,
  });
  const out = new Map<RivalRoute, RouteResult>();
  index.forEach((rt, i) => {
    if (!rt) return;
    const air = live.find((e) => e.route === rt)!.air;
    const t = ctx.types.get(rt.typeId)!;
    const spec = ARCHETYPES[air.archetype];
    const pax = choice.itineraries[i]!.passengers;
    const ev = evaluateRoute({
      origin: a, destination: b, aircraft: t, day: ctx.day, fuelSeed: ctx.fuelSeed, weeklyFrequency: rt.frequency,
      cabins: cabinsOf(spec, rt.seatsPerFlight, rt.fare), weeklyPassengers: 2 * pax, ownership: "excluded",
    });
    out.set(rt, {
      passengers: pax, revenue: ev.revenue, costs: ev.costs, profit: ev.profit, loadFactor: ev.loadFactor,
      seats: ev.seatsPerWeek,
      ownership: aircraftEquivalentFor(dist, t, rt.frequency) * weeklyLease(t) + ev.revenue * indirectPct(air),
    });
  });
  return out;
}

// ---------------------------------------------------------------------------
// Fleet
// ---------------------------------------------------------------------------

function needByType(air: RivalAirline, ctx: RivalCtx): Map<string, number> {
  const need = new Map<string, number>();
  for (const r of [...air.routes, ...(air.pending ?? [])]) {
    const t = ctx.types.get(r.typeId);
    const a = ctx.airports.get(r.origin);
    const b = ctx.airports.get(r.destination);
    if (!t || !a || !b) continue;
    need.set(r.typeId, (need.get(r.typeId) ?? 0) + aircraftEquivalentFor(distanceKm(a, b), t, r.frequency) * RP.fleetSpareFactor);
  }
  return need;
}

const ownedCount = (air: RivalAirline, typeId: string) => air.fleet.reduce((n, f) => n + (f.typeId === typeId ? 1 : 0), 0);

/** Aircraft still to be leased per type for the current routes. */
function shortfall(air: RivalAirline, ctx: RivalCtx): Map<string, number> {
  const out = new Map<string, number>();
  for (const [typeId, need] of needByType(air, ctx)) {
    const gap = Math.ceil(need - 1e-9) - ownedCount(air, typeId);
    if (gap > 0) out.set(typeId, gap);
  }
  return out;
}

export function weeklyFixed(air: RivalAirline, ctx: RivalCtx): number {
  let c = ARCHETYPES[air.archetype].corporateOverheadPerDay * 7;
  for (const f of air.fleet) {
    const t = ctx.types.get(f.typeId);
    if (t) c += weeklyLease(t);
  }
  return c;
}

function acquire(air: RivalAirline, ctx: RivalCtx, typeId: string, count: number, age?: number) {
  const t = ctx.types.get(typeId)!;
  const inProd = t.endYear === null || t.endYear >= ctx.year;
  for (let i = 0; i < count; i++) {
    const years = age ?? (inProd ? ctx.rng() * 2.5 : 5 + ctx.rng() * 9);
    air.fleet.push({ id: `${air.id}-ac${++air.nextAircraft}`, typeId, ageDays: Math.round(years * 365) });
    air.cash -= RP.depositMonths * monthlyLease(t);
  }
}

function releaseSurplus(air: RivalAirline, ctx: RivalCtx): number {
  let released = 0;
  const need = needByType(air, ctx);
  for (const typeId of [...new Set(air.fleet.map((f) => f.typeId))].sort(cmp)) {
    const keep = Math.ceil((need.get(typeId) ?? 0) - 1e-9);
    const mine = air.fleet.filter((f) => f.typeId === typeId).sort((x, y) => y.ageDays - x.ageDays || cmp(x.id, y.id));
    const surplus = mine.length - keep;
    for (let i = 0; i < surplus; i++) {
      const gone = mine[i]!;
      air.fleet = air.fleet.filter((f) => f !== gone);
      // Returning a lease early forfeits the deposit and pays a termination charge.
      air.cash -= RP.earlyReturnMonths * monthlyLease(ctx.types.get(typeId)!);
      released++;
    }
  }
  return released;
}

/** Can the airline lease what a change needs and still keep its cash reserve? */
function canAffordGrowth(air: RivalAirline, ctx: RivalCtx): boolean {
  const spec = ARCHETYPES[air.archetype];
  let deposit = 0;
  for (const [typeId, n] of shortfall(air, ctx)) deposit += n * RP.depositMonths * monthlyLease(ctx.types.get(typeId)!);
  return air.cash - deposit >= spec.reserveWeeks * weeklyFixed(air, ctx) && air.lossWeeks < 8;
}

// ---------------------------------------------------------------------------
// News and notices
// ---------------------------------------------------------------------------

interface Sink {
  news: RivalNewsItem[];
  notices: SimEvent[];
}

function emit(ctx: RivalCtx, sink: Sink, air: RivalAirline, kind: RivalNewsKind, text: string, extra: Partial<RivalNewsItem> = {}, up = true) {
  const playerMarket = extra.origin && extra.destination ? ctx.player.has(marketKey(extra.origin, extra.destination)) : false;
  sink.news.push({ day: ctx.day, kind, rivalId: air.id, rivalName: air.name, playerMarket, text, ...extra });
  // The notice says what the move means for the player's own route; the news item keeps the plain report.
  const note = playerMarket ? PLAYER_MARKET_NOTE[kind]?.(`${extra.origin}-${extra.destination}`, up) : undefined;
  if (playerMarket || kind === "bankrupt" || kind === "launch") sink.notices.push({ kind: "notice", day: ctx.day, text: note ? `${text} ${note}` : text });
}

/** One sentence per move on a route the player flies: what it does to the player. */
const PLAYER_MARKET_NOTE: Partial<Record<RivalNewsKind, (pair: string, up: boolean) => string>> = {
  enter: (p) => `It now competes on your ${p}: expect fewer passengers there.`,
  exit: (p) => `Its passengers on your ${p} are yours to win: consider more flights.`,
  fareCut: (p) => `Your ${p} may lose passengers unless you match or add service.`,
  frequency: (p, up) => (up ? `More competition on your ${p}: expect fewer passengers there.` : `Less competition on your ${p}: expect more passengers there.`),
};

// ---------------------------------------------------------------------------
// Aircraft choice and route creation
// ---------------------------------------------------------------------------

function chooseType(ctx: RivalCtx, air: RivalAirline, a: Airport, b: Airport, targetSeats: number): AircraftType | null {
  const spec = ARCHETYPES[air.archetype];
  const dist = distanceKm(a, b);
  const owned = new Set(air.fleet.map((f) => f.typeId));
  const prefs = air.typePrefs ?? (air.scope?.world ? worldTypePrefs(ctx, air.archetype) : spec.types);
  const opts: AircraftType[] = [];
  for (const id of prefs) {
    const t = ctx.types.get(id);
    if (!t || !typeAvailable(t, ctx.year, owned.has(id))) continue;
    if (t.widebody && dist < 2500) continue;
    if (!canServe(t, a, b)) continue;
    opts.push(t);
  }
  if (opts.length === 0) return null;
  const good = opts.filter((t) => Math.ceil(targetSeats / seatsFor(spec, t)) >= spec.minFrequency);
  if (good.length === 0) return opts.sort((x, y) => seatsFor(spec, x) - seatsFor(spec, y) || cmp(x.id, y.id))[0]!;
  // Long thick sectors go to widebodies; otherwise the archetype's preference order decides, owned types first.
  const wide = dist > 3200 ? good.filter((t) => t.widebody) : [];
  const pool = wide.length > 0 ? wide : good;
  if (air.scope?.world) {
    // World field: no stand-ins carry the rest of the market, so pick the smallest type that reaches the target within the
    // archetype's entry frequency (else the largest), owned types first among equals.
    const fitsFreq = pool.filter((t) => Math.ceil(targetSeats / seatsFor(spec, t)) <= spec.maxEntryFrequency);
    const bySeats = (x: AircraftType, y: AircraftType) => seatsFor(spec, x) - seatsFor(spec, y) || Number(owned.has(y.id)) - Number(owned.has(x.id)) || cmp(x.id, y.id);
    return fitsFreq.length > 0 ? fitsFreq.sort(bySeats)[0]! : pool.sort(bySeats)[pool.length - 1]!;
  }
  const rank = (t: AircraftType) => prefs.indexOf(t.id);
  return pool.sort((x, y) => Number(owned.has(y.id)) - Number(owned.has(x.id)) || rank(x) - rank(y) || cmp(x.id, y.id))[0]!;
}

function otherFares(ctx: RivalCtx, all: Map<string, Entry[]>, key: string, except: RivalAirline | null): number[] {
  const f: number[] = [];
  for (const e of all.get(key) ?? []) if (e.air !== except) f.push(e.route.fare);
  const p = ctx.player.get(key);
  if (p) f.push(p.route.fares.Y);
  return f;
}

function marketIndex(rivals: RivalsState): Map<string, Entry[]> {
  const m = new Map<string, Entry[]>();
  for (const air of rivals.airlines) {
    if (air.status !== "active") continue;
    for (const route of air.routes) {
      const k = marketKey(route.origin, route.destination);
      const l = m.get(k);
      if (l) l.push({ air, route }); else m.set(k, [{ air, route }]);
    }
  }
  return m;
}

function makeRoute(ctx: RivalCtx, air: RivalAirline, a: Airport, b: Airport, t: AircraftType, freq: number, fare: number): RivalRoute {
  const spec = ARCHETYPES[air.archetype];
  return {
    id: `${air.id}:${air.nextRoute++}`, origin: a.id, destination: b.id, typeId: t.id, frequency: freq,
    seatsPerFlight: seatsFor(spec, t), baseFare: fare, fare, announcedFare: fare, enteredDay: ctx.day,
    profitHist: [], loadFactor: 0, revenue: 0, margin: 0, badQuarters: 0, baselineFrequency: freq, lastNoticeDay: -999,
  };
}

function quietMemory(ctx: RivalCtx, aggressor: string): RivalMemory {
  return { sinceDay: ctx.day, untilDay: ctx.day, maxUntilDay: ctx.day, aggressor, aggressorFare: 0, active: false, nextEpisodeDay: ctx.day };
}

/** Price/frequency plan for entering a market: sized to the airline's target share, priced against the field. */
function planEntry(ctx: RivalCtx, air: RivalAirline, all: Map<string, Entry[]>, a: Airport, b: Airport, freqOverride?: number) {
  const spec = ARCHETYPES[air.archetype];
  const dist = distanceKm(a, b);
  const base = sizingDemand(ctx, a, b);
  const share = air.scope?.world ? WORLD_FIELD.entryShare[air.archetype] * (ctx.intensity ?? DIFFICULTY.medium.intensity).entryShareScale : spec.entryShare;
  const target = (share * base) / RP.targetLoadFactor;
  const t = chooseType(ctx, air, a, b, target);
  if (!t) return null;
  const seats = seatsFor(spec, t);
  const wanted = Math.min(spec.maxEntryFrequency, Math.max(spec.minFrequency, Math.ceil(target / seats)));
  const freq = freqOverride ?? wanted;
  const bench = benchmarkFareFor(a, b, dist);
  let fare = bench * spec.fareFactor * (air.fareLevel ?? 1);
  const others = otherFares(ctx, all, marketKey(a.id, b.id), air);
  if (air.archetype === "lcc" && others.length > 0) fare = Math.min(fare, Math.min(...others) * 0.94);
  fare = Math.max(fare, bench * spec.floorFareFactor);
  return { t, freq, wanted, fare };
}

/**
 * Frequencies an entry is tried at: the planned one, a middle one and the archetype's minimum. Two were not enough: GRU-MAD in 1979
 * loses money at the planned 7/wk and pays at 6 (probe, 12 Dec 2026).
 */
function entryFrequencies(planned: number, min: number): number[] {
  return [...new Set([planned, Math.max(min, Math.round(planned * 0.6)), min])].filter((f) => f <= planned);
}

function estimateEntry(ctx: RivalCtx, air: RivalAirline, all: Map<string, Entry[]>, a: Airport, b: Airport, t: AircraftType, freq: number, fare: number) {
  const spec = ARCHETYPES[air.archetype];
  const cand = makeRoute(ctx, air, a, b, t, freq, fare);
  air.nextRoute--; // candidate only
  const entries = [...(all.get(marketKey(a.id, b.id)) ?? []), { air, route: cand }];
  const res = evaluateMarket(ctx, a, b, entries).get(cand);
  if (!res) return null;
  const trueProfit = res.profit - res.ownership;
  const noise = air.optimism + gauss(ctx.rng) * spec.estimateNoise;
  const est = trueProfit + res.revenue * noise;
  return { est, estMargin: res.revenue > 0 ? est / res.revenue : -1, trueProfit, res };
}

interface Cand { b: Airport; demand: number }
const baseCandCache = new WeakMap<Airport, Map<string, Cand[]>>();

/**
 * The best markets from one base for this archetype and scope, by potential demand, computed once per (archetype, scope, base,
 * airport-closure epoch) and pruned to the top `CANDIDATE_TOP_K`. Everything that depends on the airline's own state (routes it
 * already flies, markets it left) is filtered afterwards by `candidatePairs`.
 */
function baseCandidates(ctx: RivalCtx, air: RivalAirline, a: Airport): Cand[] {
  const spec = ARCHETYPES[air.archetype];
  const scope = scopeOf(air, ctx.airports);
  const key = `${air.archetype}|${(scope.states ?? []).join(",")}/${(scope.countries ?? []).join(",")}${scope.transatlantic ? "T" : ""}${scope.world ? "W" : ""}|${airportEpoch(ctx.day)}`;
  let byKey = baseCandCache.get(a);
  if (!byKey) baseCandCache.set(a, (byKey = new Map()));
  const hit = byKey.get(key);
  if (hit) return hit;
  const c = spec.candidate;
  const out: Cand[] = [];
  for (const b of ctx.airports.values()) {
    if (b.id === a.id || !airportOpen(b.id, ctx.day)) continue;
    const across = !scope.world && crossAtlantic(a, b);
    if (across) {
      if (!scope.transatlantic || c.interislandOnly) continue;
    } else if (!inScope(scope, b)) continue;
    if (c.interislandOnly && !(a.region === "HI" && b.region === "HI")) continue;
    if (!c.interislandOnly && air.archetype !== "legacy" && air.archetype !== "regional" && a.region === "HI" && b.region === "HI") continue;
    if (b.metroPopulation < c.minMetro || b.slotsPerHour < c.minSlots) continue;
    const d = distanceKm(a, b);
    const maxKm = scope.world && air.archetype === "legacy" ? WORLD_FIELD.legacyMaxKm : c.maxKm;
    if (across ? d < TRANSATLANTIC_MIN_KM || d > TRANSATLANTIC_MAX_KM || air.archetype !== "legacy" : d < c.minKm || d > maxKm) continue;
    const demand = baseWeeklyDemand(a, b, undefined, ctx.day);
    if (demand < c.minDemand) continue;
    out.push({ b, demand });
  }
  out.sort((x, y) => y.demand - x.demand || cmp(x.b.id, y.b.id));
  out.length = Math.min(out.length, CANDIDATE_TOP_K);
  byKey.set(key, out);
  return out;
}

/** Entry candidates for an airline: the pruned per-base lists merged, minus what it already flies or recently left, best potential first. */
export function candidatePairs(ctx: RivalCtx, air: RivalAirline, limit = 14): { a: Airport; b: Airport; demand: number }[] {
  const have = new Set(air.routes.map((r) => marketKey(r.origin, r.destination)));
  const out: { a: Airport; b: Airport; demand: number }[] = [];
  const seen = new Set<string>();
  for (const baseId of air.bases) {
    const a = ctx.airports.get(baseId);
    if (!a || !airportOpen(a.id, ctx.day)) continue;
    for (const { b, demand } of baseCandidates(ctx, air, a)) {
      const k = marketKey(a.id, b.id);
      // No entry means never left: compare with -Infinity, not day 0, which is still ahead in a campaign that starts before 2015.
      if (have.has(k) || seen.has(k) || (air.exitedUntil[k] ?? -Infinity) > ctx.day) continue;
      seen.add(k);
      out.push({ a, b, demand });
    }
  }
  return out.sort((x, y) => y.demand - x.demand || cmp(marketKey(x.a.id, x.b.id), marketKey(y.a.id, y.b.id))).slice(0, limit);
}

/** Quarterly route entries: evaluate candidate markets with a noisy profit estimate and enter the best ones. */
function considerEntries(
  ctx: RivalCtx, air: RivalAirline, rivals: RivalsState, sink: Sink, maxNew: number, relaxed: boolean,
  only?: { a: Airport; b: Airport }[], why = "",
): number {
  const spec = ARCHETYPES[air.archetype];
  const maxRoutes = air.maxRoutes ?? spec.maxRoutes;
  if (air.routes.length >= maxRoutes) return 0;
  const all = marketIndex(rivals);
  const scored: { a: Airport; b: Airport; plan: NonNullable<ReturnType<typeof planEntry>>; est: number; margin: number }[] = [];
  for (const c of only ?? candidatePairs(ctx, air)) {
    const plan = planEntry(ctx, air, all, c.a, c.b);
    if (!plan) continue;
    let best: { est: number; margin: number; freq: number } | null = null;
    const freqs = entryFrequencies(plan.freq, spec.minFrequency);
    for (const f of freqs) {
      const e = estimateEntry(ctx, air, all, c.a, c.b, plan.t, f, plan.fare);
      if (e && (!best || e.est > best.est)) best = { est: e.est, margin: e.estMargin, freq: f };
    }
    if (best) scored.push({ a: c.a, b: c.b, plan: { ...plan, freq: best.freq }, est: best.est, margin: best.margin });
  }
  scored.sort((x, y) => y.est - x.est || cmp(marketKey(x.a.id, x.b.id), marketKey(y.a.id, y.b.id)));
  let entered = 0;
  for (const s of scored) {
    if (entered >= maxNew || air.routes.length >= maxRoutes) break;
    const ok = relaxed ? s.est > 0 : s.est >= spec.minEntryProfitPerWeek && s.margin >= spec.minEntryMargin;
    if (!ok) continue;
    const route = makeRoute(ctx, air, s.a, s.b, s.plan.t, s.plan.freq, s.plan.fare);
    if (ctx.world && !withinStations(air, ctx, route)) { air.nextRoute--; continue; }
    if (ctx.world && !relaxed) {
      // World field: a new route needs aircraft. Fly it now if the fleet has them, else order them and open it on delivery.
      if ((air.pending?.length ?? 0) >= WORLD_FIELD.maxPending) { air.nextRoute--; continue; }
      (air.pending ??= []).push(route);
      if (!canAffordGrowth(air, ctx)) { air.pending.pop(); air.nextRoute--; continue; }
      if (openPendingIfFlyable(ctx, air, route, rivals, sink, why)) { entered++; continue; }
      const toOrder = (shortfall(air, ctx).get(route.typeId) ?? 0) - onOrder(air, route.typeId);
      if (toOrder > 0) placeOrder(ctx, sink, air, route.typeId, toOrder, ` for ${route.origin}-${route.destination}${why}`);
      entered++;
      continue;
    }
    air.routes.push(route);
    if (!relaxed && !canAffordGrowth(air, ctx)) { air.routes.pop(); air.nextRoute--; continue; }
    for (const [typeId, n] of shortfall(air, ctx)) acquire(air, ctx, typeId, n);
    openRoute(ctx, air, route, rivals, sink, why);
    entered++;
  }
  return entered;
}

/** Common bookkeeping when a route opens: memory, news and incumbents' reaction. */
function openRoute(ctx: RivalCtx, air: RivalAirline, route: RivalRoute, rivals: RivalsState, sink: Sink, why = "") {
  const key = marketKey(route.origin, route.destination);
  air.memory[key] ??= quietMemory(ctx, "self");
  const typeName = ctx.types.get(route.typeId)?.name ?? route.typeId;
  emit(ctx, sink, air, "enter", `${air.name} launches ${route.origin}-${route.destination}, ${route.frequency}/wk with ${typeName}${why}.`, {
    origin: route.origin, destination: route.destination, frequency: route.frequency, typeId: route.typeId,
  });
  for (const other of rivals.airlines) {
    if (other === air || other.status !== "active") continue;
    for (const r of other.routes) {
      if (marketKey(r.origin, r.destination) !== key) continue;
      startEpisode(ctx, other, key, r, air.id, route.fare, true);
    }
  }
}

function startEpisode(ctx: RivalCtx, air: RivalAirline, key: string, route: RivalRoute, aggressor: string, fare: number, force: boolean) {
  const spec = ARCHETYPES[air.archetype];
  const mem = air.memory[key];
  if (!force && mem && (mem.active || ctx.day < mem.nextEpisodeDay)) return;
  if (mem?.active) { mem.aggressor = aggressor; mem.aggressorFare = fare; mem.untilDay = Math.max(mem.untilDay, ctx.day + spec.memoryDays); return; }
  if (mem && ctx.day < mem.nextEpisodeDay) return;
  air.memory[key] = {
    sinceDay: ctx.day, untilDay: ctx.day + spec.memoryDays, maxUntilDay: ctx.day + 2 * spec.memoryDays,
    aggressor, aggressorFare: fare, active: true, nextEpisodeDay: ctx.day + 2 * spec.memoryDays + spec.cooldownDays,
  };
  route.baselineFrequency = route.frequency;
}

// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------

interface AirlineExtras { scope?: RivalScope; typePrefs?: string[]; maxRoutes?: number }

function newAirline(ctx: RivalCtx, id: string, name: string, archetype: Archetype, bases: string[], cash: number, extra: AirlineExtras = {}): RivalAirline {
  return {
    id, name, archetype, bases, ...(extra.scope ? { scope: extra.scope } : {}), ...(extra.typePrefs ? { typePrefs: extra.typePrefs } : {}),
    ...(extra.maxRoutes ? { maxRoutes: extra.maxRoutes } : {}), status: "active", foundedDay: ctx.day, bankruptDay: null, cash, initialCash: cash,
    fleet: [], routes: [], memory: {}, exitedUntil: {}, playerSeen: [...ctx.player.keys()], optimism: gauss(ctx.rng) * RP.optimismStd, lossWeeks: 0, negCashWeeks: 0,
    lastWeekProfit: 0, profit52: [], nextAircraft: 0, nextRoute: 0,
  };
}

export function makeContext(
  airports: ReadonlyMap<string, Airport>, types: ReadonlyMap<string, AircraftType>, day: Day, rng: () => number,
  playerRoutes: readonly Route[], opFraction: (id: Id) => number = () => 1, seatsOf: (r: Route) => number = () => 0,
  demandFactor?: (a: Airport, b: Airport) => number,
): RivalCtx {
  const player = new Map<string, { route: Route; seatsPerFlight: number; frequency: number }>();
  for (const r of playerRoutes) {
    const t = types.get(r.typeId);
    const seats = seatsOf(r) || (t ? Math.floor(t.maxSeats * 0.86) : 0);
    player.set(marketKey(r.origin, r.destination), { route: r, seatsPerFlight: seats, frequency: r.weeklyFrequency * opFraction(r.id) });
  }
  return { airports, types, day, year: dayToDate(day).year, rng, player, demandFactor };
}

/**
 * The player's starting position, which every world airline copies (owner, 20 Dec 2026: "all competitors should start in a similar
 * situation to the player with equivalent starting conditions"): the same opening cash, about the same number of routes, and no
 * more aircraft than the player has.
 */
export interface EqualStart { cashUsd: number; routes: number; fleet: number }

/** World field options at creation: difficulty intensity, the player's home hub (for WorldIntensity.homeRivals) and start. */
export interface WorldOptions { intensity?: WorldIntensity; homeHub?: Id; start?: EqualStart }

/** Build the 2015 field. Deterministic in `seed`. */
export function createRivals(
  airports: readonly Airport[], types: readonly AircraftType[], seed: number, playerRoutes: readonly Route[] = [], day: Day = 0,
  field: "classic" | "world" = "classic",
  world: WorldOptions = {},
): RivalsState {
  if (field === "world") return createWorldRivals(airports, types, seed, playerRoutes, day, world);
  const ctx = makeContext(new Map(airports.map((a) => [a.id, a])), new Map(types.map((t) => [t.id, t])), day, makeRng(mixSeed(seed, 0x21fa15)), playerRoutes);
  ctx.fuelSeed = seed;
  const state: RivalsState = { airlines: [], news: [], launchedEntrants: [], nextAirline: 0, originDay: day };
  for (const spec of STARTING_RIVALS) {
    const air = newAirline(ctx, spec.id, spec.name, spec.archetype, spec.bases, spec.cash, spec);
    const as = ARCHETYPES[spec.archetype];
    for (const [o, d, share] of spec.routes) {
      const a = ctx.airports.get(o);
      const b = ctx.airports.get(d);
      if (!a || !b) continue;
      const target = (share * sizingDemand(ctx, a, b)) / RP.targetLoadFactor;
      const t = chooseType(ctx, air, a, b, target);
      if (!t) continue;
      const bench = benchmarkFareFor(a, b);
      const freq = Math.min(as.maxFrequency, Math.max(4, Math.ceil(target / seatsFor(as, t))));
      air.routes.push(makeRoute(ctx, air, a, b, t, freq, bench * as.fareFactor));
      acquireForSetup(air, ctx);
      air.memory[marketKey(o, d)] = quietMemory(ctx, "self");
    }
    state.airlines.push(air);
    if (spec.seedRoutes) seedNetwork(ctx, state, air, spec.seedRoutes);
    for (const r of air.routes) air.memory[marketKey(r.origin, r.destination)] ??= quietMemory(ctx, "self");
  }
  state.nextAirline = state.airlines.length;
  return state;
}

/**
 * Build a starting network procedurally: walk the candidate markets from the bases in order of potential and open each one that the
 * true (noise-free) economics say pays, until `count` routes. Deterministic; shares the market with airlines already in `state`.
 */
function seedNetwork(ctx: RivalCtx, state: RivalsState, air: RivalAirline, count: number, fleetCap = Infinity) {
  const all = marketIndex(state);
  const spec = ARCHETYPES[air.archetype];
  for (const c of candidatePairs(ctx, air, count * 3)) {
    if (air.routes.length >= count) break;
    const plan = planEntry(ctx, air, all, c.a, c.b);
    if (!plan) continue;
    // The first frequency that pays, largest first.
    let route: RivalRoute | null = null;
    for (const f of entryFrequencies(plan.freq, spec.minFrequency)) {
      const cand = makeRoute(ctx, air, c.a, c.b, plan.t, f, plan.fare);
      air.nextRoute--;
      const res = evaluateMarket(ctx, c.a, c.b, [...(all.get(marketKey(c.a.id, c.b.id)) ?? []), { air, route: cand }]).get(cand);
      if (res && res.profit - res.ownership > 0) { route = cand; break; }
    }
    if (!route) continue;
    if (!fitsFleetCap(air, ctx, route, fleetCap)) continue;
    air.nextRoute++;
    air.routes.push(route);
    const k = marketKey(c.a.id, c.b.id);
    (all.get(k) ?? all.set(k, []).get(k)!).push({ air, route });
    acquireForSetup(air, ctx);
    air.memory[k] = quietMemory(ctx, "self");
  }
}

/** True when the airline can fly `route` as well as its routes without its fleet passing `cap` aircraft. */
function fitsFleetCap(air: RivalAirline, ctx: RivalCtx, route: RivalRoute, cap: number): boolean {
  if (!Number.isFinite(cap)) return true;
  air.routes.push(route);
  const extra = [...shortfall(air, ctx).values()].reduce((t, n) => t + n, 0);
  air.routes.pop();
  return air.fleet.length + extra <= cap;
}

function acquireForSetup(air: RivalAirline, ctx: RivalCtx) {
  const spec = ARCHETYPES[air.archetype];
  for (const [typeId, n] of shortfall(air, ctx)) {
    for (let i = 0; i < n; i++) acquire(air, ctx, typeId, 1, (1 + ctx.rng() * (spec.maxAgeYears * 0.45)));
  }
}

// ---------------------------------------------------------------------------
// Weekly step
// ---------------------------------------------------------------------------

export interface RivalStepResult {
  rivals: RivalsState;
  bankruptcies: BankruptcyRecord[];
  notices: SimEvent[];
}

function launchAirline(
  ctx: RivalCtx, rivals: RivalsState, sink: Sink, spec: Pick<EntrantSpec, "id" | "name" | "archetype" | "bases" | "cash" | "initialRoutes" | "scope" | "typePrefs" | "maxRoutes">,
) {
  const air = newAirline(ctx, spec.id, spec.name, spec.archetype, spec.bases, spec.cash, spec);
  air.optimism += RP.startupOptimism;
  rivals.airlines.push(air);
  rivals.nextAirline++;
  emit(ctx, sink, air, "launch", `New airline ${air.name} (${ARCHETYPES[air.archetype].label.toLowerCase()}) launches from ${spec.bases.join("/")}.`);
  considerEntries(ctx, air, rivals, sink, spec.initialRoutes, true);
  for (const k of Object.keys(air.memory)) air.memory[k]!.nextEpisodeDay = ctx.day + 30;
}

/**
 * Airports that have closed (world/closures.ts): routes touching them stop, a closed base moves to its successor if the data has one
 * (TXL/SXF to BER) or else to the biggest open airport of the airline's scope that is not already a base.
 */
function applyAirportClosures(ctx: RivalCtx, rivals: RivalsState, sink: Sink) {
  for (const air of rivals.airlines) {
    if (air.status !== "active") continue;
    const shut = air.routes.filter((r) => !airportOpen(r.origin, ctx.day) || !airportOpen(r.destination, ctx.day));
    for (const r of shut) {
      const id = !airportOpen(r.origin, ctx.day) ? r.origin : r.destination;
      air.routes = air.routes.filter((x) => x !== r);
      delete air.memory[marketKey(r.origin, r.destination)];
      emit(ctx, sink, air, "exit", `${air.name} stops flying ${r.origin}-${r.destination} (${id} has closed).`, { origin: r.origin, destination: r.destination });
    }
    if (shut.length > 0) releaseSurplus(air, ctx);
    if (air.bases.some((b) => !airportOpen(b, ctx.day))) {
      const scope = scopeOf(air, ctx.airports);
      const next: string[] = [];
      for (const b of air.bases) {
        if (airportOpen(b, ctx.day)) { next.push(b); continue; }
        const heir = closureOf(b)?.replacedBy;
        if (heir && ctx.airports.has(heir) && airportOpen(heir, ctx.day) && !air.bases.includes(heir) && !next.includes(heir)) { next.push(heir); continue; }
        const pick = [...ctx.airports.values()]
          .filter((a) => airportOpen(a.id, ctx.day) && inScope(scope, a) && !air.bases.includes(a.id) && !next.includes(a.id) && a.slotsPerHour >= 25)
          .sort((x, y) => y.metroPopulation - x.metroPopulation || cmp(x.id, y.id))[0];
        if (pick) next.push(pick.id);
      }
      air.bases = next;
    }
  }
}

function bankrupt(ctx: RivalCtx, air: RivalAirline, sink: Sink): BankruptcyRecord {
  const aircraft: Aircraft[] = air.fleet.map((f) => {
    const t = ctx.types.get(f.typeId)!;
    return {
      id: f.id, typeId: f.typeId, tailNumber: `N${f.id.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 6)}`, layout: defaultLayout(t),
      status: "active", ageDays: f.ageDays, hoursSinceCheck: { A: 0, B: 0, C: 0, D: 0 },
    };
  });
  const rec: BankruptcyRecord = {
    lotId: `lot-${air.id}`, airlineId: air.id, airlineName: air.name, archetype: air.archetype, day: ctx.day, aircraft,
    routes: air.routes.map((r) => ({ origin: r.origin, destination: r.destination, frequency: r.frequency, typeId: r.typeId })),
  };
  for (const r of air.routes) {
    emit(ctx, sink, air, "exit", `${air.name} withdraws from ${r.origin}-${r.destination} (ceasing operations).`, { origin: r.origin, destination: r.destination });
  }
  emit(ctx, sink, air, "bankrupt", `${air.name} has ceased operations; ${aircraft.length} aircraft are being released.`, { aircraft: aircraft.length });
  air.status = "bankrupt";
  air.bankruptDay = ctx.day;
  air.fleet = [];
  air.routes = [];
  air.memory = {};
  return rec;
}

/**
 * One weekly tick of every rival (call on days divisible by 7). Pure: clones the rival state.
 * `playerRoutes`/`opFraction`/`seatsOf` describe the player's current presence so rivals can see (and react to) it.
 */
export function stepRivalsWeek(
  input: RivalsState, ctx: RivalCtx, week: number, seed: number,
): RivalStepResult {
  const rivals = structuredClone(input);
  const sink: Sink = { news: [], notices: [] };
  const bankruptcies: BankruptcyRecord[] = [];

  // Scheduled entrants and (rare) random startups (classic field); the world field has its own startups.
  if (ctx.world) worldStartups(ctx, rivals, sink, week);
  for (const e of ctx.world ? [] : SCHEDULED_ENTRANTS) {
    if (rivals.launchedEntrants.includes(e.id)) continue;
    const jitter = Math.round((makeRng(mixSeed(seed, 0xe17a))() - 0.5) * 2 * e.jitterDays);
    if (ctx.day >= (rivals.originDay ?? 0) + Math.round(e.launchYear * 365.25) + jitter) {
      rivals.launchedEntrants.push(e.id);
      launchAirline(ctx, rivals, sink, e);
    }
  }
  if (!ctx.world && week > 0 && week % RP.yearWeeks === 0 && ctx.year >= RP.randomEntrantFromYear) {
    const active = rivals.airlines.filter((a) => a.status === "active").length;
    if (active < RP.maxActive && ctx.rng() < RP.randomEntrantChancePerYear) {
      const name = ENTRANT_NAME_POOL.find((n) => !rivals.airlines.some((a) => a.name === n));
      if (name) {
        // A random startup picks a home region (a US or a European one, in proportion to the number of big airports there) and two hubs in it.
        const big = [...ctx.airports.values()].filter((a) => (a.country === "US" || isEurope(a)) && airportOpen(a.id, ctx.day) && a.region !== "HI" && a.metroPopulation > 900_000 && (a.region === "CA" || a.slotsPerHour >= 30)).sort((x, y) => cmp(x.id, y.id));
        const first = big[Math.floor(ctx.rng() * big.length)]!;
        const home = big.filter((a) => (a.country === "US") === (first.country === "US"));
        const second = home[Math.floor(ctx.rng() * home.length)]!;
        const us = first.country === "US";
        launchAirline(ctx, rivals, sink, {
          id: `startup-${rivals.nextAirline}`, name, archetype: "lcc", bases: [...new Set([first.id, second.id])], cash: RP.entrantCash, initialRoutes: 3,
          scope: us ? SCOPES.us : SCOPES.europe, ...(us ? {} : { typePrefs: EUROPE_LCC_TYPES }),
        });
      }
    }
  }

  applyAirportClosures(ctx, rivals, sink);

  // 1. Market evaluation for every rival route, once.
  const all = marketIndex(rivals);
  const results = new Map<RivalRoute, RouteResult>();
  for (const [key, entries] of [...all.entries()].sort((x, y) => cmp(x[0], y[0]))) {
    const a = ctx.airports.get(entries[0]!.route.origin);
    const b = ctx.airports.get(entries[0]!.route.destination);
    if (!a || !b) continue;
    for (const [rt, res] of evaluateMarket(ctx, a, b, entries)) results.set(rt, res);
    void key;
  }

  rivals.airlines.forEach((air, idx) => {
    if (air.status !== "active") return;
    const spec = ARCHETYPES[air.archetype];

    // 2. Weekly P&L.
    let routeProfit = 0;
    for (const rt of air.routes) {
      const r = results.get(rt);
      if (!r) continue;
      routeProfit += r.profit - r.revenue * indirectPct(air);
      const net = r.profit - r.ownership;
      rt.profitHist.push(net);
      if (rt.profitHist.length > 13) rt.profitHist.shift();
      rt.loadFactor = r.loadFactor;
      rt.revenue = r.revenue;
      rt.margin = r.revenue > 0 ? net / r.revenue : -1;
    }
    const profit = routeProfit - weeklyFixed(air, ctx);
    air.cash += profit;
    air.lastWeekProfit = profit;
    air.profit52.push(profit);
    if (air.profit52.length > 52) air.profit52.shift();
    air.lossWeeks = profit < 0 ? air.lossWeeks + 1 : 0;
    air.negCashWeeks = air.cash < 0 ? air.negCashWeeks + 1 : 0;
    for (const f of air.fleet) f.ageDays += 7;

    // 3. Weekly pricing and memory.
    for (const rt of air.routes) updatePricing(ctx, sink, air, rt, all, spec);

    if (ctx.world) {
      receiveDeliveries(ctx, sink, air, rivals);
      // All decisions on the airline's own week of the cycle (assigned at set-up), so only a few airlines decide in any week.
      if (week > 0 && !ctx.frozen?.has(air.id) && week % (ctx.intensity ?? DIFFICULTY.medium.intensity).decisionCycleWeeks === (air.decisionWeek ?? 0)) {
        air.lastDecisionDay = ctx.day;
        monthly(ctx, sink, air, spec);
        quarterlyExits(ctx, sink, air, rivals, spec);
        if (air.cash > 0) considerEntries(ctx, air, rivals, sink, (ctx.intensity ?? DIFFICULTY.medium.intensity).entriesPerDecision, air.routes.length < 2);
        considerOutstation(ctx, sink, air);
        reviewFarePolicy(ctx, sink, air);
        if (ctx.day - (air.lastFleetDay ?? -Infinity) >= 364) { air.lastFleetDay = ctx.day; annualFleet(ctx, sink, air, spec); }
        enforceStations(ctx, air, spec);
      }
      return;
    }

    const live = week > 0 && !ctx.frozen?.has(air.id);
    const isMonth = live && (week + idx) % RP.monthWeeks === 0;
    const isQuarter = live && (week + 2 * idx) % RP.quarterWeeks === 0;
    const isYear = live && (week + 7 * idx) % RP.yearWeeks === 0;

    // 4. Monthly: frequency, shrink, dividends.
    if (isMonth) monthly(ctx, sink, air, spec);
    // 5. Quarterly: exits then entries.
    if (isQuarter) {
      quarterlyExits(ctx, sink, air, rivals, spec);
      if (air.cash > 0) considerEntries(ctx, air, rivals, sink, RP.entriesPerQuarter, air.routes.length < 2);
    }
    // 6. Annual: fleet.
    if (isYear) annualFleet(ctx, sink, air, spec);
  });

  // 6b. World field: rivals react within the week when the player cuts a market hard or leaves it.
  if (ctx.world) reactToPlayerCuts(ctx, rivals, sink);
  // 6c. A fuel shock brings every airline's frequency review forward (this week's results already carry the higher price).
  reviewFuelShock(ctx, rivals, sink);

  // 7. Insolvency.
  for (const air of rivals.airlines) {
    if (air.status !== "active") continue;
    if (air.negCashWeeks >= RP.bankruptNegCashWeeks || air.cash < -Math.max(air.initialCash, RP.bankruptDeepWeeksOfCost * weeklyFixed(air, ctx))) {
      bankruptcies.push(bankrupt(ctx, air, sink));
    }
  }

  rivals.news = [...rivals.news, ...sink.news].slice(-RP.newsLimit);
  return { rivals, bankruptcies, notices: sink.notices };
}

/** A fuel shock: the last 4 weeks' average price at least this far above the last 26 weeks' (finance/fuel.ts, seeded market price). */
export const FUEL_SHOCK_RISE = 0.15;
/** Days before an airline holds another fuel-shock review. */
export const FUEL_REVIEW_COOLDOWN_DAYS = 91;

/** Rise of the 4-week average fuel price over the 26-week average on `day` (0.2 = 20% above). Stateless: read from the index. */
export function fuelShockRise(day: number, seed: FuelSeed | undefined): number {
  let short = 0, long = 0;
  for (let w = 0; w < 26; w++) {
    const p = marketJetAPriceUsdPerGallon(day - 7 * w, seed);
    long += p;
    if (w < 4) short += p;
  }
  return short / 4 / (long / 26) - 1;
}

/**
 * Fuel-shock reviews (markets proposal): when fuel jumps FUEL_SHOCK_RISE above its half-year average, every active airline that
 * did not decide this week brings its monthly frequency review forward once, on this week's results (which already pay the
 * higher price), and pays no dividend for it. Cuts say "as fuel climbs". Each airline then waits FUEL_REVIEW_COOLDOWN_DAYS.
 * Archetypes differ through their own thresholds and estimate noise; nothing else is special-cased.
 */
function reviewFuelShock(ctx: RivalCtx, rivals: RivalsState, sink: Sink) {
  if (fuelShockRise(ctx.day, ctx.fuelSeed) < FUEL_SHOCK_RISE) return;
  for (const air of rivals.airlines) {
    if (air.status !== "active" || ctx.frozen?.has(air.id) || air.lastDecisionDay === ctx.day || (air.fuelReviewUntil ?? -Infinity) > ctx.day) continue;
    air.fuelReviewUntil = ctx.day + FUEL_REVIEW_COOLDOWN_DAYS;
    monthly(ctx, sink, air, ARCHETYPES[air.archetype], " as fuel climbs", true);
  }
}

/** A cut of at least this share of the player's weekly flights in a market (or an exit) triggers a rival review of that market. */
export const REACT_CUT_SHARE = 0.25;
/** Days before the same airline reacts again to a cut in the same market. */
export const REACT_COOLDOWN_DAYS = 91;

/**
 * Reactive reviews (deep dive on 8d01b88: rivals only moved on their own decision week, so a market the player abandoned stayed
 * empty for up to a cycle and nobody said why anything happened). Each week the player's planned frequency by market is compared with
 * last week's. A cut of REACT_CUT_SHARE or more, or an exit, brings forward one review of that market by one rival: an incumbent first
 * (busiest first), which adds about half the flights the player removed (in its own seats); else an airline based at either end,
 * which considers entering on the usual estimate and thresholds. Each airline then waits REACT_COOLDOWN_DAYS before reacting in that
 * market again. The news names the cause and always reaches the player, even after an exit. Deterministic: no random draws except
 * the entry estimate's usual noise.
 */
function reactToPlayerCuts(ctx: RivalCtx, rivals: RivalsState, sink: Sink) {
  const now: Record<string, number> = {};
  const seats: Record<string, number> = {};
  for (const [k, p] of ctx.player) { now[k] = p.route.weeklyFrequency; seats[k] = p.seatsPerFlight; }
  const before = rivals.playerFreq;
  rivals.playerFreq = now;
  if (!before) return;
  for (const k of Object.keys(before).sort()) {
    const was = before[k]!, is = now[k] ?? 0;
    if (was <= 0 || is > was * (1 - REACT_CUT_SHARE)) continue;
    const [o, d] = k.split("-") as [string, string];
    const a = ctx.airports.get(o), b = ctx.airports.get(d);
    if (!a || !b || !airportOpen(o, ctx.day) || !airportOpen(d, ctx.day)) continue;
    const cause = is === 0 ? "after you left the route" : "after you cut your service";
    const ready = (air: RivalAirline) => air.status === "active" && !ctx.frozen?.has(air.id) && (air.reactedUntil?.[k] ?? -Infinity) <= ctx.day && air.cash > 0;
    const incumbents = rivals.airlines
      .flatMap((air) => (ready(air) ? air.routes.filter((r) => marketKey(r.origin, r.destination) === k).map((rt) => ({ air, rt })) : []))
      .sort((x, y) => y.rt.frequency - x.rt.frequency || cmp(x.air.id, y.air.id));
    const based = rivals.airlines
      .filter((air) => ready(air) && !air.routes.some((r) => marketKey(r.origin, r.destination) === k) && (air.exitedUntil[k] ?? -Infinity) <= ctx.day)
      .filter((air) => !(air.pending ?? []).some((r) => marketKey(r.origin, r.destination) === k))
      .filter((air) => [...air.bases, ...(air.outstations ?? [])].some((id) => id === o || id === d))
      .sort((x, y) => cmp(x.id, y.id));
    const mark = (air: RivalAirline) => { (air.reactedUntil ??= {})[k] = ctx.day + REACT_COOLDOWN_DAYS; };
    const tell = (from: number) => {
      for (const n of sink.news.slice(from)) if (!n.playerMarket) sink.notices.push({ kind: "notice", day: ctx.day, text: n.text });
    };
    let acted = false;
    for (const { air, rt } of incumbents) {
      const spec = ARCHETYPES[air.archetype];
      if (rt.frequency >= spec.maxFrequency) continue;
      const from = sink.news.length;
      const prev = rt.frequency;
      const gapSeats = (was - is) * (seats[k] || rt.seatsPerFlight);
      rt.frequency = Math.min(spec.maxFrequency, prev + Math.max(1, Math.round((0.5 * gapSeats) / rt.seatsPerFlight)));
      if (!canAffordGrowth(air, ctx)) { rt.frequency = prev; continue; }
      // An incumbent flying from an outstation at its block-hour cap cannot add flights: let the next incumbent answer instead of
      // counting this one as the market's response (found with the equal-start field, 20 Dec 2026).
      if (!withinStations(air, ctx, rt)) { rt.frequency = prev; continue; }
      worldGrowthCheck(ctx, sink, air, rt, prev, ` ${cause}`);
      mark(air);
      if (rt.frequency > prev) {
        emit(ctx, sink, air, "frequency", `${air.name} adds ${rt.frequency - prev} weekly flights on ${rt.origin}-${rt.destination} ${cause}.`, {
          origin: rt.origin, destination: rt.destination, pct: Math.round(((rt.frequency - prev) / prev) * 100), frequency: rt.frequency,
        });
      }
      tell(from);
      acted = true;
      break;
    }
    if (acted) continue;
    for (const air of based) {
      const home = air.bases.includes(o) || (air.outstations ?? []).includes(o) ? { a, b } : { a: b, b: a };
      const from = sink.news.length;
      mark(air);
      const n = considerEntries(ctx, air, rivals, sink, 1, false, [home], ` ${cause}`);
      tell(from);
      if (n > 0) break;
    }
  }
}

function updatePricing(ctx: RivalCtx, sink: Sink, air: RivalAirline, rt: RivalRoute, all: Map<string, Entry[]>, spec: ArchetypeSpec) {
  const key = marketKey(rt.origin, rt.destination);
  const a = ctx.airports.get(rt.origin)!;
  const b = ctx.airports.get(rt.destination)!;
  const bench = benchmarkFareFor(a, b);
  const mySeats = rt.frequency * rt.seatsPerFlight;
  // Competitors with a meaningful share of seats.
  let low: number | null = null;
  let lowWho = "";
  for (const e of all.get(key) ?? []) {
    if (e.air === air) continue;
    if (e.route.frequency * e.route.seatsPerFlight < RP.undercutMinSeatShare * mySeats) continue;
    if (low === null || e.route.fare < low) { low = e.route.fare; lowWho = e.air.id; }
  }
  const pl = ctx.player.get(key);
  if (pl && pl.frequency * pl.seatsPerFlight >= RP.undercutMinSeatShare * mySeats && (low === null || pl.route.fares.Y < low)) {
    low = pl.route.fares.Y; lowWho = "player";
  }

  let mem = air.memory[key];
  if (!mem) mem = air.memory[key] = quietMemory(ctx, "self");
  // First sight of the player in this market counts as an entry; a player already present at set-up does not.
  if (pl && !air.playerSeen.includes(key)) {
    air.playerSeen.push(key);
    if (pl.frequency * pl.seatsPerFlight >= RP.undercutMinSeatShare * mySeats) startEpisode(ctx, air, key, rt, "player", pl.route.fares.Y, true);
    mem = air.memory[key]!;
  } else if (!pl && air.playerSeen.includes(key)) {
    air.playerSeen = air.playerSeen.filter((k) => k !== key);
  }
  const undercut = low !== null && low < rt.baseFare * (1 - RP.undercutThreshold);
  if (mem.active) {
    if (undercut && ctx.day > mem.untilDay - 7 && mem.untilDay < mem.maxUntilDay) mem.untilDay = Math.min(mem.maxUntilDay, mem.untilDay + 7);
    if (low !== null) mem.aggressorFare = low;
    if (ctx.day > mem.untilDay) mem.active = false;
  } else if (undercut && ctx.day >= mem.nextEpisodeDay) {
    startEpisode(ctx, air, key, rt, lowWho, low!, false);
    mem = air.memory[key]!;
  }

  if (mem.active) {
    const floor = Math.max(bench * spec.floorFareFactor, rt.baseFare * (1 - spec.maxFareCut));
    let target = low !== null ? Math.min(rt.baseFare, low * spec.matchFactor) : rt.baseFare;
    target = Math.max(target, floor);
    rt.fare += (target - rt.fare) * RP.fareStepPerWeek;
  } else {
    // Yield management on the base fare, then relax toward it.
    const lf = rt.loadFactor;
    if (rt.profitHist.length >= 2) {
      if (lf > RP.yieldHighLF) rt.baseFare *= 1 + RP.yieldUp;
      else if (lf < RP.yieldLowLF) rt.baseFare *= 1 - RP.yieldDown;
      rt.baseFare = Math.min(bench * spec.fareFactor * (air.fareLevel ?? 1) * (air.scope?.world ? WORLD_FIELD.fareCeiling : RP.fareCeiling), Math.max(bench * spec.floorFareFactor * 1.05, rt.baseFare));
    }
    rt.fare = rt.fare < rt.baseFare ? Math.min(rt.baseFare, rt.fare * (1 + RP.relaxPerWeek)) : rt.baseFare;
  }

  if (rt.fare > rt.announcedFare) rt.announcedFare = rt.fare;
  const pct = 1 - rt.fare / rt.announcedFare;
  if (pct >= RP.announceCutPct && ctx.day - rt.lastNoticeDay >= RP.announceCooldownDays) {
    const p = Math.round(pct * 100);
    emit(ctx, sink, air, "fareCut", `${air.name} cut ${rt.origin}-${rt.destination} fares ${p}%.`, {
      origin: rt.origin, destination: rt.destination, pct: p,
    });
    rt.announcedFare = rt.fare;
    rt.lastNoticeDay = ctx.day;
  }
}

function monthly(ctx: RivalCtx, sink: Sink, air: RivalAirline, spec: ArchetypeSpec, why = "", review = false) {
  // Dividends keep cash bounded (on the regular review only; a brought-forward review pays none).
  const cap = air.initialCash * RP.dividendCapMultiple;
  if (!review && air.cash > cap) air.cash -= (air.cash - cap) * RP.dividendShare;

  const fixed = weeklyFixed(air, ctx);
  const distressed = (air.cash < RP.distressWeeksOfCost * fixed && air.lossWeeks >= 8) || air.lossWeeks >= RP.distressLossWeeks;
  if (distressed) {
    // Staying power is finite: cut the worst routes and hand back the aircraft.
    const losers = air.routes
      .filter((r) => r.profitHist.length >= 4)
      .map((r) => ({ r, avg: r.profitHist.slice(-4).reduce((s, x) => s + x, 0) / Math.min(4, r.profitHist.length) }))
      .filter((x) => x.avg < 0)
      .sort((x, y) => x.avg - y.avg || cmp(x.r.id, y.r.id))
      .slice(0, RP.shrinkRoutesPerMonth);
    for (const { r } of losers) {
      air.routes = air.routes.filter((x) => x !== r);
      air.exitedUntil[marketKey(r.origin, r.destination)] = ctx.day + RP.reentryCooldownDays;
      emit(ctx, sink, air, "exit", `${air.name} withdraws from ${r.origin}-${r.destination}${why}.`, { origin: r.origin, destination: r.destination });
    }
    const released = releaseSurplus(air, ctx);
    if (losers.length > 0 || released > 0) {
      emit(ctx, sink, air, "shrink", `${air.name} is cutting back${why}: ${losers.length} route(s) closed, ${released} aircraft returned.`, { aircraft: released });
    }
    return;
  }

  for (const rt of air.routes) {
    if (ctx.day - rt.enteredDay < 56) continue;
    const lf = rt.loadFactor * (1 + gauss(ctx.rng) * 0.03);
    const margin = rt.margin + gauss(ctx.rng) * spec.estimateNoise * 0.5;
    const mem = air.memory[marketKey(rt.origin, rt.destination)];
    const before = rt.frequency;
    if (spec.freqResponse && mem?.active && rt.frequency < rt.baselineFrequency * 1.35 && rt.frequency < spec.maxFrequency) {
      rt.frequency += Math.max(1, Math.round(rt.frequency * 0.1));
      if (!canAffordGrowth(air, ctx)) rt.frequency = before;
      else if (ctx.world) worldGrowthCheck(ctx, sink, air, rt, before);
    } else if (lf >= RP.growLF && margin >= RP.growMargin && rt.frequency < spec.maxFrequency && !mem?.active) {
      rt.frequency = Math.min(spec.maxFrequency, rt.frequency + Math.max(1, Math.round(rt.frequency * (lf > 0.95 ? 0.25 : 0.12))));
      if (!canAffordGrowth(air, ctx)) rt.frequency = before;
      else if (ctx.world) worldGrowthCheck(ctx, sink, air, rt, before);
    } else if ((lf <= RP.shrinkLF || margin <= RP.shrinkMargin) && rt.frequency > spec.minFrequency) {
      rt.frequency = Math.max(spec.minFrequency, rt.frequency - Math.max(1, Math.round(rt.frequency * 0.12)));
    }
    if (rt.frequency !== before) {
      const pct = Math.round((Math.abs(rt.frequency - before) / before) * 100);
      emit(ctx, sink, air, "frequency", `${air.name} ${rt.frequency > before ? "adds" : "cuts"} ${rt.origin}-${rt.destination} to ${rt.frequency}/wk${rt.frequency < before ? why : ""}.`, {
        origin: rt.origin, destination: rt.destination, pct, frequency: rt.frequency,
      }, rt.frequency > before);
    }
  }
  // Classic field: lease what the changes need at once. World field: growth waited for ordered aircraft (worldGrowthCheck).
  if (!ctx.world) for (const [typeId, n] of shortfall(air, ctx)) acquire(air, ctx, typeId, n);
}

function quarterlyExits(ctx: RivalCtx, sink: Sink, air: RivalAirline, _rivals: RivalsState, spec: ArchetypeSpec) {
  for (const rt of [...air.routes]) {
    if (ctx.day - rt.enteredDay < RP.minRouteAgeWeeks * 7 || rt.profitHist.length < 8) continue;
    const avg = rt.profitHist.reduce((s, x) => s + x, 0) / rt.profitHist.length;
    const estMargin = avg / Math.max(1, rt.revenue) + air.optimism + gauss(ctx.rng) * spec.estimateNoise * 0.6;
    rt.badQuarters = estMargin < RP.exitMargin ? rt.badQuarters + 1 : 0;
    if (rt.badQuarters >= RP.exitQuarters && air.routes.length > 1) {
      air.routes = air.routes.filter((x) => x !== rt);
      air.exitedUntil[marketKey(rt.origin, rt.destination)] = ctx.day + RP.reentryCooldownDays;
      emit(ctx, sink, air, "exit", `${air.name} withdraws from ${rt.origin}-${rt.destination}.`, { origin: rt.origin, destination: rt.destination });
    }
  }
  releaseSurplus(air, ctx);
}

function annualFleet(ctx: RivalCtx, sink: Sink, air: RivalAirline, spec: ArchetypeSpec) {
  // Retire the oldest aircraft past the age limit and lease a modern replacement if cash allows.
  const old = air.fleet.filter((f) => f.ageDays / 365 > spec.maxAgeYears).sort((x, y) => y.ageDays - x.ageDays || cmp(x.id, y.id));
  for (const f of old) {
    air.fleet = air.fleet.filter((x) => x !== f);
    air.cash += RP.depositMonths * monthlyLease(ctx.types.get(f.typeId)!);
    // Move routes to a type that is still available.
    for (const rt of air.routes) {
      if (rt.typeId !== f.typeId) continue;
      const t = ctx.types.get(rt.typeId)!;
      if (typeAvailable(t, ctx.year, true) && (t.endYear === null || t.endYear >= ctx.year - 14)) continue;
      const a = ctx.airports.get(rt.origin)!;
      const b = ctx.airports.get(rt.destination)!;
      const nt = chooseType(ctx, air, a, b, rt.frequency * rt.seatsPerFlight);
      if (nt && nt.id !== rt.typeId) {
        rt.typeId = nt.id;
        rt.seatsPerFlight = seatsFor(spec, nt);
        rt.frequency = Math.max(spec.minFrequency, Math.round((rt.frequency * seatsFor(spec, t)) / rt.seatsPerFlight));
      }
    }
  }
  if (air.cash > spec.reserveWeeks * weeklyFixed(air, ctx)) {
    for (const [typeId, n] of shortfall(air, ctx)) acquire(air, ctx, typeId, n, 0);
  } else {
    // Cannot fund replacements: shed what cannot be flown.
    for (const [typeId, n] of shortfall(air, ctx)) {
      let left = n;
      for (const rt of [...air.routes].filter((r) => r.typeId === typeId).sort((x, y) => (x.profitHist.at(-1) ?? 0) - (y.profitHist.at(-1) ?? 0))) {
        if (left <= 0) break;
        air.routes = air.routes.filter((x) => x !== rt);
        left--;
      }
    }
  }
  const released = releaseSurplus(air, ctx);
  if (old.length > 0 || released > 0) void sink;
}

// ---------------------------------------------------------------------------
// Hook for the player route model
// ---------------------------------------------------------------------------

/** Modelled direct rival itineraries for a pair, or undefined when no rival serves it (synthetic fallback applies). */
export function rivalItinerariesFor(
  rivals: RivalsState | null | undefined, a: Airport, b: Airport, types: ReadonlyMap<string, AircraftType>,
): Itinerary[] | undefined {
  if (!rivals) return undefined;
  const dist = distanceKm(a, b);
  const key = marketKey(a.id, b.id);
  let out: Itinerary[] | undefined;
  for (const air of rivals.airlines) {
    if (air.status !== "active") continue;
    for (const rt of air.routes) {
      if (marketKey(rt.origin, rt.destination) !== key) continue;
      const t = types.get(rt.typeId);
      if (!t) continue;
      (out ??= []).push(rivalItinerary(air, rt, dist, t));
    }
  }
  return out;
}

/** Costs the route ledger does not carry, as a share of revenue: the archetype's, plus the world-field calibration add-on. */
function indirectPct(air: RivalAirline): number {
  if (!air.scope?.world) return ARCHETYPES[air.archetype].indirectCostPct;
  return (ARCHETYPES[air.archetype].indirectCostPct + WORLD_FIELD.extraIndirectPct[air.archetype]) * (air.overheadScale ?? 1) + (air.overheadDelta ?? 0);
}

// ---------------------------------------------------------------------------
// Generated world field (RivalsState.field "world"; owner design of 20 Nov 2026). See RIVALS.md "World field".
// ---------------------------------------------------------------------------

const worldPrefCache = new Map<string, string[]>();

/**
 * Aircraft a world-field airline flies, for the current year: every type in service (or on the used market), by archetype class
 * (regional up to 110 seats, low-cost single-aisle 120-240 seats, legacy anything from 100 seats), newest designs first.
 */
function worldTypePrefs(ctx: RivalCtx, archetype: Archetype): string[] {
  const key = `${archetype}|${ctx.year}|${ctx.types.size}`;
  const hit = worldPrefCache.get(key);
  if (hit) return hit;
  const fits = (t: AircraftType) =>
    archetype === "regional" || archetype === "interisland" ? !t.widebody && t.maxSeats <= 110
      : archetype === "lcc" ? !t.widebody && t.maxSeats >= 120 && t.maxSeats <= 240
        : t.maxSeats >= 100;
  const out = [...ctx.types.values()].filter((t) => fits(t) && typeAvailable(t, ctx.year, false))
    .sort((x, y) => y.introYear - x.introYear || cmp(x.id, y.id)).map((t) => t.id);
  worldPrefCache.set(key, out);
  return out;
}

/** Round-trip block hours a week of the airline's routes touching an airport (plus `extra` if it is not already among them). */
function stationHours(air: RivalAirline, ctx: RivalCtx, airportId: Id, extra?: RivalRoute): number {
  let h = 0;
  const list = extra && !air.routes.includes(extra) ? [...air.routes, extra] : air.routes;
  for (const r of list) {
    if (r.origin !== airportId && r.destination !== airportId) continue;
    const t = ctx.types.get(r.typeId), a = ctx.airports.get(r.origin), b = ctx.airports.get(r.destination);
    if (t && a && b) h += r.frequency * 2 * blockHours(distanceKm(a, b), t);
  }
  return h;
}

/** Same rule as the player (fleet/hubs.ts): flights touching an outstation use at most OUTSTATION_PARAMS.blockHoursPerWeek a week. */
function withinStations(air: RivalAirline, ctx: RivalCtx, route: RivalRoute): boolean {
  for (const end of [route.origin, route.destination]) {
    if ((air.outstations ?? []).includes(end) && stationHours(air, ctx, end, route) > OUTSTATION_PARAMS.blockHoursPerWeek + 1e-9) return false;
  }
  return true;
}

const onOrder = (air: RivalAirline, typeId: string) => (air.orders ?? []).reduce((n, o) => n + (o.typeId === typeId ? o.count : 0), 0);

function placeOrder(ctx: RivalCtx, sink: Sink, air: RivalAirline, typeId: string, count: number, why: string) {
  const t = ctx.types.get(typeId);
  if (!t || count <= 0) return;
  const [lo, hi] = t.widebody ? WORLD_FIELD.leadMonths.wide : WORLD_FIELD.leadMonths.narrow;
  const deliveryDay = ctx.day + Math.round((lo + ctx.rng() * (hi - lo)) * 30.4375);
  (air.orders ??= []).push({ typeId, count, deliveryDay });
  air.cash -= count * RP.depositMonths * monthlyLease(t);
  emit(ctx, sink, air, "order", `${air.name} orders ${count} ${t.name}${why}.`, { typeId, aircraft: count });
}

/** Aircraft (with spares) a route needs. */
function routeNeed(ctx: RivalCtx, r: RivalRoute): number {
  const t = ctx.types.get(r.typeId), a = ctx.airports.get(r.origin), b = ctx.airports.get(r.destination);
  return t && a && b ? aircraftEquivalentFor(distanceKm(a, b), t, r.frequency) * RP.fleetSpareFactor : 0;
}

/** Open a route waiting for aircraft when the fleet now covers it (and the flying routes of its type). */
function openPendingIfFlyable(ctx: RivalCtx, air: RivalAirline, route: RivalRoute, rivals: RivalsState, sink: Sink, why = ""): boolean {
  const flying = air.routes.filter((r) => r.typeId === route.typeId).reduce((s, r) => s + routeNeed(ctx, r), 0);
  if (Math.ceil(flying + routeNeed(ctx, route) - 1e-9) > ownedCount(air, route.typeId)) return false;
  if (!withinStations(air, ctx, route)) return false;
  air.pending = (air.pending ?? []).filter((r) => r !== route);
  route.enteredDay = ctx.day;
  air.routes.push(route);
  openRoute(ctx, air, route, rivals, sink, why);
  return true;
}

/** Weekly: ordered aircraft that are due join the fleet, then routes waiting for them open. Stale waiting routes are dropped. */
function receiveDeliveries(ctx: RivalCtx, sink: Sink, air: RivalAirline, rivals: RivalsState) {
  const due = (air.orders ?? []).filter((o) => o.deliveryDay <= ctx.day);
  if (due.length > 0) {
    air.orders = (air.orders ?? []).filter((o) => o.deliveryDay > ctx.day);
    for (const o of due) for (let i = 0; i < o.count; i++) air.fleet.push({ id: `${air.id}-ac${++air.nextAircraft}`, typeId: o.typeId, ageDays: 0 });
  }
  for (const r of [...(air.pending ?? [])]) {
    if (ctx.day - r.enteredDay > WORLD_FIELD.pendingMaxDays) { air.pending = air.pending!.filter((x) => x !== r); continue; }
    openPendingIfFlyable(ctx, air, r, rivals, sink);
  }
}

/** World field growth: keep a frequency rise only within the outstation cap and with aircraft in hand; otherwise order them. */
function worldGrowthCheck(ctx: RivalCtx, sink: Sink, air: RivalAirline, rt: RivalRoute, before: number, why = "") {
  if (!withinStations(air, ctx, rt)) { rt.frequency = before; return; }
  const short = shortfall(air, ctx).get(rt.typeId) ?? 0;
  if (short <= 0) return;
  rt.frequency = before;
  const toOrder = short - onOrder(air, rt.typeId);
  if (toOrder > 0) placeOrder(ctx, sink, air, rt.typeId, toOrder, ` to grow ${rt.origin}-${rt.destination}${why}`);
}

/** Keep every outstation within its cap (a type change can raise frequencies): trim the busiest routes touching it. */
function enforceStations(ctx: RivalCtx, air: RivalAirline, spec: ArchetypeSpec) {
  for (const o of air.outstations ?? []) {
    for (let guard = 0; guard < 200 && stationHours(air, ctx, o) > OUTSTATION_PARAMS.blockHoursPerWeek + 1e-9; guard++) {
      const r = air.routes.filter((x) => (x.origin === o || x.destination === o) && x.frequency > 1).sort((x, y) => y.frequency - x.frequency || cmp(x.id, y.id))[0];
      if (!r) break;
      r.frequency = Math.max(1, r.frequency - Math.max(1, Math.round(r.frequency * 0.1)));
      void spec;
    }
  }
}

/** Open an outstation at the busiest airport the airline already serves (not a base), if it is big enough and can pay. */
function considerOutstation(ctx: RivalCtx, sink: Sink, air: RivalAirline) {
  const outs = (air.outstations ??= []);
  if (air.routes.length < WORLD_FIELD.outstationMinRoutes || outs.length >= WORLD_FIELD.maxOutstations) return;
  if (ctx.rng() >= WORLD_FIELD.outstationChance) return;
  const cost = OUTSTATION_PARAMS.costUsd;
  if (air.cash - cost < ARCHETYPES[air.archetype].reserveWeeks * weeklyFixed(air, ctx) || air.lossWeeks > 0) return;
  const served = [...new Set(air.routes.flatMap((r) => [r.origin, r.destination]))].filter((id) => !air.bases.includes(id) && airportOpen(id, ctx.day)).sort(cmp);
  let best: { id: string; score: number } | null = null;
  for (const id of served) {
    const ap = ctx.airports.get(id);
    if (!ap) continue;
    // Only where its flights there leave room under the cap (at most half of it used already).
    if (stationHours(air, ctx, id) > OUTSTATION_PARAMS.blockHoursPerWeek / 2) continue;
    const score = baseCandidates(ctx, air, ap).slice(0, 10).reduce((s, c) => s + c.demand, 0);
    if (!best || score > best.score) best = { id, score };
  }
  if (!best || best.score <= 0) return;
  air.bases = [...air.bases, best.id];
  outs.push(best.id);
  air.cash -= cost;
  emit(ctx, sink, air, "outstation", `${air.name} opens an outstation at ${best.id}.`, { origin: best.id });
}

/** Fare policy: one network-wide fare level, raised when its flights run full and cut when they run empty. */
function reviewFarePolicy(ctx: RivalCtx, sink: Sink, air: RivalAirline) {
  let seats = 0, pax = 0;
  for (const rt of air.routes) { const s = rt.frequency * rt.seatsPerFlight; seats += s; pax += s * rt.loadFactor; }
  if (seats <= 0) return;
  const lf = pax / seats;
  const p = WORLD_FIELD.fareLevel;
  const lvl = air.fareLevel ?? 1;
  const next = lf > p.highLF ? Math.min(p.max, lvl * (1 + p.step)) : lf < p.lowLF ? Math.max(p.min, lvl * (1 - p.step)) : lvl;
  if (Math.abs(next - lvl) < 1e-9) return;
  for (const rt of air.routes) rt.baseFare *= next / lvl;
  air.fareLevel = next;
  const pct = Math.round(Math.abs(next / lvl - 1) * 100);
  emit(ctx, sink, air, "farePolicy", `${air.name} ${next > lvl ? "raises" : "cuts"} fares ${pct}% across its network (fare policy).`, { pct });
}

const topCache = new Map<string, Id[]>();

/**
 * The `n` busiest airports by the model's own demand: each airport's potential weekly passengers to the 120 largest metros
 * (`baseWeeklyDemand`), among the 300 largest by metro population that are open. Cached per year.
 */
export function topAirportsByDemand(airports: ReadonlyMap<string, Airport>, n: number, day: Day): Airport[] {
  const key = `${airports.size}|${dayToDate(day).year}|${airportEpoch(day)}|${n}`;
  let ids = topCache.get(key);
  if (!ids) {
    const open = [...airports.values()].filter((a) => airportOpen(a.id, day)).sort((x, y) => y.metroPopulation - x.metroPopulation || cmp(x.id, y.id));
    const partners = open.slice(0, 120);
    const scored = open.slice(0, 300).map((a) => ({ a, s: partners.reduce((t, p) => t + (p.id === a.id ? 0 : baseWeeklyDemand(a, p, undefined, day)), 0) }));
    ids = scored.sort((x, y) => y.s - x.s || cmp(x.a.id, y.a.id)).slice(0, n).map((x) => x.a.id);
    topCache.set(key, ids);
  }
  return ids.map((id) => airports.get(id)!).filter(Boolean);
}

/**
 * Hubs for the regions in WORLD_FIELD.regionHubs: per group, its 12 largest open airports by metro population are scored like
 * `topAirportsByDemand`, and `n` of the best 2n are drawn (so different seeds use different cities). Skips `taken`.
 */
function regionalHubs(airports: ReadonlyMap<string, Airport>, day: Day, rng: () => number, taken: ReadonlySet<string>): Airport[] {
  const open = [...airports.values()].filter((a) => airportOpen(a.id, day)).sort((x, y) => y.metroPopulation - x.metroPopulation || cmp(x.id, y.id));
  const partners = open.slice(0, 120);
  const out: Airport[] = [];
  for (const [group, n] of Object.entries(WORLD_FIELD.regionHubs) as [RegionGroup, number][]) {
    const pool = open.filter((a) => regionGroupOf(a.country) === group && !taken.has(a.id)).slice(0, 12)
      .map((a) => ({ a, s: partners.reduce((t, p) => t + (p.id === a.id ? 0 : baseWeeklyDemand(a, p, undefined, day)), 0) }))
      .sort((x, y) => y.s - x.s || cmp(x.a.id, y.a.id)).slice(0, 2 * n).map((x) => x.a);
    out.push(...shuffled(pool, rng).slice(0, n));
  }
  return out;
}

function shuffled<T>(list: readonly T[], rng: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
  return out;
}

function pickArchetype(rng: () => number): Archetype {
  let x = rng();
  for (const [a, w] of WORLD_FIELD.mix) { if (x < w) return a; x -= w; }
  return WORLD_FIELD.mix[WORLD_FIELD.mix.length - 1]![0];
}

/** A fictional name not used yet: one word from each list ("Cobalt Wings"). */
export function worldName(rng: () => number, used: ReadonlySet<string>): string {
  for (let i = 0; i < 200; i++) {
    const name = `${WORLD_NAME_FIRST[Math.floor(rng() * WORLD_NAME_FIRST.length)]} ${WORLD_NAME_SECOND[Math.floor(rng() * WORLD_NAME_SECOND.length)]}`;
    if (!used.has(name)) return name;
  }
  return `Startup ${used.size + 1}`;
}

/** World-field state of a new airline: no outstations or orders yet, standard fares, its decision week. */
function worldify(air: RivalAirline, ctx: RivalCtx, decisionWeek: number) {
  const overheadDelta = (ctx.intensity ?? DIFFICULTY.medium.intensity).overheadDelta;
  const base = ctx.airports.get(air.bases[0]!);
  const overheadScale = base ? wageOverheadScale(base) : 1;
  Object.assign(air, {
    outstations: [], decisionWeek, lastDecisionDay: ctx.day, orders: [], pending: [], fareLevel: 1, lastFleetDay: ctx.day,
    ...(overheadDelta ? { overheadDelta } : {}), ...(overheadScale !== 1 ? { overheadScale } : {}),
  });
}

/**
 * Indirect costs (head office, sales, IT, ground staff) are mostly local wages, but the world field's shares were calibrated on US and
 * European airlines and charged everywhere, so no airline based in Latin America, Africa or South Asia could cover them (probe,
 * 12 Dec 2026). Outside the US, Canada and Europe the share scales with the region's labour cost tier: 0.4 + 0.6 x labour. ESTIMATE.
 */
export function wageOverheadScale(base: Airport): number {
  const g = regionGroupOf(base.country);
  if (g === "us" || g === "northAmerica" || g === "europe") return 1;
  return 0.4 + 0.6 * TIERS[g].labour;
}

/**
 * The generated field: WORLD_FIELD.airlines airlines, each with its hub at a different airport among the top WORLD_FIELD.topAirports
 * (random, seeded), a random archetype, a starting network built from its hub (`seedNetwork`: only routes the true economics say pay)
 * and a decision week of the cycle (spread evenly). Deterministic in `seed`.
 */
/** An airline's own starting network, up to `count` routes and `cap` aircraft. A regional or low-cost airline that finds no paying
 *  market at its hub (few short-haul neighbours in the data) becomes a network carrier instead, which may also fly long-haul. */
function seedOwn(ctx: RivalCtx, state: RivalsState, air: RivalAirline, count: number, cap: number) {
  seedNetwork(ctx, state, air, count, cap);
  if (air.routes.length === 0 && air.archetype !== "legacy") {
    air.archetype = "legacy";
    air.maxRoutes = WORLD_FIELD.maxRoutes.legacy;
    seedNetwork(ctx, state, air, Number.isFinite(cap) ? count : WORLD_FIELD.seedRoutes.legacy[0], cap);
  }
  for (const r of air.routes) air.memory[marketKey(r.origin, r.destination)] ??= quietMemory(ctx, "self");
}

function createWorldRivals(airports: readonly Airport[], types: readonly AircraftType[], seed: number, playerRoutes: readonly Route[], day: Day, opts: WorldOptions = {}): RivalsState {
  const ctx = makeContext(new Map(airports.map((a) => [a.id, a])), new Map(types.map((t) => [t.id, t])), day, makeRng(mixSeed(seed, 0x30e1d)), playerRoutes);
  ctx.world = true;
  ctx.fuelSeed = seed;
  const intensity = opts.intensity ?? DIFFICULTY.medium.intensity;
  ctx.intensity = intensity;
  const state: RivalsState = { airlines: [], news: [], launchedEntrants: [], nextAirline: 0, originDay: day, field: "world", ...(opts.intensity ? { intensity } : {}) };
  const top = topAirportsByDemand(ctx.airports, WORLD_FIELD.topAirports, day);
  // Difficulty: the player's home hub (if a top airport) and the top airports nearest to it get airlines first, so the player's
  // own markets are contested; the rest of the field is spread at random as before.
  const home = opts.homeHub ? ctx.airports.get(opts.homeHub) : undefined;
  const near = home && intensity.homeRivals > 0
    ? [...top].sort((x, y) => distanceKm(home, x) - distanceKm(home, y) || (x.id < y.id ? -1 : 1)).slice(0, intensity.homeRivals)
    : [];
  const nearIds = new Set(near.map((a) => a.id));
  const regional = regionalHubs(ctx.airports, day, ctx.rng, nearIds);
  const chosen = new Set([...nearIds, ...regional.map((a) => a.id)]);
  const hubs = [...near, ...regional, ...shuffled(top.filter((a) => !chosen.has(a.id)), ctx.rng)].slice(0, intensity.airlines);
  const weeks = shuffled(hubs.map((_, i) => i % intensity.decisionCycleWeeks), ctx.rng);
  const used = new Set<string>();
  const eq = opts.start;
  const cap = eq ? Math.max(1, eq.fleet) : Infinity;
  const counts: number[] = [];
  hubs.forEach((hub, i) => {
    const archetype = pickArchetype(ctx.rng);
    const [lo, hi] = WORLD_FIELD.seedRoutes[archetype];
    const count = eq ? Math.max(1, eq.routes) : lo + Math.floor(ctx.rng() * (hi - lo + 1));
    counts.push(count);
    const name = worldName(ctx.rng, used);
    used.add(name);
    const cash = eq ? eq.cashUsd : WORLD_FIELD.cashPerRoute[archetype] * count;
    const air = newAirline(ctx, `w${i}`, name, archetype, [hub.id], cash, { scope: { world: true }, maxRoutes: WORLD_FIELD.maxRoutes[archetype] });
    worldify(air, ctx, weeks[i]!);
    state.airlines.push(air);
    // Old rule: each airline seeds its own network, then incumbents fill the player's markets on top. Equal start: incumbents
    // first, so an incumbent route counts toward the airline's routes and fleet like any other.
    if (!eq) seedOwn(ctx, state, air, count, cap);
  });
  if (eq) {
    seedIncumbents(ctx, state, playerRoutes, intensity.startCoverage ?? 0, cap);
    state.airlines.forEach((air, i) => seedOwn(ctx, state, air, counts[i]!, cap));
  } else {
    seedIncumbents(ctx, state, playerRoutes, intensity.startCoverage ?? 0);
  }
  state.nextAirline = state.airlines.length;
  return state;
}

/**
 * Incumbents on the player's starting markets (WorldIntensity.startCoverage). The generated field rarely flies the player's own
 * starting routes, which then compete only with the outside option, sell out at the repricing cap and earn about 60% route margin
 * (balance probe, 22 Nov 2026). Here rival airlines already fly each starting market on day one, as the real markets had (LAX-SFO and
 * LAX-HNL each had several carriers in 2015), until their nonstop seats cover `coverage` of the market's carried demand
 * (`sizingDemand`) at the rivals' target load factor: the same rule as the classic field's synthetic stand-ins
 * (DEFAULT_ROUTE_MODEL_CONFIG.rivalMarketCoverage 0.8), which the original passive-start calibration assumed. Airlines based at an
 * end of the market go first (in field order), then the airlines whose hub is nearest to either end, which open an outstation at
 * that end. Each incumbent route uses the entry's aircraft and fare (`planEntry`), at the frequency that fills the remaining gap
 * (within the archetype's entry limits), and must pay on the true economics, else it is tried at half that frequency, else the next
 * airline is tried. At most WORLD_FIELD.maxStartIncumbents airlines per market. Deterministic; draws from the creation rng only for
 * the new aircraft's ages.
 */
function seedIncumbents(ctx: RivalCtx, state: RivalsState, playerRoutes: readonly Route[], coverage: number, fleetCap = Infinity) {
  if (coverage <= 0) return;
  const done = new Set<string>();
  const started = new Map<RivalAirline, number>();
  for (const pr of playerRoutes) {
    const a = ctx.airports.get(pr.origin), b = ctx.airports.get(pr.destination);
    const k = marketKey(pr.origin, pr.destination);
    if (!a || !b || done.has(k)) continue;
    done.add(k);
    const all = marketIndex(state);
    const target = (coverage * sizingDemand(ctx, a, b)) / RP.targetLoadFactor;
    const seats = () => (all.get(k) ?? []).reduce((s, e) => s + e.route.frequency * e.route.seatsPerFlight, 0);
    const flying = () => new Set((all.get(k) ?? []).map((e) => e.air));
    const dist = distanceKm(a, b);
    const isBased = (x: RivalAirline) => x.bases.includes(a.id) || x.bases.includes(b.id);
    const near = (x: RivalAirline) => {
      const h = ctx.airports.get(x.bases[0]!);
      if (!h) return { km: Infinity, end: a };
      const da = distanceKm(h, a), db = distanceKm(h, b);
      return da <= db ? { km: da, end: a } : { km: db, end: b };
    };
    // Order: on long-haul markets network carriers first (low-cost single-aisle incumbents lose money there and leave within a
    // year: balance probe, 22 Nov 2026); then airlines already based at an end; then by distance from their hub.
    const rank = (x: RivalAirline) => (dist >= WORLD_FIELD.incumbentLongHaulKm && x.archetype !== "legacy" ? 2 : 0) + (isBased(x) ? 0 : 1);
    const pool = state.airlines
      .filter((x) => x.status === "active" && x.bases.length > 0 && (started.get(x) ?? 0) < WORLD_FIELD.maxStartMarketsPerAirline)
      .sort((x, y) => rank(x) - rank(y) || near(x).km - near(y).km || cmp(x.id, y.id));
    for (const air of pool) {
      const gap = target - seats();
      if (flying().size >= WORLD_FIELD.maxStartIncumbents) break;
      if (flying().has(air) || air.routes.length >= (air.maxRoutes ?? ARCHETYPES[air.archetype].maxRoutes)) continue;
      const station = isBased(air) ? null : near(air).end;
      if (station && (air.outstations ?? []).length >= WORLD_FIELD.maxOutstations) continue;
      const plan = planEntry(ctx, air, all, a, b);
      if (!plan) continue;
      const spec = ARCHETYPES[air.archetype];
      const per = seatsFor(spec, plan.t);
      if (gap < (spec.minFrequency * per) / 2) continue; // a smaller airline (regional) may still fit the remainder
      const freq = Math.min(spec.maxEntryFrequency, Math.max(spec.minFrequency, Math.round(gap / per)));
      let placed: RivalRoute | null = null;
      for (const f of [freq, Math.max(spec.minFrequency, Math.ceil(freq / 2))]) {
        const route = makeRoute(ctx, air, a, b, plan.t, f, plan.fare);
        air.nextRoute--;
        // Outstations (an existing one, or the one this route would open) keep within OUTSTATION_PARAMS.blockHoursPerWeek.
        const capped = [...(air.outstations ?? []), ...(station ? [station.id] : [])].filter((o) => o === a.id || o === b.id);
        if (capped.some((o) => stationHours(air, ctx, o, route) > OUTSTATION_PARAMS.blockHoursPerWeek + 1e-9)) continue;
        if (!fitsFleetCap(air, ctx, route, fleetCap)) continue;
        const res = evaluateMarket(ctx, a, b, [...(all.get(k) ?? []), { air, route }]).get(route);
        if (res && res.profit > 0) { air.nextRoute++; placed = route; break; }
      }
      if (!placed) continue;
      if (station) { air.bases = [...air.bases, station.id]; (air.outstations ??= []).push(station.id); }
      started.set(air, (started.get(air) ?? 0) + 1);
      air.routes.push(placed);
      (all.get(k) ?? all.set(k, []).get(k)!).push({ air, route: placed });
      acquireForSetup(air, ctx);
      air.memory[k] = quietMemory(ctx, "self");
    }
  }
}

/** Yearly: while fewer than WORLD_FIELD.airlines are flying, a new low-cost or regional startup may launch at a top airport. */
function worldStartups(ctx: RivalCtx, rivals: RivalsState, sink: Sink, week: number) {
  if (week <= 0 || week % RP.yearWeeks !== 0) return;
  const active = rivals.airlines.filter((a) => a.status === "active");
  if (active.length >= (ctx.intensity ?? DIFFICULTY.medium.intensity).airlines || ctx.rng() >= WORLD_FIELD.startupChancePerYear) return;
  const top = topAirportsByDemand(ctx.airports, WORLD_FIELD.topAirports, ctx.day);
  if (top.length === 0) return;
  const hub = top[Math.floor(ctx.rng() * top.length)]!;
  const archetype: Archetype = ctx.rng() < 0.5 ? "lcc" : "regional";
  const [lo, hi] = WORLD_FIELD.startupCash;
  const name = worldName(ctx.rng, new Set(rivals.airlines.map((a) => a.name)));
  // The least busy decision week, so the cycle stays balanced.
  const load = new Array<number>((ctx.intensity ?? DIFFICULTY.medium.intensity).decisionCycleWeeks).fill(0);
  for (const a of active) load[a.decisionWeek ?? 0]!++;
  const slot = load.indexOf(Math.min(...load));
  const id = `w${rivals.nextAirline}`;
  launchAirline(ctx, rivals, sink, { id, name, archetype, bases: [hub.id], cash: Math.round(lo + ctx.rng() * (hi - lo)), initialRoutes: 4, scope: { world: true }, maxRoutes: WORLD_FIELD.maxRoutes[archetype] });
  const air = rivals.airlines.find((a) => a.id === id);
  if (air) worldify(air, ctx, slot);
}

const routeIndexCache = new WeakMap<RivalAirline, Map<string, RivalRoute>>();
const competitorCache = new WeakMap<RivalsState, Map<string, Itinerary[]>>();

/**
 * Every competing itinerary in a market in the world field: the rivals' nonstops, plus their one-stop connections through one of
 * their own bases (hub or outstation) when they fly both legs and the trip does not double back (at most 2x the direct distance).
 * A one-stop is offered at 92% of the benchmark fare times the airline's fare factor and level, on WORLD_FIELD.connectingSeatShare
 * of each leg's seats (assumption). Undefined outside the world field (the caller keeps the synthetic rivals). Cached per weekly
 * rival state.
 */
export function competitorItinerariesFor(
  rivals: RivalsState | null | undefined, a: Airport, b: Airport, types: ReadonlyMap<string, AircraftType>, airports: ReadonlyMap<string, Airport>,
): Itinerary[] | undefined {
  if (!rivals || rivals.field !== "world") return undefined;
  let cache = competitorCache.get(rivals);
  if (!cache) competitorCache.set(rivals, (cache = new Map()));
  const key = marketKey(a.id, b.id);
  const hit = cache.get(key);
  if (hit) return hit;
  const out: Itinerary[] = [...(rivalItinerariesFor(rivals, a, b, types) ?? [])];
  const dist = distanceKm(a, b);
  for (const air of rivals.airlines) {
    if (air.status !== "active" || air.bases.length === 0) continue;
    let idx = routeIndexCache.get(air);
    if (!idx) { idx = new Map(air.routes.map((r) => [marketKey(r.origin, r.destination), r])); routeIndexCache.set(air, idx); }
    for (const h of air.bases) {
      if (h === a.id || h === b.id) continue;
      const r1 = idx.get(marketKey(a.id, h)), r2 = idx.get(marketKey(h, b.id));
      const hub = airports.get(h);
      if (!r1 || !r2 || !hub) continue;
      const d1 = distanceKm(a, hub), d2 = distanceKm(hub, b);
      if (d1 + d2 > 2 * dist) continue;
      const t1 = types.get(r1.typeId), t2 = types.get(r2.typeId);
      if (!t1 || !t2) continue;
      const spec = ARCHETYPES[air.archetype];
      const id = `rv1:${air.id}:${key}:${h}`;
      const leg = (o: string, d: string, km: number, t: AircraftType, r: RivalRoute) => ({
        id: `${id}:${o}`, origin: o, destination: d, distanceKm: km, blockMin: blockMin(km, t.cruiseKmh),
        weeklyFrequency: r.frequency, weeklySeats: r.frequency * r.seatsPerFlight * WORLD_FIELD.connectingSeatShare,
      });
      out.push({
        id, carrier: air.id, fare: benchmarkFareFor(a, b, dist) * 0.92 * spec.fareFactor * (air.fareLevel ?? 1), quality: spec.quality, marketDistanceKm: dist,
        legs: [leg(a.id, h, d1, t1, r1), leg(h, b.id, d2, t2, r2)],
      });
    }
  }
  cache.set(key, out);
  return out;
}
