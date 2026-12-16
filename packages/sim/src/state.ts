import type {
  AircraftType, Airport, CabinLayout, Day, FinanceSnapshot, Id, MarketSnapshot, SimEvent, WorldState,
} from "@arg/contracts";
import type { RouteEvaluation } from "./finance/ledger";
import type { Offer } from "./offers/types";
import type { BankruptcyRecord, RivalsState } from "./rivals/types";
import type { RouteConnecting } from "./route/network";
import type { RouteExperience } from "./cabin/experience";
import type { PlannerState } from "./planner/types";
import type { AmenityState } from "./amenities/amenities";
import type { ValuationPoint } from "./finance/valuation";
import type { FuelShock } from "./finance/fuel";

// ---------------------------------------------------------------------------
// SimState: WorldState (from contracts) plus sim-internal state
// ---------------------------------------------------------------------------

export interface RouteScheduling {
  /** Round trips per week the scheduler actually covered (integer). */
  scheduledFrequency: number;
  /** Requested minus scheduled round trips per week ("under-supplied"). */
  underSupplied: number;
  /** Aircraft flying this route today, largest share first. */
  aircraftIds: Id[];
  /** Round trips covered by an aircraft of a different type than the route requested. */
  substitutedFrequency: number;
  /** Block hours per week this route uses across the fleet. */
  blockHoursPerWeek: number;
  /** Round trips per week each assigned aircraft flies on this route (aircraft id to count). Absent in older saves. */
  roundTripsByAircraft?: Record<Id, number>;
}

/** Latest per-route result, for the UI "why" ledger. Weekly figures; the daily P&L is weekly / 7. */
export interface RouteReport {
  routeId: Id;
  day: number;
  evaluation: RouteEvaluation;
  /** Load factor of the route's own (local) passengers, before hub connecting traffic is added (`evaluation.loadFactor` includes it). */
  localLoadFactor?: number;
  /**
   * Load factor points the weekly fare solve aims the local passengers below the target, learnt from how far the whole flight
   * (connections included) ended above it (FARE_SOLVER_PARAMS.bias...). 0 or absent = none.
   */
  fareSolveBias?: number;
  /**
   * Load factor the flight would have if every passenger who wanted it flew: local passengers plus connecting passengers asked,
   * before the target's load cap (see NetworkInput.loadCap). Above the target, the fare solve raises fares. Absent = loadFactor.
   */
  demandLoadFactor?: number;
  market: MarketSnapshot;
  operatedFraction: number;
  /** True when the player owns no aircraft of the route's type, so ownership is notionally leased. */
  notionalFleet: boolean;
  /** Demand noise factor applied to this report's day (1 = none). Lets forecasts reuse the same day. Absent in older saves. */
  demandScale?: number;
  /** Scheduler outcome; null in notional-fleet mode (no real aircraft to schedule). */
  scheduling: RouteScheduling | null;
  /** Connecting (hub) passengers carried on this route and already included in `evaluation`; absent when there are none. */
  connecting?: RouteConnecting;
  /** Passenger experience of the cabins flown (score and fare multiplier per cabin). Absent in older saves. */
  experience?: RouteExperience;
  /** Set while the fare floor stopped the last weekly cut (kept until the next weekly solve): the floor fare and the target it blocked. */
  fareFloor?: { floorFare: number; target: number };
  /** Day of the last "fare floor" notice for this route (at most one a quarter). */
  fareFloorNoticeDay?: Day;
  /** Consecutive weekly checks at or above FULL_ROUTE_LOAD_FACTOR; the app warns after 4 on a route with no fare target. */
  fullWeeks?: number;
  /**
   * Consecutive weekly checks with a weekly profit above zero (the sustained-routes scenario goal). Absent until the first check.
   * Each check reads that day's report (route profit before fleet and company costs, the Routes table's figure), demand noise
   * included, so a marginal route can lose its streak to one bad day. Accepted: the goal asks for routes that pay with room to spare.
   */
  profitWeeks?: number;
  /**
   * One-way weekly passengers who wanted this flight before seats ran out (the choice model's first pass, plus connecting
   * passengers carried). Used to rank routes of an aircraft category. Absent in older saves.
   */
  demandOneWay?: number;
}

