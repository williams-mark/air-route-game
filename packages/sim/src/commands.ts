import { usdM } from "./money";
import { categoryBlockHours, routeCategoryOf } from "./planner/categories";
import { EMPTY_PLANNER } from "./planner/types";
import { blockHours } from "./finance/ledger";
import type { Aircraft, AircraftType, Airport, CabinClass, Command, Day, FarePolicy, Fares, Id, Route, RouteCategory, ServiceLevel, SimEvent } from "@arg/contracts";
import { canFlyOverwater, isOverwaterRoute } from "@arg/data";
import { distanceKm, simRunwayM } from "./geo";
import { airportOpen, closureOf, dayLabel } from "./world/closures";
import { isRangeFeasible } from "./finance/ledger";
import { TARGET_LOAD_FACTOR_RANGE } from "./route/routeModel";
import { FARE_POLICY_LIMITS } from "./route/farePolicy";
import { baseSlotFeeUsd, playerSlotsAt, rivalSlotsAt, backgroundSlots, routeSlots, terminalsOf, weeklySlotsTotal } from "./route/congestion";
import { defaultLayout, validateLayout } from "./fleet/layout";
import { initialMeta } from "./fleet/maintenance";
import { deliveryBalanceUsd, FINANCING_PARAMS } from "./fleet/lifecycle";
import { deliveredCollateralUsd, depositRefusal, isBankrupt, orderFundingRefusal, type ScheduledBalance } from "./finance/credit";
import { typeCanServe } from "./fleet/scheduler";
import { disposalQuote, withoutAircraft } from "./fleet/disposal";
import { homeHubOf, isBase, isOutstation, isOwnedHub, OUTSTATION_PARAMS, outstationBlockHours, outstationsOf, ownedHubsOf, routeHourSummary } from "./fleet/hubs";
import { makeRng, mixSeed } from "./rng";
import type { AircraftOrder, SimState } from "./state";
import { dayToDate, jan1Day } from "./time/calendar";
import { canOrderNew } from "./fleet/availability";
import { applyOfferCommand, type OfferCommand, type OfferResult } from "./offers";
import { applyRefit, type CabinCommand, type RefitResult } from "./cabin/refit";
import { DEFAULT_SERVICE_LEVEL, SERVICE_LEVEL_NAME, SERVICE_LEVELS } from "./cabin/experience";
import { CLASS_NAME } from "./cabin/rules";
import { applyPlannerCommand, type PlannerOk } from "./planner/commands";
import { applyAmenityCommand, type AmenityCommand, type AmenityResult } from "./amenities/amenities";
import type { PlannerCommand } from "./planner/types";
import { acceptDeal, counterDeal, declineDeal, proposeDeal, routeFloor, setIntegrationItem, type Deal, type DealBrand, type DealCommitment, type DealOutcome } from "./deals";
import { continueEndless } from "./campaign/campaign";

// ---------------------------------------------------------------------------
// Parameters (documented in MODEL.md section 6)
// ---------------------------------------------------------------------------
export const COMMAND_PARAMS = {
  maxWeeklyFrequency: 140,
  maxOrderCount: 200,
  /** Delivery lead time from order, months. Narrowbodies 6-18, widebodies 12-30. */
  deliveryMonths: { narrow: [6, 18], wide: [12, 30] } as Record<"narrow" | "wide", readonly [number, number]>,
  /** Months between successive aircraft of one order. */
  deliveryGapMonths: { narrow: 0.5, wide: 1 } as Record<"narrow" | "wide", number>,
  /** Discount off list: base + perLn x ln(count), capped. 1 aircraft 8%, 10 about 22%, 100 about 36%, max 40%. */
  discount: { base: 0.08, perLn: 0.06, max: 0.4 },
  /** Orders accepted for types up to this many years before their introYear. */
  orderLeadYears: 3,
  daysPerMonth: 30.4375,
  /** Cost to unlock a hub other than the home hub (the home hub is free). */
  hubUnlockUsd: 50_000_000,
  /** Cost to open an outstation (fleet/hubs.ts OUTSTATION_PARAMS). */
  outstationUsd: OUTSTATION_PARAMS.costUsd,
} as const;

