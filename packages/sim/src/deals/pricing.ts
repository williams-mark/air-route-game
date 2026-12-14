// Deal arithmetic: reserves, brand costs, the buyer's price limit, the one counter round and the risk preview. Pure.
// Every figure here is a game-design parameter (ASSUMPTION), not sourced data.
import type { AircraftType } from "@arg/contracts";
import { usdK, usdM } from "../money";
import type { DealCommitment, DealTerms } from "./types";

/** Whole millions for deal sentences ("$204M"). */
export const dealUsd = (usd: number): string => usdM(usd, 0);

export const DEAL_PARAMS = {
  /** A buyer keeps at least this much of its own cash after paying the shareholders, USD; or `reserveMonths` of costs if more. */
  minReserveUsd: 25_000_000,
  reserveMonths: 3,
  /** Rival opening bid premium over the target's value: from `openPremium[0]` to `openPremium[1]`, seeded per deal. */
  openPremium: [0.15, 0.25] as const,
  /** Extra premium a rival will go to beyond its opening bid when countered, seeded per deal; the total is capped at `maxPremium`. */
  stretchPremium: [0.05, 0.15] as const,
  maxPremium: 0.4,
  /** Lowest premium a rival accepts as seller, seeded per deal. */
  floorPremium: [0.15, 0.3] as const,
  /** A seller turns down bids below this share of its value outright; a buyer walks away from asks above its limit by more than this. */
  walkAwayLow: 0.8,
  walkAwayHigh: 1.15,
  /** A seller's counter asks this much above its floor. */
  sellerAskUplift: 0.05,
  /** Days to answer an offer; days from acceptance to closing. */
  replyDays: 28,
  closingDays: 30,
  /** Campaign goals count an acquired route only after it has flown this many weeks under the player (ASSUMPTION). */
  acquiredCountWeeks: 12,
  /** No new deal with the same rival for this long after a decline, lapse or failure. */
  cooldownDays: 365,
  /** No rival bid for the player in the first `firstInboundDays` of a game, nor within `inboundGapDays` of the last one. */
  firstInboundDays: 365,
  inboundGapDays: 540,
  /** Chance a qualifying rival bids at one of its monthly reviews, at full strategic score. Calibrated by the 5-year probe in STATUS. */
  inboundChance: 0.04,
  /** Change of name: fixed cost (signs, systems, uniforms) plus a repaint per aircraft that changes livery, USD. */
  rebrandFixedUsd: 2_000_000,
  repaintNarrowUsd: 250_000,
  repaintWideUsd: 500_000,
  /** A commitment can cover at most this many weeks after closing. */
  maxCommitmentWeeks: 26,
} as const;

/** Cash a buyer must keep after paying the price: the larger of the floor and three months of costs. */
export function reserveUsd(monthlyCostsUsd: number): number {
  return Math.max(DEAL_PARAMS.minReserveUsd, DEAL_PARAMS.reserveMonths * Math.max(0, monthlyCostsUsd));
}

/** Cost of putting one airline's aircraft under the other's name. */
export function rebrandCostUsd(typeIds: readonly string[], types: ReadonlyMap<string, AircraftType>): number {
  let c = DEAL_PARAMS.rebrandFixedUsd;
  for (const id of typeIds) c += types.get(id)?.widebody ? DEAL_PARAMS.repaintWideUsd : DEAL_PARAMS.repaintNarrowUsd;
  return c;
}

/** Combined cash at closing: the buyer pays the shareholders out of its own cash, then the target's cash joins, then the transition is spent. */
export function combinedCashUsd(p: { buyerCashUsd: number; targetCashUsd: number; priceUsd: number; transitionUsd: number }): number {
  return p.buyerCashUsd - p.priceUsd + p.targetCashUsd - p.transitionUsd;
}

const roundM = (x: number) => Math.round(x / 1e6) * 1e6;
const floorM = (x: number) => Math.floor(x / 1e6) * 1e6;

/** The highest price a buyer pays for a given transition budget: its value limit less the transition, and its cash less its reserve. */
export function buyerPriceCapUsd(p: { targetValueUsd: number; maxPremium: number; transitionUsd: number; buyerCashUsd: number; buyerReserveUsd: number }): {
  capUsd: number;
  bindsOn: "cash" | "value";
} {
  const byValue = p.targetValueUsd * (1 + p.maxPremium) - p.transitionUsd;
  const byCash = p.buyerCashUsd - p.buyerReserveUsd;
  return byCash <= byValue ? { capUsd: floorM(byCash), bindsOn: "cash" } : { capUsd: floorM(byValue), bindsOn: "value" };
}