/** Load factor at which a route counts as full for the "Route is full" warning. */
export const FULL_ROUTE_LOAD_FACTOR = 0.98;
/** Fare floor notices per route are spaced at least this many days apart (one a quarter). */
export const FARE_FLOOR_NOTICE_DAYS = 91;

export interface SimParams {
  /** Corporate overhead per day, USD. */
  corporateOverheadPerDay: number;
  /** Extra overhead per owned aircraft per day (crew base, hangar, insurance). */
  overheadPerAircraftPerDay: number;
  /** Demand noise amplitude (peak-to-peak fraction). */
  demandNoise: number;
  /** How many daily snapshots to keep. */
  snapshotHistory: number;
  /**
   * When true (sandbox default), a route whose type the player owns none of is flown by a notional,
   * fractionally leased fleet. Scenarios set this false so unowned types simply cannot fly.
   */
  notionalFleet: boolean;
  /** Cap on queued (undrained) events. Oldest are dropped first. */
  eventQueueLimit: number;
  /** A scenario's authored fuel supply shocks (finance/fuel.ts FuelShock), on top of the seeded wobble. Absent = none. */
  fuelShocks?: readonly FuelShock[];
  /**
   * Scripted 2020-2023 pandemic demand shock (demand/pandemic.ts). true = on, false = off; absent = on only for games that started in 1990 or earlier (`pandemicEnabled`).
   * It follows the calendar, so a game that starts after 2020 is unaffected either way.
   */
  pandemic?: boolean;
  /** Difficulty chosen at the start (rivals/config.ts DIFFICULTY). Absent = medium. */
  difficulty?: "easy" | "hard" | "medium";
}

export const DEFAULT_SIM_PARAMS: SimParams = {
  corporateOverheadPerDay: 32000,
  overheadPerAircraftPerDay: 600,
  demandNoise: 0.03,
  snapshotHistory: 800,
  notionalFleet: true,
  eventQueueLimit: 2000,
};

export type CheckKind = "A" | "B" | "C" | "D";

/** Sim-internal per-aircraft bookkeeping that the shared Aircraft contract has no room for. */
export interface AircraftMeta {
  flightHours: number;
  cycles: number;
  /** Calendar days since each check level was last done. */
  daysSince: Record<CheckKind, number>;
  /** Per-aircraft check intervals (days for B/C/D, flight hours for A). */
  intervals: Record<CheckKind, number>;
  /** Set while the aircraft is in a heavy check. */
  maintenance: { check: CheckKind; startDay: Day; endDay: Day; cost: number; refit?: boolean } | null;
  /** Day a status 'delivery' aircraft joins the fleet. */
  deliveryDay: Day | null;
  /** Order that produced it (if any). */
  orderId: Id | null;
  /** Days an overdue heavy check has been deferred for scheduling. */
  deferredDays: number;
}

export interface AircraftOrder {
  id: Id;
  typeId: Id;
  count: number;
  layout: CabinLayout;
  orderDay: Day;
  /** Discount off list, 0..1. */
  discount: number;
  /** Net price per aircraft, USD. */
  unitPriceUsd: number;
  /** Deposit paid at order time, USD (total). */
  depositUsd: number;
  /** Aircraft created for the order (status 'delivery' until their delivery day). */
  aircraftIds: Id[];
  deliveryDays: Day[];
  /** Offer this order came from (offers lane). */
  offerId?: Id;
  /** Age of the aircraft on arrival, days (used and distressed lots). Default 0. */
  ageDays?: number;
  /** Purchase or lease (economics orders). Absent = offer/legacy order: deposit credited back at delivery, lease-equivalent charged. */
  financing?: "purchase" | "lease";
  /** Net price / list price; scales the ownership (lease-equivalent) cost of these aircraft. Offer orders only. */
  ownershipFactor?: number;
  /** Launch orders: chance of a delivery slip, its longest length, whether it has been rolled, and the slip applied. */
  delayRisk?: number;
  maxDelayMonths?: number;
  delayResolved?: boolean;
  delayDays?: Day;
}

/**
 * Credit and distress bookkeeping (finance/credit.ts). Absent until the airline first pays overdraft interest or enters distress,
 * so a game that never goes into the red is byte-identical to one from before the credit line existed.
 */
