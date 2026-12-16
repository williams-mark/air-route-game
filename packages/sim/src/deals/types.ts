// Cash takeovers between the player's airline and one rival (markets proposal, slice 2). Pure data; see deals/index.ts.
import type { Day, Id } from "@arg/contracts";

/** "inbound": a rival bids for the player's airline. "outbound": the player bids for a rival. Both close with the same merge. */
export type DealDirection = "inbound" | "outbound";

/**
 * offered: terms on the table, waiting for the player's answer (Accept, Counter once, Decline).
 * accepted: agreed, closing on `closingDay`. closed: merged. declined / lapsed / failed: over, nothing transferred.
 */
export type DealStatus = "offered" | "accepted" | "closed" | "declined" | "lapsed" | "failed";

/** Which name the combined airline flies under. The player runs it either way. */
export type DealBrand = "player" | "rival";

/** Keep at least `minFrequency` weekly round trips on one of the player's routes for `weeks` after closing. */
export interface DealCommitment {
  routeId: Id;
  minFrequency: number;
  weeks: number;
  /** What keeping it costs the buyer a week, USD: the route's weekly loss at `minFrequency` (0 for a route that earns). Set by the buyer's answer. */
  weeklyCostUsd?: number;
}

export interface DealTerms {
  /** Cash paid to the selling shareholders, USD. It leaves the combined company. */
  priceUsd: number;
  /**
   * Inbound only: the most the buyer will spend at closing on the change of name (repainting, signs, systems). A brand whose cost is
   * above it cannot be chosen; asking for more costs price headroom. Outbound: 0 (the player pays the chosen brand's cost).
   */
  transitionUsd: number;
  commitment?: DealCommitment;
}

export interface Deal {
  id: Id;
  direction: DealDirection;
  rivalId: Id;
  rivalName: string;
  openedDay: Day;
  /** The offer lapses at the end of this day if the player has not answered. */
  replyBy: Day;
  /** 0 until the player has used the one counter. */
  round: 0 | 1;
  terms: DealTerms;
  /** Inbound: what the buyer wants, one sentence. Outbound: empty. */
  reason: string;
  /** Equity value of the airline being sold when the deal opened, USD (player: the monthly estimate; rival: the model value). */
  targetValueUsd: number;
  /** Seeded negotiating limits of the rival (never shown): its highest premium as buyer, its lowest premium as seller. */
  limits: { maxPremium: number; floorPremium: number };
  /** The rival's last answer, one or two sentences. */
  reply: string;
  status: DealStatus;
  brand?: DealBrand;
  closingDay?: Day;
  /** Why a deal failed at closing. */
  failure?: string;
  /** Accepted deals: the cash at closing as previewed on the day of signing (both airlines keep flying until closing). */
  signing?: DealCashAt;
}

/** The cash at closing worked out on one day: the buyer's and the target's cash, the chosen name's cost, and the combined result. */
export interface DealCashAt {
  buyerCashUsd: number;
  targetCashUsd: number;
  transitionUsd: number;
  cashUsd: number;
}

/** One finished deal, for the history line and cooldowns. */
export interface DealRecord {
  id: Id;
  direction: DealDirection;
  rivalId: Id;
  rivalName: string;
  openedDay: Day;
  endDay: Day;
  status: Exclude<DealStatus, "offered" | "accepted">;
  priceUsd: number;
  /** Closed deals: the one-time change in the player's cash at closing (price, the other airline's cash, transition). The value
   * bridge shows it as its own line. Absent in saves from before 14 Dec 2026. */
  cashUsd?: number;
}

/** A route both airlines flew: the merge keeps both schedules on one route for the player to resolve. */
export interface DuplicateRoute {
  routeId: Id;
  playerFrequency: number;
  rivalFrequency: number;
}

/** The integration checklist after closing (app: Integration panel). */
export interface IntegrationState {
  dealId: Id;
  day: Day;
  rivalName: string;
  duplicates: DuplicateRoute[];
  /** Route id -> committed minimum weekly round trips until `untilDay`. updateRoute and closeRoute refuse to go below it. */
  floors: Record<Id, { min: number; untilDay: Day }>;
  /** Aircraft that came over from the rival (all leased). */
  inheritedAircraft: Id[];
  /** Checklist items the player has ticked ("duplicates", "commitments", "leases", "cash"). */
  done: string[];
  /**
   * Inherited routes whose frequency was cut at closing to fit the inherited aircraft's weekly hours (rivals fly their aircraft
   * harder than the player's maintenance plan allows). Absent in saves from before the fit.
   */
  trimmed?: { routeId: Id; from: number; to: number }[];
  /** The cash preview at signing and the actual figures at closing, so the checklist can say what moved. Absent in older saves. */
  signing?: DealCashAt;
  closing?: DealCashAt;
}

export interface DealsState {
  active: Deal | null;
  log: DealRecord[];
  /** Rival id -> first day a new deal with it may open. */
  cooldownUntil: Record<Id, Day>;
  /** No rival bids for the player before this day. */
  nextInboundDay: Day;
  /** Scenarios: on this day a rival bids for the player whatever the chance roll (cleared once it fires or cannot). */
  scriptedBidDay?: Day;
  integration?: IntegrationState;
  /** Routes that came from a rival at closing -> closing day (campaign rule: they count after 12 weeks). */
  acquiredRoutes?: Record<Id, Day>;
  /** Monotonic deal counter for ids. */
  counter: number;
}