/**
 * A rival's opening bid for the player: value times its opening premium, but never so high that a counter asking for the largest
 * transition budget would have to come in below it (the risk preview relies on that), and within its cash.
 */
export function openingBidUsd(p: { targetValueUsd: number; openPremium: number; maxPremium: number; maxTransitionUsd: number; buyerCashUsd: number; buyerReserveUsd: number }): number {
  const room = buyerPriceCapUsd({ ...p, transitionUsd: p.maxTransitionUsd }).capUsd;
  return Math.min(roundM(p.targetValueUsd * (1 + p.openPremium)), room);
}

/**
 * What a route commitment costs the buyer: the weeks times the route's weekly loss at the committed frequency, scaled from today's
 * weekly profit per round trip. A route that earns costs nothing to keep, so asking for it costs no price.
 */
export function commitmentCostUsd(p: { weeklyProfitUsd: number; currentFrequency: number; minFrequency: number; weeks: number }): { weeklyUsd: number; totalUsd: number } {
  if (p.currentFrequency <= 0) return { weeklyUsd: 0, totalUsd: 0 };
  const weeklyUsd = Math.round(Math.max(0, -p.weeklyProfitUsd * (p.minFrequency / p.currentFrequency)));
  return { weeklyUsd, totalUsd: weeklyUsd * p.weeks };
}

export type CounterOutcome = "accept" | "revise" | "decline";

export interface CounterAnswer {
  outcome: CounterOutcome;
  /** The terms now on the table (the asked terms on accept, the buyer's revision on revise, unchanged on decline). */
  terms: DealTerms;
  /** The buyer's answer, one or two sentences. */
  reply: string;
}

/**
 * Inbound counter: the rival is the buyer. It funds a transition budget up to the dearer of the two brands, keeps a commitment up to
 * the route's current schedule for at most `maxCommitmentWeeks`, and pays up to its price limit. An ask above the limit gets the limit
 * back with the reason; one more than `walkAwayHigh` above it ends the talks.
 */
export function answerBuyerCounter(p: {
  ask: DealTerms;
  buyerName: string;
  targetValueUsd: number;
  maxPremium: number;
  buyerCashUsd: number;
  buyerReserveUsd: number;
  maxTransitionUsd: number;
  /** Current weekly frequency of the committed route (0 if it is not one of the player's routes). */
  committedRouteFrequency: number;
  /** The committed route's weekly profit today, USD, and its name for the reply. */
  committedRouteProfitUsd?: number;
  committedRouteName?: string;
  current: DealTerms;
}): CounterAnswer {
  const transitionUsd = Math.max(0, Math.min(p.ask.transitionUsd, p.maxTransitionUsd));
  const commitment: DealCommitment | undefined = p.ask.commitment && p.committedRouteFrequency > 0
    ? {
      routeId: p.ask.commitment.routeId,
      minFrequency: Math.max(1, Math.min(Math.round(p.ask.commitment.minFrequency), p.committedRouteFrequency)),
      weeks: Math.max(1, Math.min(Math.round(p.ask.commitment.weeks), DEAL_PARAMS.maxCommitmentWeeks)),
    }
    : undefined;
  const cost = commitment
    ? commitmentCostUsd({ weeklyProfitUsd: p.committedRouteProfitUsd ?? 0, currentFrequency: p.committedRouteFrequency, minFrequency: commitment.minFrequency, weeks: commitment.weeks })
    : { weeklyUsd: 0, totalUsd: 0 };
  if (commitment) commitment.weeklyCostUsd = cost.weeklyUsd;
  // The commitment's cost comes off what the buyer will pay for the company, like the transition budget.
  const { capUsd, bindsOn } = buyerPriceCapUsd({ ...p, transitionUsd: transitionUsd + cost.totalUsd });
  const notes: string[] = [];
  if (commitment) {
    const name = p.committedRouteName ?? "the route";
    notes.push(cost.totalUsd > 0
      ? `Keeping ${name} at ${commitment.minFrequency}/wk for ${commitment.weeks} weeks costs it ${usdM(cost.totalUsd, 1)}: the route loses ${cost.weeklyUsd >= 1e6 ? usdM(cost.weeklyUsd) : usdK(cost.weeklyUsd)} a week.`
      : `Keeping ${name} costs it nothing: the route earns its keep.`);
  }
  if (transitionUsd < p.ask.transitionUsd) notes.push(`It funds at most ${dealUsd(transitionUsd)} for the transition.`);
  if (commitment && p.ask.commitment && (commitment.minFrequency < p.ask.commitment.minFrequency || commitment.weeks < p.ask.commitment.weeks)) {
    notes.push(`It commits to ${commitment.minFrequency} weekly round trips for ${commitment.weeks} weeks.`);
  }
  const terms = (priceUsd: number): DealTerms => ({ priceUsd, transitionUsd, ...(commitment ? { commitment } : {}) });
  if (capUsd <= 0 || p.ask.priceUsd > capUsd * DEAL_PARAMS.walkAwayHigh) {
    return { outcome: "decline", terms: p.current, reply: `${p.buyerName} has withdrawn its offer: ${dealUsd(p.ask.priceUsd)} is far beyond what it will pay.` };
  }
  if (p.ask.priceUsd <= capUsd) {
    return { outcome: "accept", terms: terms(Math.round(p.ask.priceUsd)), reply: [`${p.buyerName} agrees to ${dealUsd(p.ask.priceUsd)}.`, ...notes].join(" ") };
  }
  // Explain the cash constraint whenever the ask breaks it, even if the value limit is lower (the reason the player can check).
  const why = bindsOn === "cash" || p.buyerCashUsd - p.ask.priceUsd < p.buyerReserveUsd
    ? `${p.buyerName} must keep ${dealUsd(p.buyerReserveUsd)} in cash after paying; ${dealUsd(p.ask.priceUsd)} would leave it ${dealUsd(p.buyerCashUsd - p.ask.priceUsd)}. At ${dealUsd(capUsd)} it keeps ${dealUsd(p.buyerCashUsd - capUsd)}.`
    : `${dealUsd(capUsd)} is the most ${p.buyerName} will pay with ${dealUsd(transitionUsd)} for the transition${cost.totalUsd > 0 ? " and the commitment" : ""}.`;
  return { outcome: "revise", terms: terms(capUsd), reply: [`${p.buyerName} comes back at ${dealUsd(capUsd)}.`, why, ...notes].join(" ") };
}