export interface CreditState {
  /** Day the current distress began (cash below minus the credit limit); null while within the limit. */
  distressSinceDay: Day | null;
  /** Last day a distress reminder was issued. */
  lastReminderDay: Day | null;
  /** Overdraft interest charged on the most recent day, USD (part of that day's costs). */
  lastInterestUsd: number;
  /** Overdraft interest charged since the start, USD. */
  interestPaidUsd: number;
  /** Set when distress outlasted the grace period: the game is over and the sim no longer advances. */
  bankrupt: { day: Day } | null;
}

/**
 * Campaign length and end-of-campaign review (campaign/campaign.ts). Absent for endless games and for every save made before
 * the campaign existed, so those never reach a review. Profit and peak cash are kept here because the daily snapshot history is
 * capped (a 15-year game has more days than that).
 */
export interface CampaignState {
  /** First day of the campaign (1 January of the start year). */
  startDay: Day;
  /** Day the campaign ends and the review is due; null = endless (the review was dismissed with "Keep playing"). */
  endDay: Day | null;
  /** Day the review was first reached; set once and kept. Null until then. */
  reviewDay: Day | null;
  /** Cash at the start, USD (the grade compares final equity with it). */
  startCashUsd: number;
  /** Profit by calendar year, USD, keyed by the year as a string. */
  profitByYear: Record<string, number>;
  /** Highest cash balance at the end of any day, USD. */
  peakCashUsd: number;
}

/** Fleet commonality overhead bookkeeping (fleet/diversity.ts). Absent until the overhead is first charged, so airlines within the free type allowance are byte-identical to before. */
export interface DiversityState {
  /** Charged on the most recent day, USD (part of that day's costs, in FinanceSnapshot.costs). */
  lastUsd: number;
  /** Charged since the start, USD. */
  totalUsd: number;
}

export interface SimState {
  world: WorldState;
  airports: Airport[];
  aircraftTypes: AircraftType[];
  params: SimParams;
  /** Display name of the player's airline. */
  airlineName: string;
  /** Home hub airport id. */
  baseAirport: Id | null;
  /** Requested clock speed (0 = paused); the UI clock reads this. */
  speed: 0 | 1 | 2 | 3 | 4 | 5;
  /** Rolling history of daily snapshots (oldest first). */
  snapshots: FinanceSnapshot[];
  routeReports: Record<Id, RouteReport>;
  /** Events emitted by the most recent step. */
  events: SimEvent[];
  /** Events (ticks, finance, notices) not yet taken with `drainEvents`. */
  pendingEvents: SimEvent[];
  fleetMeta: Record<Id, AircraftMeta>;
  orders: AircraftOrder[];
  /** Open manufacturer and market offers (offers lane). */
  offers: Offer[];
  /** Last day each `kind:typeId` was offered, for cooldowns. */
  offerLog: Record<string, Day>;
  /** Modelled AI airlines; null = none (synthetic rivals only). See RIVALS.md. */
  rivals: RivalsState | null;
  /** Airlines that failed, with the fleet they released (for the offers lane). Oldest first. */
  bankruptcies: BankruptcyRecord[];
  /** Credit line and distress state; absent until first used. */
  credit?: CreditState;
  /** Campaign end and review; absent = endless (see CampaignState). */
  campaign?: CampaignState;
  /** Outstations the player opened (fleet/hubs.ts OUTSTATION_PARAMS); absent = none. Kept out of contracts like the planner. */
  outstations?: Id[];

  /** Fleet commonality overhead charged so far; absent until first charged. */
  diversity?: DiversityState;
  /** Fleet-planner steering of the scheduler (pins, preferred types, spares). Absent = defaults. */
  planner?: PlannerState;
  /** In-flight entertainment, Wi-Fi, lounges, loyalty and card deals (amenities/amenities.ts). Absent = none chosen. */
  amenities?: AmenityState;
  /** Monthly company-value estimates (finance/valuation.ts), oldest first. Absent until the first month ends. */
  valuations?: ValuationPoint[];
  /** Takeover talks, the deal log and the integration checklist (deals/). Absent until the first deal opens. */
  deals?: import("./deals/types").DealsState;
  /** Monotonic counters for ids: route, aircraft, order. */
  counters: { route: number; aircraft: number; order: number };
}