export function orderDiscount(count: number): number {
  const d = COMMAND_PARAMS.discount;
  return Math.min(d.max, d.base + d.perLn * Math.log(Math.max(1, count)));
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------
export type CommandErrorCode =
  | "invalid_speed"
  | "unknown_airport"
  | "same_airport"
  | "unknown_type"
  | "invalid_frequency"
  | "invalid_fare"
  | "invalid_target_load_factor"
  | "out_of_range"
  | "runway_too_short"
  | "overwater_limit"
  | "airport_closed"
  | "no_suitable_aircraft"
  | "duplicate_route"
  | "unknown_route"
  | "invalid_count"
  | "invalid_layout"
  | "type_unavailable"
  | "insufficient_cash"
  | "unknown_offer"
  | "offer_expired"
  | "unknown_aircraft"
  | "aircraft_unavailable"
  | "no_change"
  | "insufficient_block_hours"
  | "insufficient_slots"
  | "invalid_fare_policy"
  | "unknown_policy"
  | "unknown_terminal"
  | "invalid_service_level"
  | "invalid_financing"
  | "already_hub"
  | "not_a_hub"
  | "credit_limit"
  | "unknown_order"
  | "aircraft_on_route"
  | "leased_aircraft"
  | "not_leased"
  | "bankrupt"
  | "unknown_category"
  | "invalid_category"
  | "already_outstation"
  | "outstation_full"
  | "invalid_amenity"
  | "deal_refused"
  | "no_deal"
  | "route_committed";

export interface CommandError {
  ok: false;
  error: CommandErrorCode;
  message: string;
}

export interface CommandResultMap {
  setSpeed: { ok: true; kind: "setSpeed"; speed: SimState["speed"] };
  openRoute: { ok: true; kind: "openRoute"; routeId: Id; route: Route; warnings: string[] };
  updateRoute: { ok: true; kind: "updateRoute"; routeId: Id; route: Route; warnings: string[] };
  closeRoute: { ok: true; kind: "closeRoute"; routeId: Id };
  setFarePolicy: { ok: true; kind: "setFarePolicy"; policy: FarePolicy; replaced: boolean };
  removeFarePolicy: { ok: true; kind: "removeFarePolicy"; id: Id };
  setHubTerminal: { ok: true; kind: "setHubTerminal"; airportId: Id; terminalId: Id };
  setServiceLevel: { ok: true; kind: "setServiceLevel"; cabin: CabinClass; level: ServiceLevel };
  setAircraftHub: { ok: true; kind: "setAircraftHub"; aircraftId: Id; hubId: Id };
  unlockHub: { ok: true; kind: "unlockHub"; airportId: Id; costUsd: number };
  openOutstation: { ok: true; kind: "openOutstation"; airportId: Id; costUsd: number };
  sellAircraft: { ok: true; kind: "sellAircraft"; aircraftId: Id; tail: string; proceedsUsd: number; creditLimitBeforeUsd: number; creditLimitAfterUsd: number };
  returnLease: { ok: true; kind: "returnLease"; aircraftId: Id; tail: string; feeUsd: number; monthlySavingUsd: number };
  cancelOrder: { ok: true; kind: "cancelOrder"; orderId: Id; cancelled: number; forfeitedUsd: number; balancesRelievedUsd: number };
  orderAircraft: {
    ok: true;
    kind: "orderAircraft";
    orderId: Id;
    aircraftIds: Id[];
    deliveryDays: Day[];
    discount: number;
    unitPriceUsd: number;
    depositUsd: number;
    financing: "purchase" | "lease";
  };
}

/** Assign an active aircraft to a base hub (fleet/hubs.ts). Routes it flies must start at that hub. */
/** Service level of one cabin for the airline (passenger experience and premium fares). */
export type ServiceCommand = { kind: "setServiceLevel"; cabin: CabinClass; level: ServiceLevel };

export type HubCommand = { kind: "setAircraftHub"; aircraftId: Id; hubId: Id } | { kind: "openOutstation"; airportId: Id } | ServiceCommand;

/**
 * Cancel the aircraft of an order that have not been delivered yet (a cure for financial distress). The deposit paid for them is
 * forfeited, and the balances that would have fallen due at their delivery are no longer owed. Delivered aircraft stay.
 */
export type FinanceCommand =
  | { kind: "cancelOrder"; orderId: Id }
  /** Sell an aircraft owned outright that flies no route. Proceeds (fleet/disposal.ts `saleValueUsd`) are paid into cash at once; the credit line loses its collateral. A cure for distress. */
  | { kind: "sellAircraft"; aircraftId: Id }
  /** Return a leased aircraft that flies no route, paying a termination fee of `DISPOSAL_PARAMS.leaseTerminationMonths` months of lease. Leases here have no end date, so there is no fee-free return. */
  | { kind: "returnLease"; aircraftId: Id };

/** Dismiss the end-of-campaign review and play on with no end date (campaign/campaign.ts). */
export type CampaignCommand = { kind: "continueEndless" };

/** Open a route flown by an aircraft category (planner/categories.ts) instead of one type. `route.typeId` is the planning type. */
export type CategoryRouteCommand = { kind: "openCategoryRoute"; route: Omit<Route, "id">; categoryId: Id };

/**
 * Takeover talks (deals/). Sim-owned like the planner commands, so contracts stay unchanged. Inbound offers come from rivals in
 * stepDay; `proposeDeal` opens talks to buy a rival. `counterDeal` is allowed once per deal.
 */
export type DealCommand =
  | { kind: "proposeDeal"; rivalId: Id; priceUsd: number }
  | { kind: "counterDeal"; priceUsd: number; transitionUsd?: number; commitment?: DealCommitment }
  | { kind: "acceptDeal"; brand: DealBrand }
  | { kind: "declineDeal" }
  /** Tick an item of the integration checklist after closing. */
  | { kind: "setIntegrationItem"; item: string; done: boolean };

export type AnyCommand = Command | OfferCommand | CabinCommand | PlannerCommand | HubCommand | FinanceCommand | CampaignCommand | CategoryRouteCommand | AmenityCommand | DealCommand;
type OfferOk = Exclude<OfferResult, CommandError>;
type FullResultMap = CommandResultMap & { acceptOffer: Extract<OfferOk, { kind: "acceptOffer" }>; dismissOffer: Extract<OfferOk, { kind: "dismissOffer" }>; refitAircraft: Extract<RefitResult, { ok: true }> }
  & { [K in PlannerCommand["kind"]]: Extract<PlannerOk, { kind: K }> }
  & { continueEndless: { ok: true; kind: "continueEndless" } }
  & { [K in Exclude<DealCommand["kind"], "setIntegrationItem">]: { ok: true; kind: K; deal: Deal; reply: string } }
  & { setIntegrationItem: { ok: true; kind: "setIntegrationItem" } }
  & { openCategoryRoute: { ok: true; kind: "openCategoryRoute"; routeId: Id; route: Route; categoryId: Id; warnings: string[] } }
  & { [K in AmenityCommand["kind"]]: Extract<AmenityResult, { ok: true }> & { kind: K } };
export type CommandResult<K extends AnyCommand["kind"] = AnyCommand["kind"]> = FullResultMap[K] | CommandError;
export type ResultOf<C extends AnyCommand> = CommandResult<C["kind"]>;

const fail = (error: CommandErrorCode, message: string): CommandError => ({ ok: false, error, message });

// ---------------------------------------------------------------------------
// Event queue
// ---------------------------------------------------------------------------
/** Append events to the pending queue (pure: returns a new state), dropping the oldest beyond the cap. */
export function pushEvents(state: SimState, events: SimEvent[]): SimState {
  if (events.length === 0) return state;
  const all = [...state.pendingEvents, ...events];
  const limit = state.params.eventQueueLimit;
  return { ...state, pendingEvents: all.length > limit ? all.slice(all.length - limit) : all };
}

/** Take every queued event; returns the events (oldest first) and a state with an empty queue. */
export function drainEvents(state: SimState): { state: SimState; events: SimEvent[] } {
  return { state: { ...state, pendingEvents: [] }, events: state.pendingEvents };
}

export const notice = (state: SimState, text: string): SimEvent => ({ kind: "notice", day: state.world.day, text });

// ---------------------------------------------------------------------------
// Route validation
// ---------------------------------------------------------------------------
interface RouteSpec {
  origin: Id;
  destination: Id;
  weeklyFrequency: number;
  fares: Fares;
  typeId: Id;
}

interface Validated {
  a: Airport;
  b: Airport;
  type: AircraftType;
  dist: number;
  warnings: string[];
}

/**
 * Why `type` may not fly a-b on `day`, or null when it may: closed or not-yet-open airports, range, runway on this sector, and the
 * twin-engine overwater limit. The single source of these rules for the open-route command and for UI previews.
 */
export function routeFeasibilityError(a: Airport, b: Airport, type: AircraftType, day: Day): { code: "airport_closed" | "out_of_range" | "runway_too_short" | "overwater_limit"; message: string } | null {
  for (const ap of [a, b]) {
    if (!airportOpen(ap.id, day)) {
      const c = closureOf(ap.id);
      return { code: "airport_closed", message: c ? `${ap.id} (${ap.name}) closed on ${dayLabel(c.day)}${c.replacedBy ? `; its traffic moved to ${c.replacedBy}` : ""}.` : `${ap.id} (${ap.name}) is not open yet.` };
    }
  }
  const dist = distanceKm(a, b);
  if (!isRangeFeasible(dist, type)) {
    return { code: "out_of_range", message: `${a.id}-${b.id} is ${Math.round(dist)} km; the ${type.name} (range ${type.rangeKm} km) cannot fly it with reserves.` };
  }
  const need = simRunwayM(type, dist);
  const short = a.runwayM < need ? a : b.runwayM < need ? b : null;
  if (short) {
    return { code: "runway_too_short", message: `${short.id} runway is ${short.runwayM} m; the ${type.name} needs ${Math.round(need)} m on this sector.` };
  }
  if (isOverwaterRoute(a, b) && !canFlyOverwater(type, a, b, dist)) {
    return { code: "overwater_limit", message: `${a.id}-${b.id} (${Math.round(dist)} km) counts as an overwater route (water or no diversion airports on the way, e.g. the Atlantic, Alaska to the lower 48); the ${type.name} may not be scheduled on it (twin-engine diversion limit).` };
  }
  return null;
}

/**
 * `unchanged` marks an edit to an existing route that keeps its pair and type and does not raise its frequency. Such an edit
 * can only free capacity, so the feasibility, slot, block-hour and outstation checks are skipped: a route that is over its own
 * type's hours (a merged route flown partly by inherited aircraft) must still accept a cut or a fare change.
 */
function validateRoute(state: SimState, spec: RouteSpec, selfId: Id | null, checkFleet: boolean, categoryId?: Id, unchanged = false): Validated | CommandError {
  const a = state.airports.find((x) => x.id === spec.origin);
  const b = state.airports.find((x) => x.id === spec.destination);
  if (!a) return fail("unknown_airport", `Unknown origin airport "${spec.origin}".`);
  if (!b) return fail("unknown_airport", `Unknown destination airport "${spec.destination}".`);
  if (a.id === b.id) return fail("same_airport", "Origin and destination must differ.");
  const type = state.aircraftTypes.find((t) => t.id === spec.typeId);
  if (!type) return fail("unknown_type", `Unknown aircraft type "${spec.typeId}".`);
  if (!Number.isInteger(spec.weeklyFrequency) || spec.weeklyFrequency < 1 || spec.weeklyFrequency > COMMAND_PARAMS.maxWeeklyFrequency) {
    return fail("invalid_frequency", `Weekly frequency must be a whole number from 1 to ${COMMAND_PARAMS.maxWeeklyFrequency}.`);
  }
  const f = spec.fares;
  const bad = (["F", "J", "W", "Y"] as const).find((c) => f[c] !== undefined && !(Number.isFinite(f[c]) && f[c]! > 0));
  if (!f || !Number.isFinite(f.Y) || f.Y <= 0 || bad) {
    return fail("invalid_fare", "Fares must be positive numbers and the economy (Y) fare is required.");
  }
  const dup = state.world.routes.find(
    (r) =>
      r.id !== selfId &&
      ((r.origin === a.id && r.destination === b.id) || (r.origin === b.id && r.destination === a.id)),
  );
  if (dup) return fail("duplicate_route", `${a.id}-${b.id} is already flown (${dup.id}); update that route instead.`);

  const dist = distanceKm(a, b);
  if (unchanged) return { a, b, type, dist, warnings: [] };
  const blocked = routeFeasibilityError(a, b, type, state.world.day);
  if (blocked) return fail(blocked.code, blocked.message);
  // Slots a week at both ends (not checked while the notional fleet can fly unowned types; same rule as block hours).
  if (!state.params.notionalFleet) {
    const need = routeSlots(spec);
    for (const ap of [a, b]) {
      const total = weeklySlotsTotal(ap);
      const others = playerSlotsAt(state, ap.id, selfId ?? undefined) + rivalSlotsAt(state, ap.id) + backgroundSlots(state.world.seed, ap);
      const available = Math.max(0, total - others);
      if (need > available) {
        return fail("insufficient_slots", `${a.id}-${b.id} at ${spec.weeklyFrequency}/wk needs ${need} slots a week at ${ap.id}; ${available} are available (${total} total, ${others} used by others and your other routes).`);
      }
    }
  }

  // Block-hour pool of the origin hub: the route's aircraft category if it has one, else its type (not checked while the
  // notional fleet can fly unowned types).
  const category = categoryId ?? (selfId ? routeCategoryOf(state.planner, selfId) : undefined);
  if (!state.params.notionalFleet && category) {
    const cat = state.planner!.categories![category]!;
    const need = spec.weeklyFrequency * 2 * blockHours(distanceKm(a, b), type);
    const pool = categoryBlockHours(state, category, a.id, selfId ?? undefined);
    if (need > pool.free + 1e-9) {
      return fail(
        "insufficient_block_hours",
        `${a.id}-${b.id} at ${spec.weeklyFrequency}/wk in "${cat.name}" needs about ${need.toFixed(1)} block hours a week from ${a.id}; ${Math.max(0, pool.free).toFixed(1)} are free there (${pool.available.toFixed(1)} available, ${pool.used.toFixed(1)} used).`,
      );
    }
  } else if (!state.params.notionalFleet) {
    const h = routeHourSummary(state, a.id, b.id, type.id, spec.weeklyFrequency, selfId ?? undefined);
    if (h.needed > h.free + 1e-9) {
      // After a merger other types can fly the route; this check counts only its own type, so say so and point at the fix.
      const sched = selfId ? state.routeReports[selfId]?.scheduling : undefined;
      const typeOf = new Map(state.world.fleet.map((f) => [f.id, f.typeId] as const));
      const others = [...new Set((sched?.aircraftIds ?? []).map((id) => typeOf.get(id)).filter((t): t is string => !!t && t !== type.id))];
      const names = others.map((t) => state.aircraftTypes.find((x) => x.id === t)?.name ?? t);
      return fail(
        "insufficient_block_hours",
        `${a.id}-${b.id} at ${spec.weeklyFrequency}/wk on the ${type.name} needs ${h.needed.toFixed(1)} block hours a week from ${a.id}; ${Math.max(0, h.free).toFixed(1)} are free there (${h.available.toFixed(1)} available, ${h.used.toFixed(1)} used).` +
          (names.length ? ` The ${names.join(" and ")} also ${names.length > 1 ? "fly" : "flies"} it today, but only ${type.name} hours count here: put the route in a size category to pool them.` : ""),
      );
    }
  }

  // Outstation cap at either end: the player's flights touching an outstation use at most OUTSTATION_PARAMS.blockHoursPerWeek.
  for (const ap of [a, b]) {
    if (!isOutstation(state, ap.id)) continue;
    const need = spec.weeklyFrequency * 2 * blockHours(dist, type);
    const cap = outstationBlockHours(state, ap.id, selfId ?? undefined);
    if (need > cap.free + 1e-9) {
      return fail(
        "outstation_full",
        `${a.id}-${b.id} at ${spec.weeklyFrequency}/wk needs ${need.toFixed(1)} block hours a week at the ${ap.id} outstation; ${Math.max(0, cap.free).toFixed(1)} of its ${cap.available} are free. Make ${ap.id} a hub (${usdM(COMMAND_PARAMS.hubUnlockUsd)}) for unlimited hours.`,
      );
    }
  }

  const warnings: string[] = [];
  if (checkFleet && !category) {
    const owned = state.world.fleet.filter((ac) => ac.status !== "stored");
    const sameType = owned.filter((ac) => ac.typeId === type.id);
    if (sameType.length > 0) {
      if (sameType.every((ac) => ac.status === "delivery")) warnings.push(`All ${type.id} aircraft are still on order; the route cannot fly until the first is delivered.`);
    } else {
      const subs = owned.filter((ac) => {
        const t = state.aircraftTypes.find((x) => x.id === ac.typeId);
        return t !== undefined && t.widebody === type.widebody && typeCanServe(a, b, t);
      });
      if (subs.length === 0) {
        return fail("no_suitable_aircraft", `No aircraft in the fleet can fly ${a.id}-${b.id}. Order or acquire a ${type.name} or similar first.`);
      }
      warnings.push(`No ${type.id} in the fleet; the scheduler will substitute ${subs[0]!.typeId} or similar.`);
    }
  }
  return { a, b, type, dist, warnings };
}

function nextId(state: SimState, kind: keyof SimState["counters"]): { id: number; counters: SimState["counters"] } {
  const id = state.counters[kind] + 1;
  return { id, counters: { ...state.counters, [kind]: id } };
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------
const yearStartDay = jan1Day;

function doOrder(state: SimState, cmd: Extract<Command, { kind: "orderAircraft" }>): { state: SimState; result: CommandResult<"orderAircraft"> } {
  const type = state.aircraftTypes.find((t) => t.id === cmd.typeId);
  if (!type) return { state, result: fail("unknown_type", `Unknown aircraft type "${cmd.typeId}".`) };
  const deliveryHub = cmd.deliveryHubId ?? homeHubOf(state);
  if (!isBase(state, deliveryHub)) {
    return { state, result: fail("not_a_hub", `${deliveryHub} is not one of your hubs or outstations; new aircraft can only be delivered to one of them.`) };
  }
  if (!Number.isInteger(cmd.count) || cmd.count < 1 || cmd.count > COMMAND_PARAMS.maxOrderCount) {
    return { state, result: fail("invalid_count", `Order size must be a whole number from 1 to ${COMMAND_PARAMS.maxOrderCount}.`) };
  }
  const year = dayToDate(state.world.day).year;
  if (!canOrderNew(type, year, COMMAND_PARAMS.orderLeadYears)) {
    return {
      state,
      result: fail(
        "type_unavailable",
        type.endYear !== null && type.endYear < year
          ? `The ${type.name} went out of production in ${type.endYear}.`
          : `The ${type.name} is not offered until ${type.introYear}.`,
      ),
    };
  }
  const layout = cmd.layout && cmd.layout.sections?.length ? cmd.layout : defaultLayout(type);
  const bad = validateLayout(type, layout);
  if (bad) return { state, result: fail("invalid_layout", bad.message) };

  const financing = cmd.financing ?? "purchase";
  if (financing !== "purchase" && financing !== "lease") {
    return { state, result: fail("invalid_financing", `Financing must be "purchase" or "lease".`) };
  }

  const discount = orderDiscount(cmd.count);
  const unitPriceUsd = type.listPriceUsdM * 1e6 * (1 - discount);
  // Purchase: a share of the net price now, the rest at delivery. Lease: a down payment on list price now, lease payments from delivery.
  const unitDownUsd = financing === "purchase"
    ? unitPriceUsd * FINANCING_PARAMS.purchaseDownFraction
    : type.listPriceUsdM * 1e6 * FINANCING_PARAMS.leaseDownFractionOfList;
  const depositUsd = unitDownUsd * cmd.count;
  // Same credit-line rule for leases and purchases: cash after the deposit may go negative within the credit limit.
  const depositNo = depositRefusal(state, depositUsd, financing === "purchase" ? "deposit" : "down payment");
  if (depositNo) return { state, result: fail("credit_limit", depositNo) };

  const { id: orderNum, counters: c1 } = nextId(state, "order");
  const orderId = `order-${orderNum}`;
  const rng = makeRng(mixSeed(state.world.seed, orderNum * 7919 + state.world.day));
  const kind = type.widebody ? "wide" : "narrow";
  const [lo, hi] = COMMAND_PARAMS.deliveryMonths[kind];
  const gap = COMMAND_PARAMS.deliveryGapMonths[kind];
  const first = lo + rng() * Math.max(0, hi - lo - Math.min(hi - lo, (cmd.count - 1) * gap)) ;
  const introDay = yearStartDay(type.introYear);
  const aircraft: Aircraft[] = [];
  const meta = { ...state.fleetMeta };
  const deliveryDays: Day[] = [];
  let counters = c1;
  for (let i = 0; i < cmd.count; i++) {
    const months = Math.min(hi, first + i * gap);
    const day = Math.max(introDay + Math.floor(i * gap * COMMAND_PARAMS.daysPerMonth), state.world.day + Math.round(months * COMMAND_PARAMS.daysPerMonth));
    const n = nextId({ ...state, counters }, "aircraft");
    counters = n.counters;
    const ac: Aircraft = {
      id: `ac-${n.id}`,
      typeId: type.id,
      tailNumber: `N${String(n.id).padStart(3, "0")}SP`,
      layout,
      status: "delivery",
      hubId: deliveryHub,
      ageDays: 0,
      hoursSinceCheck: { A: 0, B: 0, C: 0, D: 0 },
      financing,
    };
    const m = initialMeta(ac, rng);
    m.deliveryDay = day;
    m.orderId = orderId;
    meta[ac.id] = m;
    aircraft.push(ac);
    deliveryDays.push(day);
  }
  // Funding guard: the balances due at delivery (all open purchase orders plus this one) must stay within the credit line.
  if (financing === "purchase") {
    const balance = unitPriceUsd * (1 - FINANCING_PARAMS.purchaseDownFraction);
    const added: ScheduledBalance[] = deliveryDays.map((day) => ({ day, orderId, amountUsd: balance, collateralUsd: deliveredCollateralUsd(type.listPriceUsdM * 1e6) }));
    const refusal = orderFundingRefusal(state, depositUsd, added);
    if (refusal) return { state, result: fail("credit_limit", refusal) };
  }
  const order: AircraftOrder = {
    id: orderId, typeId: type.id, count: cmd.count, layout, orderDay: state.world.day, discount, unitPriceUsd, depositUsd, financing,
    aircraftIds: aircraft.map((a) => a.id), deliveryDays,
    // Recurring ownership cost follows the net price paid, as for offer orders.
    ownershipFactor: unitPriceUsd / (type.listPriceUsdM * 1e6),
  };
  const firstDate = dayToDate(Math.min(...deliveryDays));
  const terms = financing === "purchase"
    ? `Deposit ${usdM(depositUsd)} paid; ${usdM(unitPriceUsd * (1 - FINANCING_PARAMS.purchaseDownFraction) * cmd.count)} due at delivery.`
    : `Lease down payment ${usdM(depositUsd)} paid; lease payments start at delivery.`;
  const text = `Ordered ${cmd.count} x ${type.id} on ${financing} at ${(discount * 100).toFixed(0)}% off list (${usdM(unitPriceUsd)} each). ${terms} First delivery ${firstDate.year}-${String(firstDate.month + 1).padStart(2, "0")}.`;
  const next: SimState = pushEvents(
    {
      ...state,
      world: {
        ...state.world, cash: state.world.cash - depositUsd, fleet: [...state.world.fleet, ...aircraft],
        cashLog: [...(state.world.cashLog ?? []), { day: state.world.day, amountUsd: -depositUsd, text: `${financing === "purchase" ? "Aircraft deposit" : "Lease down payment (not refunded)"}: ${cmd.count} x ${type.id}` }],
      },
      fleetMeta: meta,
      orders: [...state.orders, order],
      counters,
    },
    [notice(state, text)],
  );
  return {
    state: next,
    result: { ok: true, kind: "orderAircraft", orderId, aircraftIds: order.aircraftIds, deliveryDays, discount, unitPriceUsd, depositUsd, financing },
  };
}

function doCancelOrder(state: SimState, orderId: Id): { state: SimState; result: CommandResult<"cancelOrder"> } {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return { state, result: fail("unknown_order", `No order with id "${orderId}".`) };
  const waiting = new Set(state.world.fleet.filter((a) => a.status === "delivery").map((a) => a.id));
  const gone = order.aircraftIds.filter((id) => waiting.has(id));
  if (gone.length === 0) return { state, result: fail("aircraft_unavailable", `Every aircraft on ${orderId} has been delivered; there is nothing left to cancel.`) };
  const keep = order.aircraftIds.filter((id) => !waiting.has(id));
  const perAircraftDeposit = order.depositUsd / order.count;
  const forfeited = perAircraftDeposit * gone.length;
  const relieved = order.financing === "purchase" ? deliveryBalanceUsd(order) * gone.length : 0;
  const dropped = new Set(gone);
  const fleetMeta = { ...state.fleetMeta };
  for (const id of gone) delete fleetMeta[id];
  const orders = keep.length === 0
    ? state.orders.filter((o) => o.id !== orderId)
    : state.orders.map((o) => (o.id !== orderId ? o : {
      ...o, count: keep.length, depositUsd: perAircraftDeposit * keep.length, aircraftIds: keep,
      deliveryDays: o.deliveryDays.filter((_, i) => !dropped.has(o.aircraftIds[i]!)),
    }));
  const text = `Cancelled ${gone.length} undelivered aircraft on ${orderId}: ${usdM(forfeited)} deposit forfeited, ${usdM(relieved)} of delivery balances no longer owed.`;
  const next = pushEvents(
    { ...state, world: { ...state.world, fleet: state.world.fleet.filter((a) => !dropped.has(a.id)) }, fleetMeta, orders },
    [notice(state, text)],
  );
  return { state: next, result: { ok: true, kind: "cancelOrder", orderId, cancelled: gone.length, forfeitedUsd: forfeited, balancesRelievedUsd: relieved } };
}

/** Sell an owned aircraft or return a leased one (fleet/disposal.ts holds the rules and the price). Cash moves at once and is logged. */
function doDispose(state: SimState, aircraftId: Id, action: "sell" | "return"): { state: SimState; result: CommandResult<"sellAircraft"> | CommandResult<"returnLease"> } {
  const q = disposalQuote(state, aircraftId, action);
  if (!q.ok) return { state, result: fail(q.error, q.message) };
  const delta = q.proceedsUsd - q.feeUsd;
  const text = action === "sell"
    ? `Sold ${q.tail} (${q.typeId}) for ${usdM(q.proceedsUsd)}. Credit line ${usdM(q.creditLimitBeforeUsd)} to ${usdM(q.creditLimitAfterUsd)}.`
    : `Returned leased ${q.tail} (${q.typeId}) for a ${usdM(q.feeUsd)} termination fee. Lease and overhead of ${usdM(q.monthlySavingUsd)} a month stop.`;
  const gone = withoutAircraft(state, aircraftId);
  const next = pushEvents(
    { ...gone, world: { ...gone.world, cash: gone.world.cash + delta, cashLog: [...(gone.world.cashLog ?? []), { day: state.world.day, amountUsd: delta, text }] } },
    [notice(state, text)],
  );
  return action === "sell"
    ? { state: next, result: { ok: true, kind: "sellAircraft", aircraftId, tail: q.tail, proceedsUsd: q.proceedsUsd, creditLimitBeforeUsd: q.creditLimitBeforeUsd, creditLimitAfterUsd: q.creditLimitAfterUsd } }
    : { state: next, result: { ok: true, kind: "returnLease", aircraftId, tail: q.tail, feeUsd: q.feeUsd, monthlySavingUsd: q.monthlySavingUsd } };
}

// ---------------------------------------------------------------------------
// Fare policies
// ---------------------------------------------------------------------------
const ROUTE_CATEGORIES: readonly RouteCategory[] = ["short", "medium", "long", "ultra-long", "hub-spoke", "point-to-point", "domestic", "international"];

function doSetFarePolicy(state: SimState, p: FarePolicy): { state: SimState; result: CommandResult<"setFarePolicy"> } {
  const bad = (m: string) => ({ state, result: fail("invalid_fare_policy", m) as CommandError });
  if (!p || typeof p.id !== "string" || p.id.trim() === "") return bad("A fare policy needs an id.");
  if (typeof p.name !== "string" || p.name.trim() === "") return bad("A fare policy needs a name.");
  const { min, max } = FARE_POLICY_LIMITS.targetLoadFactor;
  if (p.targetLoadFactor !== null && !(Number.isFinite(p.targetLoadFactor) && p.targetLoadFactor >= min && p.targetLoadFactor <= max)) {
    return bad(`Target load factor must be between ${Math.round(min * 100)}% and ${Math.round(max * 100)}%, or blank for none.`);
  }
  const md = FARE_POLICY_LIMITS.connectionMarkdown;
  if (!(Number.isFinite(p.connectionMarkdown) && p.connectionMarkdown >= md.min && p.connectionMarkdown <= md.max)) {
    return bad(`Connection markdown must be between ${md.min} and ${md.max}.`);
  }
  if (p.scope !== "all") {
    if (!p.scope || typeof p.scope !== "object") return bad('Scope must be "all" or { categories?, routeIds? }.');
    const cats = p.scope.categories ?? [];
    const badCat = cats.find((c) => !ROUTE_CATEGORIES.includes(c));
    if (!Array.isArray(cats) || badCat !== undefined) return bad(`Unknown route category "${String(badCat)}".`);
    const ids = p.scope.routeIds ?? [];
    if (!Array.isArray(ids)) return bad("routeIds must be a list.");
    const missing = ids.find((id) => !state.world.routes.some((r) => r.id === id));
    if (missing !== undefined) return bad(`Unknown route "${missing}" in the policy scope.`);
  }
  const list = state.world.farePolicies ?? [];
  const replaced = list.some((x) => x.id === p.id);
  const policy: FarePolicy = { ...p, scope: p.scope === "all" ? "all" : { ...p.scope } };
  const farePolicies = replaced ? list.map((x) => (x.id === p.id ? policy : x)) : [...list, policy];
  return {
    state: pushEvents({ ...state, world: { ...state.world, farePolicies } }, [notice(state, `${replaced ? "Updated" : "Added"} fare policy "${p.name}".`)]),
    result: { ok: true, kind: "setFarePolicy", policy, replaced },
  };
}

// ---------------------------------------------------------------------------
// applyCommand
// ---------------------------------------------------------------------------
/** Apply a UI command. Pure: returns the new state and a typed result; the input state is not modified. */
export function applyCommand<C extends AnyCommand>(state: SimState, cmd: C): { state: SimState; result: ResultOf<C> } {
  const out = apply(state, cmd);
  return out as { state: SimState; result: ResultOf<C> };
}

function dealResult(kind: Exclude<DealCommand["kind"], "setIntegrationItem">, out: { state: SimState; outcome: DealOutcome }): { state: SimState; result: CommandResult } {
  if (!out.outcome.ok) return { state: out.state, result: fail(out.outcome.code, out.outcome.message) };
  return { state: out.state, result: { ok: true, kind, deal: out.outcome.deal, reply: out.outcome.reply } as CommandResult };
}

function apply(state: SimState, cmd: AnyCommand): { state: SimState; result: CommandResult } {
  // A bankrupt airline accepts no commands: the game is over (start a new game or load a save).
  if (isBankrupt(state)) return { state, result: fail("bankrupt", "The airline is bankrupt. Load a save or start a new game.") };
  switch (cmd.kind) {
    case "acceptOffer":
    case "dismissOffer":
      return applyOfferCommand(state, cmd);
    case "refitAircraft":
      return applyRefit(state, cmd);
    case "pinAircraft":
    case "createCategory":
    case "updateCategory":
    case "deleteCategory":
    case "setAircraftCategory":
    case "setRouteCategory":
    case "setRouteTypes":
    case "reserveAircraft":
    case "applyCover":
    case "ignoreGap":
      return applyPlannerCommand(state, cmd);
    case "setSpeed": {
      if (![0, 1, 2, 3, 4, 5].includes(cmd.speed)) return { state, result: fail("invalid_speed", "Speed must be 0 to 5.") };
      return { state: { ...state, speed: cmd.speed }, result: { ok: true, kind: "setSpeed", speed: cmd.speed } };
    }
    case "openRoute": {
      const v = validateRoute(state, cmd.route, null, true);
      if ("ok" in v) return { state, result: v };
      const { id, counters } = nextId(state, "route");
      const route: Route = { ...cmd.route, id: `route-${id}`, fares: { ...cmd.route.fares } };
      const next = pushEvents(
        { ...state, world: { ...state.world, routes: [...state.world.routes, route] }, counters },
        [notice(state, `Opened ${v.a.id}-${v.b.id}: ${route.weeklyFrequency}/wk with ${route.typeId} (${Math.round(v.dist)} km).`)],
      );
      return { state: next, result: { ok: true, kind: "openRoute", routeId: route.id, route, warnings: v.warnings } };
    }
    case "openCategoryRoute": {
      const cat = state.planner?.categories?.[cmd.categoryId];
      if (!cat) return { state, result: fail("unknown_category", `No aircraft category "${cmd.categoryId}".`) };
      const v = validateRoute(state, cmd.route, null, true, cat.id);
      if ("ok" in v) return { state, result: v };
      const { id, counters } = nextId(state, "route");
      const route: Route = { ...cmd.route, id: `route-${id}`, fares: { ...cmd.route.fares } };
      const planner = { ...(state.planner ?? EMPTY_PLANNER), routeCategory: { ...(state.planner?.routeCategory ?? {}), [route.id]: cat.id } };
      const next = pushEvents(
        { ...state, world: { ...state.world, routes: [...state.world.routes, route] }, counters, planner },
        [notice(state, `Opened ${v.a.id}-${v.b.id}: ${route.weeklyFrequency}/wk flown by "${cat.name}" (${Math.round(v.dist)} km).`)],
      );
      return { state: next, result: { ok: true, kind: "openCategoryRoute", routeId: route.id, route, categoryId: cat.id, warnings: v.warnings } };
    }
    case "updateRoute": {
      const cur = state.world.routes.find((r) => r.id === cmd.id);
      if (!cur) return { state, result: fail("unknown_route", `No route with id "${cmd.id}".`) };
      const { id: _ignored, targetLoadFactor: target, ...patch } = cmd.patch as typeof cmd.patch & { id?: Id };
      const { min, max } = TARGET_LOAD_FACTOR_RANGE;
      if (target !== undefined && target !== null && !(Number.isFinite(target) && target >= min && target <= max)) {
        return { state, result: fail("invalid_target_load_factor", `Target load factor must be between ${Math.round(min * 100)}% and ${Math.round(max * 100)}%.`) };
      }
      const merged: Route = { ...cur, ...(patch as Partial<Route>), id: cur.id };
      const floor = routeFloor(state, cur.id);
      if (floor && (merged.weeklyFrequency < floor.min || merged.origin !== cur.origin || merged.destination !== cur.destination)) {
        return { state, result: fail("route_committed", `${cur.origin}-${cur.destination} is committed at ${floor.min} or more round trips a week until ${dayLabel(floor.untilDay)} under the takeover agreement.`) };
      }
      if (target === null) delete merged.targetLoadFactor;
      else if (target !== undefined) merged.targetLoadFactor = target;
      const pairOrTypeChanged = merged.origin !== cur.origin || merged.destination !== cur.destination || merged.typeId !== cur.typeId;
      const v = validateRoute(state, merged, cur.id, pairOrTypeChanged, undefined, !pairOrTypeChanged && merged.weeklyFrequency <= cur.weeklyFrequency);
      if ("ok" in v) return { state, result: v };
      const next = pushEvents(
        { ...state, world: { ...state.world, routes: state.world.routes.map((r) => (r.id === cur.id ? merged : r)) } },
        [notice(state, `Updated ${v.a.id}-${v.b.id}: ${merged.weeklyFrequency}/wk, Y $${Math.round(merged.fares.Y)}, ${merged.typeId}.`)],
      );
      return { state: next, result: { ok: true, kind: "updateRoute", routeId: cur.id, route: merged, warnings: v.warnings } };
    }
    case "closeRoute": {
      const cur = state.world.routes.find((r) => r.id === cmd.id);
      if (!cur) return { state, result: fail("unknown_route", `No route with id "${cmd.id}".`) };
      const floor = routeFloor(state, cur.id);
      if (floor) return { state, result: fail("route_committed", `${cur.origin}-${cur.destination} is committed at ${floor.min} or more round trips a week until ${dayLabel(floor.untilDay)} under the takeover agreement.`) };
      const { [cur.id]: _gone, ...reports } = state.routeReports;
      const next = pushEvents(
        { ...state, world: { ...state.world, routes: state.world.routes.filter((r) => r.id !== cur.id) }, routeReports: reports },
        [notice(state, `Closed ${cur.origin}-${cur.destination}.`)],
      );
      return { state: next, result: { ok: true, kind: "closeRoute", routeId: cur.id } };
    }
    case "orderAircraft":
      return doOrder(state, cmd);
    case "setFarePolicy":
      return doSetFarePolicy(state, cmd.policy);
    case "removeFarePolicy": {
      const list = state.world.farePolicies ?? [];
      const cur = list.find((p) => p.id === cmd.id);
      if (!cur) return { state, result: fail("unknown_policy", `No fare policy with id "${cmd.id}".`) };
      return {
        state: pushEvents({ ...state, world: { ...state.world, farePolicies: list.filter((p) => p.id !== cmd.id) } }, [notice(state, `Removed fare policy "${cur.name}".`)]),
        result: { ok: true, kind: "removeFarePolicy", id: cmd.id },
      };
    }
    case "setHubTerminal": {
      const ap = state.airports.find((x) => x.id === cmd.airportId);
      if (!ap) return { state, result: fail("unknown_airport", `Unknown airport "${cmd.airportId}".`) };
      const t = terminalsOf(ap).find((x) => x.id === cmd.terminalId);
      if (!t) return { state, result: fail("unknown_terminal", `${ap.id} has no terminal "${cmd.terminalId}" (${terminalsOf(ap).map((x) => x.id).join(", ")}).`) };
      if ((state.world.hubTerminals ?? {})[ap.id] === t.id) return { state, result: fail("no_change", `${ap.id} already uses ${t.name}.`) };
      return {
        state: pushEvents({ ...state, world: { ...state.world, hubTerminals: { ...state.world.hubTerminals, [ap.id]: t.id } } }, [notice(state, `${ap.id}: now operating from ${t.name} (fee x${t.feeMultiplier}, $${Math.round(baseSlotFeeUsd(ap) * t.feeMultiplier)} a slot).`)]),
        result: { ok: true, kind: "setHubTerminal", airportId: ap.id, terminalId: t.id },
      };
    }
    case "setServiceLevel": {
      if (!SERVICE_LEVELS.includes(cmd.level)) return { state, result: fail("invalid_service_level", `Unknown service level "${String(cmd.level)}".`) };
      if (!(cmd.cabin in CLASS_NAME)) return { state, result: fail("invalid_service_level", `Unknown cabin "${String(cmd.cabin)}".`) };
      const cur = state.world.serviceLevels?.[cmd.cabin] ?? DEFAULT_SERVICE_LEVEL;
      if (cur === cmd.level) return { state, result: fail("no_change", `${CLASS_NAME[cmd.cabin]} service is already ${SERVICE_LEVEL_NAME[cmd.level].toLowerCase()}.`) };
      const serviceLevels = { ...state.world.serviceLevels, [cmd.cabin]: cmd.level };
      return {
        state: pushEvents({ ...state, world: { ...state.world, serviceLevels } }, [notice(state, `${CLASS_NAME[cmd.cabin]} service set to ${SERVICE_LEVEL_NAME[cmd.level].toLowerCase()}.`)]),
        result: { ok: true, kind: "setServiceLevel", cabin: cmd.cabin, level: cmd.level },
      };
    }
    case "setAircraftHub": {
      const ac = state.world.fleet.find((x) => x.id === cmd.aircraftId);
      if (!ac) return { state, result: fail("unknown_aircraft", `No aircraft "${cmd.aircraftId}".`) };
      // Aircraft on order may change the hub they are delivered to.
      if (ac.status !== "active" && ac.status !== "delivery") return { state, result: fail("aircraft_unavailable", `${ac.tailNumber} is ${ac.status}; only active aircraft and aircraft on order can change hub.`) };
      if (!state.airports.some((x) => x.id === cmd.hubId)) return { state, result: fail("unknown_airport", `Unknown hub airport "${cmd.hubId}".`) };
      if (!isBase(state, cmd.hubId)) return { state, result: fail("not_a_hub", `${cmd.hubId} is not one of your hubs or outstations. Open an outstation (${usdM(COMMAND_PARAMS.outstationUsd)}) or a hub (${usdM(COMMAND_PARAMS.hubUnlockUsd)}) there first.`) };
      const fleet = state.world.fleet.map((x) => (x.id === ac.id ? { ...x, hubId: cmd.hubId } : x));
      return {
        state: pushEvents({ ...state, world: { ...state.world, fleet } }, [notice(state, ac.status === "delivery" ? `${ac.tailNumber} will now be delivered to ${cmd.hubId}.` : `${ac.tailNumber} now based at ${cmd.hubId}.`)]),
        result: { ok: true, kind: "setAircraftHub", aircraftId: ac.id, hubId: cmd.hubId },
      };
    }
    case "cancelOrder":
      return doCancelOrder(state, cmd.orderId);
    case "setIfe":
    case "setWifi":
    case "setLounge":
    case "setLoyalty":
    case "signCardDeal":
    case "endCardDeal": {
      const r = applyAmenityCommand(state, cmd);
      if (!r.result.ok) return { state, result: fail(r.result.error, r.result.message) };
      return { state: r.notice ? pushEvents(r.state, [notice(r.state, r.notice)]) : r.state, result: r.result as CommandResult };
    }
    case "proposeDeal":
      return dealResult("proposeDeal", proposeDeal(state, cmd.rivalId, cmd.priceUsd));
    case "counterDeal":
      return dealResult("counterDeal", counterDeal(state, cmd));
    case "acceptDeal":
      return dealResult("acceptDeal", acceptDeal(state, cmd.brand));
    case "declineDeal":
      return dealResult("declineDeal", declineDeal(state));
    case "setIntegrationItem": {
      const next = setIntegrationItem(state, cmd.item, cmd.done);
      if (!next) return { state, result: fail("no_deal", "There is no integration checklist.") };
      return { state: next, result: { ok: true, kind: "setIntegrationItem" } };
    }
    case "continueEndless":
      return { state: continueEndless(state), result: { ok: true, kind: "continueEndless" } };
    case "sellAircraft":
      return doDispose(state, cmd.aircraftId, "sell");
    case "returnLease":
      return doDispose(state, cmd.aircraftId, "return");
    case "unlockHub": {
      const ap = state.airports.find((x) => x.id === cmd.airportId);
      if (!ap) return { state, result: fail("unknown_airport", `Unknown airport "${cmd.airportId}".`) };
      if (isOwnedHub(state, ap.id)) return { state, result: fail("already_hub", `${ap.id} is already one of your hubs.`) };
      const cost = COMMAND_PARAMS.hubUnlockUsd;
      if (state.world.cash < cost) {
        return { state, result: fail("insufficient_cash", `Unlocking ${ap.id} costs ${usdM(cost)} but cash is ${usdM(state.world.cash)}.`) };
      }
      const text = `Unlocked ${ap.id} (${ap.name}) as a hub for ${usdM(cost)}.`;
      const next = pushEvents(
        {
          ...state,
          world: {
            ...state.world,
            cash: state.world.cash - cost,
            ownedHubs: [...ownedHubsOf(state), ap.id].sort(),
            cashLog: [...(state.world.cashLog ?? []), { day: state.world.day, amountUsd: -cost, text }],
          },
          // An outstation upgraded to a hub stops being an outstation (and its block-hour cap).
          ...(state.outstations?.includes(ap.id) ? { outstations: state.outstations.filter((x) => x !== ap.id) } : {}),
        },
        [notice(state, text)],
      );
      return { state: next, result: { ok: true, kind: "unlockHub", airportId: ap.id, costUsd: cost } };
    }
    case "openOutstation": {
      const ap = state.airports.find((x) => x.id === cmd.airportId);
      if (!ap) return { state, result: fail("unknown_airport", `Unknown airport "${cmd.airportId}".`) };
      if (isOwnedHub(state, ap.id)) return { state, result: fail("already_hub", `${ap.id} is already one of your hubs.`) };
      if (isOutstation(state, ap.id)) return { state, result: fail("already_outstation", `${ap.id} is already one of your outstations.`) };
      const cost = COMMAND_PARAMS.outstationUsd;
      if (state.world.cash < cost) {
        return { state, result: fail("insufficient_cash", `Opening an outstation at ${ap.id} costs ${usdM(cost)} but cash is ${usdM(state.world.cash)}.`) };
      }
      const text = `Opened an outstation at ${ap.id} (${ap.name}) for ${usdM(cost)}: up to ${OUTSTATION_PARAMS.blockHoursPerWeek} block hours a week.`;
      const next = pushEvents(
        {
          ...state,
          world: { ...state.world, cash: state.world.cash - cost, cashLog: [...(state.world.cashLog ?? []), { day: state.world.day, amountUsd: -cost, text }] },
          outstations: [...outstationsOf(state), ap.id].sort(),
        },
        [notice(state, text)],
      );
      return { state: next, result: { ok: true, kind: "openOutstation", airportId: ap.id, costUsd: cost } };
    }
  }
}