/** Outbound: a rival as seller answers a price from the player (a first bid or the one counter). */
export function answerSellerBid(p: { priceUsd: number; sellerName: string; targetValueUsd: number; floorPremium: number; firstBid: boolean }): { outcome: CounterOutcome; priceUsd: number; reply: string } {
  const floor = roundM(p.targetValueUsd * (1 + p.floorPremium));
  if (p.priceUsd >= floor) return { outcome: "accept", priceUsd: Math.round(p.priceUsd), reply: `${p.sellerName}'s board will sell at ${dealUsd(p.priceUsd)}.` };
  if (p.firstBid && p.priceUsd >= p.targetValueUsd * DEAL_PARAMS.walkAwayLow) {
    const ask = roundM(floor * (1 + DEAL_PARAMS.sellerAskUplift));
    return { outcome: "revise", priceUsd: ask, reply: `${p.sellerName}'s board turns down ${dealUsd(p.priceUsd)} and asks ${dealUsd(ask)}.` };
  }
  if (!p.firstBid && p.priceUsd >= floor / DEAL_PARAMS.walkAwayHigh) {
    return { outcome: "revise", priceUsd: floor, reply: `${p.sellerName}'s board will not go below ${dealUsd(floor)}. This is its final answer.` };
  }
  return { outcome: "decline", priceUsd: p.priceUsd, reply: `${p.sellerName}'s board rejects ${dealUsd(p.priceUsd)} and ends the talks.` };
}

export type CounterRisk = "safe" | "may_revise" | "may_lose";

/**
 * What the player may know before sending a counter, from the offer on the table only (never the hidden limits). Asking no more than
 * the current terms is safe. Up to 10% more on price (or a bigger transition budget, or a commitment) may come back revised. More than
 * that may end the talks. By construction (`openingBidUsd`) "may_revise" asks never end inbound talks while the buyer's cash holds.
 */
export function counterRisk(current: DealTerms, ask: DealTerms, direction: "inbound" | "outbound"): CounterRisk {
  if (direction === "outbound") {
    // The player is the buyer: offering less than the seller's ask is what risks the deal.
    if (ask.priceUsd >= current.priceUsd) return "safe";
    return ask.priceUsd >= current.priceUsd / 1.1 ? "may_revise" : "may_lose";
  }
  const more = ask.transitionUsd > current.transitionUsd || (ask.commitment !== undefined && current.commitment === undefined);
  if (ask.priceUsd <= current.priceUsd && !more) return "safe";
  return ask.priceUsd <= current.priceUsd * 1.1 ? "may_revise" : "may_lose";
}
