// Closing a deal: one merge for both directions. Pure; called once, on the closing day, by deals/index.ts closeDueDeal.
// The deal leaves `active` in the same state transition that moves the fleet, so a save taken either side of it closes once.
import type { Aircraft, AircraftType, Id, Route, SimEvent } from "@arg/contracts";
import { COMMAND_PARAMS } from "../commands";
import { defaultLayout } from "../fleet/layout";
import { initialMeta } from "../fleet/maintenance";
import { ownedHubsOf } from "../fleet/hubs";
import { blockHours } from "../finance/ledger";
import { weeklyCapacityHours } from "../fleet/scheduler";
import { distanceKm } from "../geo";
import { makeRng, mixSeed } from "../rng";
import { RIVAL_PARAMS } from "../rivals/config";
import type { RivalAirline, RivalNewsItem } from "../rivals/types";
import type { AircraftMeta, AircraftOrder, SimState } from "../state";
import { combinedCashUsd, dealUsd, rebrandCostUsd } from "./pricing";
import { usdM } from "../money";
import type { Deal, DealBrand, DuplicateRoute, IntegrationState } from "./types";
import type { PlannerState } from "../planner/types";
import { categoryCovering, sizeClassName } from "../planner/categories";

const pairKey = (a: Id, b: Id) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Cost of each brand choice: the aircraft that change livery are the other side's (the delivered fleet and aircraft on order). */
export function brandCostsUsd(state: SimState, rival: RivalAirline): Record<DealBrand, number> {
  const types = new Map(state.aircraftTypes.map((t) => [t.id, t] as const));
  const playerTypes = state.world.fleet.map((ac) => ac.typeId);
  const rivalTypes = [...rival.fleet.map((f) => f.typeId), ...(rival.orders ?? []).flatMap((o) => Array.from({ length: o.count }, () => o.typeId))];
  return { player: rebrandCostUsd(rivalTypes, types), rival: rebrandCostUsd(playerTypes, types) };
}

/**
 * Base for each inherited aircraft, in creation order: per type, the aircraft are shared out across the bases in proportion to the
 * block hours that type's rival flying needs from each (largest remainder). Called once for the delivered aircraft and once for those on
 * order, so every base gets flying aircraft now. A type with no flying goes to the rival's hub.
 */
function baseShares(counts: Map<Id, number>, need: Map<Id, Map<Id, number>>, hub: Id | undefined): (typeId: Id) => Id | undefined {
  const queue = new Map<Id, Id[]>();
  for (const [typeId, n] of counts) {
    const bases = [...(need.get(typeId) ?? new Map<Id, number>())].filter(([, h]) => h > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const total = bases.reduce((s, [, h]) => s + h, 0);
    if (total <= 0 || !hub) { queue.set(typeId, Array.from({ length: n }, () => hub ?? "")); continue; }
    const exact = bases.map(([b, h]) => ({ b, x: (n * h) / total }));
    const alloc = exact.map((e) => ({ b: e.b, k: Math.floor(e.x), r: e.x - Math.floor(e.x) }));
    let left = n - alloc.reduce((s, a) => s + a.k, 0);
    for (const a of [...alloc].sort((p, q) => q.r - p.r || p.b.localeCompare(q.b))) { if (left <= 0) break; a.k++; left--; }
    queue.set(typeId, alloc.flatMap((a) => Array.from({ length: a.k }, () => a.b)));
  }
  return (typeId) => {
    const q = queue.get(typeId);
    const b = q?.shift();
    return b || hub;
  };
}

/** Share of the inherited aircraft's weekly hours the fitted schedule may plan: whole round trips per aircraft lose a little. */
export const MERGE_FIT_SHARE = 0.95;

/**
 * Cut inherited frequencies so each group (one type at one base) plans no more block hours than its aircraft can fly. Rivals fly
 * harder than the player's maintenance plan (about 72 h a week per A320 against 66.5), and the greedy scheduler then leaves whole
 * routes unflown (a probe found 5 to 10 routes at 0-35% after every default-field merge). Proportional, at least 1 a week, then the
 * busiest routes give up the remainder. Groups with no aircraft (types on order only) are left alone. Pure.
 */
export function fitInheritedFrequencies(
  routes: readonly { id: Id; key: string; frequency: number; hoursPerTrip: number }[],
  capacityByKey: ReadonlyMap<string, number>,
): Map<Id, number> {
  const out = new Map<Id, number>();
  const groups = new Map<string, typeof routes[number][]>();
  for (const r of routes) groups.set(r.key, [...(groups.get(r.key) ?? []), r]);
  for (const [key, rs] of groups) {
    const cap = (capacityByKey.get(key) ?? 0) * MERGE_FIT_SHARE;
    const need = rs.reduce((s, r) => s + r.frequency * r.hoursPerTrip, 0);
    if (cap <= 0 || need <= cap) continue;
    const f = new Map(rs.map((r) => [r.id, Math.max(1, Math.floor((r.frequency * cap) / need))] as const));
    const planned = () => rs.reduce((s, r) => s + f.get(r.id)! * r.hoursPerTrip, 0);
    for (let guard = 0; planned() > cap && guard < 1000; guard++) {
      const big = [...rs].filter((r) => f.get(r.id)! > 1).sort((a, b) => f.get(b.id)! * b.hoursPerTrip - f.get(a.id)! * a.hoursPerTrip || (a.id < b.id ? -1 : 1))[0];
      if (!big) break;
      f.set(big.id, f.get(big.id)! - 1);
    }
    for (const r of rs) if (f.get(r.id)! < r.frequency) out.set(r.id, f.get(r.id)!);
  }
  return out;
}

/** Who pays the shareholders: the rival on an inbound deal, the player on an outbound one. */
export function buyerCash(state: SimState, deal: Pick<Deal, "direction">, rival: RivalAirline): number {
  return deal.direction === "inbound" ? rival.cash : state.world.cash;
}

/**
 * Merge `rival` into the player's airline under `deal` (status "accepted", brand chosen). The caller has checked feasibility.
 * Cash: the buyer's cash less the price, plus the target's cash, less the chosen brand's transition cost (logged as two lines).
 * Aircraft: every rival aircraft becomes a leased player aircraft based at the rival's hub, checks reset. Orders: rival orders become
 * player lease orders with nothing left to pay (rivals pay up front). Routes: each rival route becomes a player route at its fare and
 * frequency; a pair both flew keeps both schedules on the player's route (capped) and is listed for the integration checklist.
 * Bases: the rival's hub(s) and outstations become the player's at no charge. The rival is marked "acquired" and never acts again.
 */
export function mergeRival(state: SimState, deal: Deal): SimState {
  const rivals = state.rivals!;
  const rival = rivals.airlines.find((a) => a.id === deal.rivalId)!;
  const day = state.world.day;
  const brand: DealBrand = deal.brand ?? "player";
  const types = new Map<string, AircraftType>(state.aircraftTypes.map((t) => [t.id, t]));
  const transitionUsd = brandCostsUsd(state, rival)[brand];
  const hub = rival.bases[0] ?? state.baseAirport ?? undefined;
  const rng = makeRng(mixSeed(state.world.seed, day * 7919 + deal.id.length));
  let counters = { ...state.counters };
  const nextAircraftId = () => {
    counters = { ...counters, aircraft: counters.aircraft + 1 };
    return counters.aircraft;
  };

  // Bases: the rival's hub stays a hub, its outstations stay outstations (capped hours), at no charge.
  const rivalOut = new Set(rival.outstations ?? []);
  const rivalHubs = rival.bases.filter((b, i) => i === 0 || !rivalOut.has(b));
  const ownedHubs = [...new Set([...ownedHubsOf(state), ...rivalHubs])].sort();
  const outstations = [...new Set([...(state.outstations ?? []), ...rivalOut])].filter((id) => !ownedHubs.includes(id)).sort();
  const baseSet = new Set([...ownedHubs, ...outstations]);

  // Block hours each base needs per type for the rival's schedule: inherited aircraft are based where their type's flying starts.
  const airportsById = new Map(state.airports.map((a) => [a.id, a] as const));
  const airportOf = (id: Id) => airportsById.get(id)!;
  const need = new Map<Id, Map<Id, number>>();
  const addNeed = (typeId: Id, base: Id, hours: number) => {
    const m = need.get(typeId) ?? new Map<Id, number>();
    m.set(base, (m.get(base) ?? 0) + hours);
    need.set(typeId, m);
  };

  // Routes.
  const routes: Route[] = state.world.routes.map((r) => ({ ...r, fares: { ...r.fares } }));
  const byPair = new Map(routes.map((r) => [pairKey(r.origin, r.destination), r] as const));
  const duplicates: DuplicateRoute[] = [];
  const acquiredRoutes: Record<Id, number> = { ...(state.deals?.acquiredRoutes ?? {}) };
  const fitList: { id: Id; key: string; frequency: number; hoursPerTrip: number }[] = [];
  const dupTypes = new Map<Id, Id[]>();
  for (const rr of rival.routes) {
    if (!types.has(rr.typeId)) continue;
    const mine = byPair.get(pairKey(rr.origin, rr.destination));
    const start = baseSet.has(rr.origin) || !baseSet.has(rr.destination) ? rr.origin : rr.destination;
    addNeed(rr.typeId, start, rr.frequency * 2 * blockHours(distanceKm(airportOf(rr.origin), airportOf(rr.destination)), types.get(rr.typeId)!));
    if (mine) {
      // The rival's type keeps flying its half: it becomes a fallback type on the shared route, else its aircraft sit idle while the
      // summed frequency waits on the player's type.
      if (rr.typeId !== mine.typeId) dupTypes.set(mine.id, [...(dupTypes.get(mine.id) ?? []), rr.typeId]);
      duplicates.push({ routeId: mine.id, playerFrequency: mine.weeklyFrequency, rivalFrequency: rr.frequency });
      const added = Math.min(COMMAND_PARAMS.maxWeeklyFrequency, mine.weeklyFrequency + rr.frequency) - mine.weeklyFrequency;
      mine.weeklyFrequency += added;
      // The rival's half of a shared route draws on the inherited aircraft too: it is fitted with the rest of their group.
      if (added > 0) fitList.push({ id: `dup:${mine.id}`, key: `${rr.typeId}@${start}`, frequency: added, hoursPerTrip: 2 * blockHours(distanceKm(airportOf(rr.origin), airportOf(rr.destination)), types.get(rr.typeId)!) });
      continue;
    }
    counters = { ...counters, route: counters.route + 1 };
    // A player route starts at a base (the scheduler flies it from there): turn it round if only the far end is one.
    const flip = !baseSet.has(rr.origin) && baseSet.has(rr.destination);
    const route: Route = { id: `route-${counters.route}`, origin: flip ? rr.destination : rr.origin, destination: flip ? rr.origin : rr.destination, weeklyFrequency: Math.min(COMMAND_PARAMS.maxWeeklyFrequency, rr.frequency), fares: { Y: Math.max(1, Math.round(rr.fare)) }, typeId: rr.typeId };
    routes.push(route);
    byPair.set(pairKey(route.origin, route.destination), route);
    acquiredRoutes[route.id] = day;
    fitList.push({ id: route.id, key: `${rr.typeId}@${start}`, frequency: route.weeklyFrequency, hoursPerTrip: 2 * blockHours(distanceKm(airportOf(rr.origin), airportOf(rr.destination)), types.get(rr.typeId)!) });
  }

  // Aircraft.
  const meta: Record<Id, AircraftMeta> = { ...state.fleetMeta };
  const fleet: Aircraft[] = [...state.world.fleet];
  const inherited: Id[] = [];
  let skipped = 0;
  const tally = (items: { typeId: Id; n: number }[]) => items.reduce((m, x) => m.set(x.typeId, (m.get(x.typeId) ?? 0) + x.n), new Map<Id, number>());
  const shares = {
    active: baseShares(tally(rival.fleet.map((f) => ({ typeId: f.typeId, n: 1 }))), need, hub),
    delivery: baseShares(tally((rival.orders ?? []).map((o) => ({ typeId: o.typeId, n: o.count }))), need, hub),
  };
  const makeAircraft = (typeId: Id, ageDays: number, status: "active" | "delivery"): Aircraft | null => {
    const type = types.get(typeId);
    if (!type) return null;
    const base = shares[status](typeId);
    const n = nextAircraftId();
    const ac: Aircraft = {
      id: `ac-${n}`, typeId, tailNumber: `N${String(n).padStart(3, "0")}SP`, layout: defaultLayout(type), status, ...(base ? { hubId: base } : {}),
      ageDays, hoursSinceCheck: { A: 0, B: 0, C: 0, D: 0 }, financing: "lease",
    };
    meta[ac.id] = initialMeta(ac, rng);
    fleet.push(ac);
    inherited.push(ac.id);
    return ac;
  };
  for (const f of rival.fleet) if (!makeAircraft(f.typeId, f.ageDays, "active")) skipped++;

  // Fit the inherited schedule to the inherited aircraft (see fitInheritedFrequencies).
  const capacity = new Map<string, number>();
  for (const ac of fleet) {
    if (ac.status !== "active" || !inherited.includes(ac.id) || !ac.hubId) continue;
    const k = `${ac.typeId}@${ac.hubId}`;
    capacity.set(k, (capacity.get(k) ?? 0) + weeklyCapacityHours(types.get(ac.typeId)!));
  }
  const fitted = fitInheritedFrequencies(fitList, capacity);
  const trimmed: { routeId: Id; from: number; to: number }[] = [];
  for (const r of routes) {
    const own = fitted.get(r.id);
    const dup = fitList.find((x) => x.id === `dup:${r.id}`);
    const dupTo = dup ? fitted.get(dup.id) : undefined;
    const cut = (own !== undefined ? r.weeklyFrequency - own : 0) + (dup && dupTo !== undefined ? dup.frequency - dupTo : 0);
    if (cut <= 0) continue;
    trimmed.push({ routeId: r.id, from: r.weeklyFrequency, to: r.weeklyFrequency - cut });
    r.weeklyFrequency -= cut;
  }

  // Orders: one player lease order per rival order, deposit treated as paid, nothing due at delivery.
  const orders: AircraftOrder[] = [...state.orders];
  for (const o of rival.orders ?? []) {
    const type = types.get(o.typeId);
    if (!type) { skipped += o.count; continue; }
    counters = { ...counters, order: counters.order + 1 };
    const orderId = `order-${counters.order}`;
    const ids: Id[] = [];
    for (let i = 0; i < o.count; i++) {
      const ac = makeAircraft(o.typeId, 0, "delivery")!;
      meta[ac.id] = { ...meta[ac.id]!, deliveryDay: Math.max(day + 1, o.deliveryDay), orderId };
      ids.push(ac.id);
    }
    orders.push({
      id: orderId, typeId: o.typeId, count: o.count, layout: defaultLayout(type), orderDay: day, discount: 0, unitPriceUsd: type.listPriceUsdM * 1e6,
      depositUsd: 0, aircraftIds: ids, deliveryDays: ids.map(() => Math.max(day + 1, o.deliveryDay)), financing: "lease", ownershipFactor: 1,
    });
  }

  // Cash.
  const buyer = buyerCash(state, deal, rival);
  const target = deal.direction === "inbound" ? state.world.cash : rival.cash;
  const cash = combinedCashUsd({ buyerCashUsd: buyer, targetCashUsd: target, priceUsd: deal.terms.priceUsd, transitionUsd });
  const priceLine = deal.direction === "inbound"
    ? `${rival.name} paid ${dealUsd(deal.terms.priceUsd)} to ${state.airlineName}'s shareholders; the two airlines' cash combines`
    : `Paid ${dealUsd(deal.terms.priceUsd)} to ${rival.name}'s shareholders; ${rival.name}'s cash joins yours`;
  const cashLog = [
    ...(state.world.cashLog ?? []),
    { day, amountUsd: cash + transitionUsd - state.world.cash, text: `${priceLine} (${dealUsd(buyer)} less ${dealUsd(deal.terms.priceUsd)} plus ${dealUsd(target)})` },
    { day, amountUsd: -transitionUsd, text: `Transition to the ${brand === "player" ? state.airlineName : rival.name} name: repainting and systems` },
  ];

  // The rival leaves the field.
  const survivor = brand === "player" ? state.airlineName : rival.name;
  const newsText = deal.direction === "inbound"
    ? `${rival.name} and ${state.airlineName} have combined; the airline flies on as ${survivor}.`
    : `${state.airlineName} has acquired ${rival.name}; the airline flies on as ${survivor}.`;
  const news: RivalNewsItem = { day, kind: "acquired", rivalId: rival.id, rivalName: rival.name, playerMarket: true, text: newsText, aircraft: rival.fleet.length };
  const gone: RivalAirline = { ...rival, status: "acquired", acquiredDay: day, cash: 0, fleet: [], routes: [], orders: [], pending: [], memory: {} };

  const floors: IntegrationState["floors"] = {};
  const c = deal.terms.commitment;
  if (c && routes.some((r) => r.id === c.routeId)) floors[c.routeId] = { min: c.minFrequency, untilDay: day + c.weeks * 7 };
  const integration: IntegrationState = { dealId: deal.id, day, rivalName: rival.name, duplicates, floors, inheritedAircraft: inherited, done: [], ...(trimmed.length ? { trimmed } : {}),
    ...(deal.signing ? { signing: deal.signing } : {}), closing: { buyerCashUsd: buyer, targetCashUsd: target, transitionUsd, cashUsd: cash } };
  const closed: Deal = { ...deal, status: "closed" };
  const deals = state.deals!;

  const onOrder = (rival.orders ?? []).reduce((n, o) => n + o.count, 0);
  const lines = [
    `${newsText} Cash is now ${usdM(cash, 1)}: your ${usdM(deal.direction === "inbound" ? target : buyer, 1)} and ${rival.name}'s ${usdM(deal.direction === "inbound" ? buyer : target, 1)} at closing, less the ${usdM(deal.terms.priceUsd, 1)} price and ${usdM(transitionUsd, 1)} for the change of name.`,
    `${rival.fleet.length} aircraft${onOrder > 0 ? ` (and ${onOrder} on order)` : ""}, ${rival.routes.length} routes and ${rival.bases.length + (rival.outstations?.length ?? 0)} bases came over${duplicates.length ? `; ${duplicates.length} route${duplicates.length === 1 ? " is" : "s are"} now flown twice` : ""}. The clock is paused for the integration checklist.`,
    ...(trimmed.length ? [`${trimmed.length} inherited route${trimmed.length === 1 ? " was" : "s were"} cut back to fit your maintenance plan: ${rival.name} flew its aircraft harder.`] : []),
  ];
  if (skipped > 0) lines.push(`${skipped} aircraft of types this game does not model were left out.`);
  const events: SimEvent[] = lines.map((text) => ({ kind: "notice", day, text }));

  return {
    ...state,
    airlineName: survivor,
    speed: 0,
    world: { ...state.world, cash, cashLog, fleet, routes, ownedHubs },
    ...(state.planner ? { planner: mergedPlanner(state.planner, dupTypes, rival.fleet.map((f) => f.typeId), types) } : {}),
    ...(outstations.length > 0 ? { outstations } : {}),
    fleetMeta: meta,
    orders,
    counters,
    rivals: {
      ...rivals,
      airlines: rivals.airlines.map((a) => (a.id === rival.id ? gone : a)),
      news: [...rivals.news, news].slice(-RIVAL_PARAMS.newsLimit),
    },
    deals: {
      ...deals,
      active: null,
      log: [...deals.log, { id: closed.id, direction: closed.direction, rivalId: closed.rivalId, rivalName: closed.rivalName, openedDay: closed.openedDay, endDay: day, status: "closed", priceUsd: closed.terms.priceUsd, cashUsd: cash - state.world.cash }],
      integration,
      acquiredRoutes,
    },
    pendingEvents: [...state.pendingEvents, ...events].slice(-state.params.eventQueueLimit),
  };
}

/**
 * The planner after a merger: a shared route gains the rival's type as a fallback (after the player's own fallbacks), and each inherited
 * type no category covers joins the player's category of its size class (Widebody, Narrowbody, Regional), so it is scheduled with them.
 */
export function mergedPlanner(pl: PlannerState, dupTypes: ReadonlyMap<Id, readonly Id[]>, inheritedTypeIds: readonly Id[], types: ReadonlyMap<Id, AircraftType>): PlannerState {
  const routeTypes = { ...pl.routeTypes };
  for (const [routeId, ids] of dupTypes) {
    const cur = routeTypes[routeId] ?? [];
    routeTypes[routeId] = [...cur, ...ids.filter((t, i) => !cur.includes(t) && ids.indexOf(t) === i)];
  }
  let categories = pl.categories;
  if (categories) {
    categories = Object.fromEntries(Object.entries(categories).map(([k, c]) => [k, { ...c, autoTypeIds: [...c.autoTypeIds] }]));
    const sizeOf = (t: Id) => { const ty = types.get(t); return ty ? sizeClassName(ty) : undefined; };
    for (const t of [...new Set(inheritedTypeIds)]) {
      if (categoryCovering({ ...pl, categories }, t)) continue;
      const size = sizeOf(t);
      const home = Object.values(categories).sort((a, b) => (a.id < b.id ? -1 : 1)).find((c) => c.autoTypeIds.some((x) => sizeOf(x) === size));
      if (home) home.autoTypeIds.push(t);
    }
  }
  return { ...pl, routeTypes, ...(categories ? { categories } : {}) };
}
