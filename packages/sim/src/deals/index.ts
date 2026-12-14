// Cash takeovers (markets proposal, slice 2): one engine for a rival's bid for the player and the player's bid for a rival.
// Pure and seeded. State lives in `SimState.deals`, absent until the first deal opens. Commands: deals/commands in commands.ts.
import type { Day, Id, SimEvent } from "@arg/contracts";
import { VALUATION_PARAMS } from "../finance/valuation";
import { homeHubOf } from "../fleet/hubs";
import { dayLabel } from "../world/closures";
import { makeRng, mixSeed } from "../rng";
import { rivalModelValueUsd } from "../rivals/reports";
import type { RivalAirline } from "../rivals/types";
import type { SimState } from "../state";
import { brandCostsUsd, mergeRival } from "./merge";
import { DEAL_PARAMS, answerBuyerCounter, answerSellerBid, combinedCashUsd, dealUsd, openingBidUsd, reserveUsd } from "./pricing";
import { usdM } from "../money";
import type { Deal, DealBrand, DealCommitment, DealRecord, DealsState } from "./types";

export * from "./types";
export * from "./pricing";
export { brandCostsUsd, fitInheritedFrequencies, MERGE_FIT_SHARE, mergeRival } from "./merge";

const pairKey = (a: Id, b: Id) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h ^ (h >>> 15)) >>> 0;
}

/** Seeded draw in [0, 1) for one purpose, rival and day: the same game draws the same numbers whatever was saved and loaded. */
function draw(state: SimState, purpose: string, rivalId: Id, day: Day): () => number {
  return makeRng(mixSeed(state.world.seed ^ hash32(`${purpose}:${rivalId}`), day));
}
const between = (rng: () => number, [lo, hi]: readonly [number, number]) => lo + (hi - lo) * rng();

export function dealsOf(state: Pick<SimState, "deals" | "rivals">): DealsState {
  return state.deals ?? { active: null, log: [], cooldownUntil: {}, nextInboundDay: (state.rivals?.originDay ?? 0) + DEAL_PARAMS.firstInboundDays, counter: 0 };
}

/** The open deal (offered or accepted), if any. */
export function activeDeal(state: Pick<SimState, "deals">): Deal | null {
  return state.deals?.active ?? null;
}

/** Player's costs over the last 30 days, scaled to a month; reserve = the larger of the floor and three months of them. */
export function playerReserveUsd(state: SimState): number {
  const recent = state.snapshots.slice(-30);
  const monthly = recent.length > 0 ? (recent.reduce((s, x) => s + x.costs, 0) / recent.length) * 30.4375 : 0;
  return reserveUsd(monthly);
}

/** A rival's weekly costs (revenue less profit, last week) scaled to a month. */
export function rivalReserveUsd(air: RivalAirline): number {
  const weeklyRevenue = air.routes.reduce((s, r) => s + r.revenue, 0);
  return reserveUsd(((weeklyRevenue - air.lastWeekProfit) * 52) / 12);
}

/** The player's value for a bid: the latest monthly estimate once it rests on `minDays` of results; null before. */
export function playerDealValueUsd(state: SimState): number | null {
  const last = state.valuations?.at(-1);
  if (!last || last.windowDays < VALUATION_PARAMS.minDays) return null;
  return last.equityUsd;
}

/** A rival's price basis: its model value, but never below its cash (its owners would rather wind it down). */
export function rivalDealValueUsd(air: RivalAirline): number {
  return Math.max(rivalModelValueUsd(air), air.cash, 1_000_000);
}

/** Commitment floor on a route today, if any (updateRoute and closeRoute refuse to go below it). */
export function routeFloor(state: Pick<SimState, "deals" | "world">, routeId: Id): { min: number; untilDay: Day } | null {
  const f = state.deals?.integration?.floors[routeId];
  return f && state.world.day < f.untilDay ? f : null;
}

// ---------------------------------------------------------------------------
// Why a rival would want the player's airline
// ---------------------------------------------------------------------------

export interface BidMotive {
  /** 0..1: how strongly the network fits. */
  score: number;
  /** One sentence for the offer card. */
  text: string;
}

export function bidMotive(state: SimState, air: RivalAirline): BidMotive | null {
  const hub = homeHubOf(state);
  const motives: BidMotive[] = [];
  const rivalPairs = new Set(air.routes.map((r) => pairKey(r.origin, r.destination)));
  const shared = state.world.routes.filter((r) => rivalPairs.has(pairKey(r.origin, r.destination)));
  if (shared.length > 0) {
    const r = shared[0]!;
    motives.push({ score: Math.min(1, 0.5 + 0.1 * shared.length), text: `It already flies ${r.origin}–${r.destination}${shared.length > 1 ? ` and ${shared.length - 1} more of your routes` : ""} and wants the traffic for itself.` });
  }
  const bases = new Set([...air.bases, ...(air.outstations ?? [])]);
  // A hub it already flies to but has no base at: the classic reason to buy the airline based there.
  if (!bases.has(hub) && air.routes.some((r) => r.origin === hub || r.destination === hub)) {
    motives.push({ score: 0.8, text: `It flies to ${hub} and wants your hub there with the feeder routes that come with it.` });
  }
  const mine = new Set(state.world.fleet.map((ac) => ac.typeId));
  const common = [...new Set(air.fleet.map((f) => f.typeId))].filter((t) => mine.has(t));
  if (common.length > 0) motives.push({ score: 0.3 + 0.1 * Math.min(3, common.length), text: `Your ${common[0]} fleet matches its own, which saves it an order cycle.` });
  if (motives.length === 0) return null;
  motives.sort((a, b) => b.score - a.score);
  return { score: Math.min(1, motives.reduce((s, x) => s + x.score, 0) / 1.5), text: motives[0]!.text };
}

// ---------------------------------------------------------------------------
// Opening deals
// ---------------------------------------------------------------------------

function openDeal(state: SimState, deal: Omit<Deal, "id">, text: string): SimState {
  const d = dealsOf(state);
  const counter = d.counter + 1;
  const full: Deal = { ...deal, id: `deal-${counter}` };
  return {
    ...state,
    deals: { ...d, active: full, counter },
    pendingEvents: [...state.pendingEvents, { kind: "notice", day: state.world.day, text } as SimEvent].slice(-state.params.eventQueueLimit),
  };
}

/** A rival's bid for the player, if it can make one today. Exposed for the app's test hook (`force`: skip the chance roll). */
export function inboundBid(state: SimState, air: RivalAirline, force = false): SimState | null {
  const day = state.world.day;
  const d = dealsOf(state);
  if (d.active || air.status !== "active" || air.routes.length < 3) return null;
  if ((d.cooldownUntil[air.id] ?? -Infinity) > day) return null;
  const value = playerDealValueUsd(state);
  if (value === null || value <= 0) return null;
  if (rivalModelValueUsd(air) < value) return null; // only a larger airline bids
  const motive = bidMotive(state, air);
  if (!motive) return null;
  const rng = draw(state, "bid", air.id, day);
  if (!force && rng() >= DEAL_PARAMS.inboundChance * motive.score) return null;
  const openPremium = between(rng, DEAL_PARAMS.openPremium);
  const maxPremium = Math.min(DEAL_PARAMS.maxPremium, openPremium + between(rng, DEAL_PARAMS.stretchPremium));
  const costs = brandCostsUsd(state, air);
  const reserve = rivalReserveUsd(air);
  const price = openingBidUsd({ targetValueUsd: value, openPremium, maxPremium, maxTransitionUsd: Math.max(costs.player, costs.rival), buyerCashUsd: air.cash, buyerReserveUsd: reserve });
  if (price < value * 1.05) return null; // it cannot afford a real premium
  const premium = Math.round((price / value - 1) * 100);
  const reply = `${air.name} offers ${dealUsd(price)} in cash (+${premium}%) for ${state.airlineName}. ${motive.text}`;
  return openDeal(state, {
    direction: "inbound", rivalId: air.id, rivalName: air.name, openedDay: day, replyBy: day + DEAL_PARAMS.replyDays, round: 0,
    terms: { priceUsd: price, transitionUsd: costs.rival }, reason: motive.text, targetValueUsd: value, limits: { maxPremium, floorPremium: 0 }, reply, status: "offered",
  }, `${reply} Reply by ${dayLabel(day + DEAL_PARAMS.replyDays)}.`);
}

/**
 * The most the player can pay for a rival: own cash plus the rival's cash at closing, less the cheaper rebrand and the reserve. The one
 * limit behind the offer, the counter and Accept (which uses the chosen brand), so the screens never disagree.
 */
export function maxPurchasePriceUsd(state: SimState, air: RivalAirline): number {
  const brand = Math.min(...Object.values(brandCostsUsd(state, air)));
  return Math.floor(state.world.cash + air.cash - brand - playerReserveUsd(state));
}

const overMax = (state: SimState, air: RivalAirline, priceUsd: number): string | null => {
  const max = maxPurchasePriceUsd(state, air);
  return priceUsd > max ? `${usdM(priceUsd, 1)} is more than you can pay: at most ${usdM(Math.max(0, max), 1)}, counting ${air.name}'s cash at closing and keeping your ${usdM(playerReserveUsd(state), 1)} reserve.` : null;
};

/** Why the player cannot bid for this rival now, or null. */
export function proposeRefusal(state: SimState, rivalId: Id, priceUsd?: number): string | null {
  const d = dealsOf(state);
  const air = state.rivals?.airlines.find((a) => a.id === rivalId);
  if (!air) return `No airline "${rivalId}".`;
  if (air.status !== "active") return `${air.name} no longer flies.`;
  if (air.routes.length === 0) return `${air.name} has no routes to buy yet.`;
  if (d.active) return `Finish the open deal with ${d.active.rivalName} first.`;
  const until = d.cooldownUntil[air.id] ?? -Infinity;
  if (until > state.world.day) return `${air.name} will not talk again for ${until - state.world.day} days.`;
  if (priceUsd !== undefined) {
    if (!(Number.isFinite(priceUsd) && priceUsd > 0)) return "The price must be a positive amount.";
    const over = overMax(state, air, priceUsd);
    if (over) return over;
  }
  return null;
}

export type DealOutcome = { ok: true; deal: Deal; reply: string } | { ok: false; message: string; code: "deal_refused" | "no_deal" };

function endDeal(state: SimState, deal: Deal, status: DealRecord["status"], note?: string): SimState {
  const d = dealsOf(state);
  const day = state.world.day;
  const rec: DealRecord = { id: deal.id, direction: deal.direction, rivalId: deal.rivalId, rivalName: deal.rivalName, openedDay: deal.openedDay, endDay: day, status, priceUsd: deal.terms.priceUsd };
  const events: SimEvent[] = note ? [{ kind: "notice", day, text: note }] : [];
  return {
    ...state,
    deals: {
      ...d, active: null, log: [...d.log, rec], cooldownUntil: { ...d.cooldownUntil, [deal.rivalId]: day + DEAL_PARAMS.cooldownDays },
      ...(deal.direction === "inbound" ? { nextInboundDay: Math.max(d.nextInboundDay, day + DEAL_PARAMS.inboundGapDays) } : {}),
    },
    pendingEvents: [...state.pendingEvents, ...events].slice(-state.params.eventQueueLimit),
  };
}

/** Player bids `priceUsd` for a rival. The rival answers at once: sells, asks more, or refuses. */
export function proposeDeal(state: SimState, rivalId: Id, priceUsd: number): { state: SimState; outcome: DealOutcome } {
  const refusal = proposeRefusal(state, rivalId, priceUsd);
  if (refusal) return { state, outcome: { ok: false, code: "deal_refused", message: refusal } };
  const air = state.rivals!.airlines.find((a) => a.id === rivalId)!;
  const day = state.world.day;
  const value = rivalDealValueUsd(air);
  const floorPremium = between(draw(state, "sell", air.id, day), DEAL_PARAMS.floorPremium);
  const ans = answerSellerBid({ priceUsd, sellerName: air.name, targetValueUsd: value, floorPremium, firstBid: true });
  const base: Omit<Deal, "id"> = {
    direction: "outbound", rivalId, rivalName: air.name, openedDay: day, replyBy: day + DEAL_PARAMS.replyDays, round: 0,
    terms: { priceUsd: ans.priceUsd, transitionUsd: 0 }, reason: "", targetValueUsd: value, limits: { maxPremium: 0, floorPremium }, reply: ans.reply,
    status: "offered",
  };
  const opened = openDeal(state, base, ans.reply);
  const deal = opened.deals!.active!;
  if (ans.outcome === "decline") {
    const ended = endDeal(opened, { ...deal, status: "declined" }, "declined");
    return { state: ended, outcome: { ok: true, deal: { ...deal, status: "declined" }, reply: ans.reply } };
  }
  return { state: opened, outcome: { ok: true, deal, reply: ans.reply } };
}

/** The player's one counter. Inbound: price, transition budget and an optional route commitment. Outbound: price only. */
export function counterDeal(state: SimState, ask: { priceUsd: number; transitionUsd?: number; commitment?: DealCommitment }): { state: SimState; outcome: DealOutcome } {
  const deal = activeDeal(state);
  if (!deal || deal.status !== "offered") return { state, outcome: { ok: false, code: "no_deal", message: "There is no offer to counter." } };
  if (deal.round > 0) return { state, outcome: { ok: false, code: "deal_refused", message: "You have already countered once; accept or decline." } };
  if (!(Number.isFinite(ask.priceUsd) && ask.priceUsd > 0)) return { state, outcome: { ok: false, code: "deal_refused", message: "The price must be a positive amount." } };
  const air = state.rivals?.airlines.find((a) => a.id === deal.rivalId);
  if (!air || air.status !== "active") return { state, outcome: { ok: false, code: "deal_refused", message: `${deal.rivalName} no longer flies.` } };

  if (deal.direction === "outbound") {
    const over = overMax(state, air, ask.priceUsd);
    if (over) return { state, outcome: { ok: false, code: "deal_refused", message: over } };
    const ans = answerSellerBid({ priceUsd: ask.priceUsd, sellerName: air.name, targetValueUsd: deal.targetValueUsd, floorPremium: deal.limits.floorPremium, firstBid: false });
    const next: Deal = { ...deal, round: 1, reply: ans.reply, terms: { ...deal.terms, priceUsd: ans.priceUsd } };
    if (ans.outcome === "decline") return { state: endDeal(state, next, "declined", ans.reply), outcome: { ok: true, deal: { ...next, status: "declined" }, reply: ans.reply } };
    return { state: withActive(state, next, ans.reply), outcome: { ok: true, deal: next, reply: ans.reply } };
  }

  if (ask.commitment && !state.world.routes.some((r) => r.id === ask.commitment!.routeId)) {
    return { state, outcome: { ok: false, code: "deal_refused", message: "The commitment must name one of your routes." } };
  }
  const costs = brandCostsUsd(state, air);
  const committed = ask.commitment ? state.world.routes.find((r) => r.id === ask.commitment!.routeId)! : undefined;
  const routeFreq = committed?.weeklyFrequency ?? 0;
  const ans = answerBuyerCounter({
    ask: { priceUsd: ask.priceUsd, transitionUsd: ask.transitionUsd ?? deal.terms.transitionUsd, ...(ask.commitment ? { commitment: ask.commitment } : {}) },
    buyerName: air.name, targetValueUsd: deal.targetValueUsd, maxPremium: deal.limits.maxPremium, buyerCashUsd: air.cash, buyerReserveUsd: rivalReserveUsd(air),
    maxTransitionUsd: Math.max(costs.player, costs.rival), committedRouteFrequency: routeFreq, current: deal.terms,
    ...(committed ? { committedRouteProfitUsd: state.routeReports[committed.id]?.evaluation.profit ?? 0, committedRouteName: `${committed.origin}-${committed.destination}` } : {}),
  });
  const next: Deal = { ...deal, round: 1, reply: ans.reply, terms: ans.terms };
  if (ans.outcome === "decline") return { state: endDeal(state, next, "declined", ans.reply), outcome: { ok: true, deal: { ...next, status: "declined" }, reply: ans.reply } };
  return { state: withActive(state, next, ans.reply), outcome: { ok: true, deal: next, reply: ans.reply } };
}

function withActive(state: SimState, deal: Deal, text: string): SimState {
  const d = dealsOf(state);
  return {
    ...state,
    deals: { ...d, active: deal },
    pendingEvents: [...state.pendingEvents, { kind: "notice", day: state.world.day, text } as SimEvent].slice(-state.params.eventQueueLimit),
  };
}

/** Why the player cannot accept with this brand, or null. */
export function acceptRefusal(state: SimState, brand: DealBrand): string | null {
  const deal = activeDeal(state);
  if (!deal || deal.status !== "offered") return "There is no offer to accept.";
  const air = state.rivals?.airlines.find((a) => a.id === deal.rivalId);
  if (!air || air.status !== "active") return `${deal.rivalName} no longer flies.`;
  if (deal.direction === "inbound") {
    const cost = brandCostsUsd(state, air)[brand];
    if (cost > deal.terms.transitionUsd) {
      const name = brand === "player" ? state.airlineName : air.name;
      return `Keeping the ${name} name costs ${dealUsd(cost)}; the agreed transition budget is ${dealUsd(deal.terms.transitionUsd)}.`;
    }
    return null;
  }
  // Buying a rival: its books are open, so its cash counts. The rule is the waterfall's last line: cash at closing must cover the reserve.
  const reserve = playerReserveUsd(state);
  const closing = combinedCashUsd({ buyerCashUsd: state.world.cash, targetCashUsd: air.cash, priceUsd: deal.terms.priceUsd, transitionUsd: brandCostsUsd(state, air)[brand] });
  if (closing < reserve) return `Cash at closing would be ${usdM(closing, 1)}; keep at least ${usdM(reserve, 1)}.`;
  return null;
}

/** Accept the terms on the table with a brand: the deal closes `closingDays` from today. */
export function acceptDeal(state: SimState, brand: DealBrand): { state: SimState; outcome: DealOutcome } {
  const refusal = acceptRefusal(state, brand);
  if (refusal) return { state, outcome: { ok: false, code: activeDeal(state) ? "deal_refused" : "no_deal", message: refusal } };
  const deal = activeDeal(state)!;
  const air = state.rivals!.airlines.find((a) => a.id === deal.rivalId)!;
  const [buyerCashUsd, targetCashUsd] = deal.direction === "inbound" ? [air.cash, state.world.cash] : [state.world.cash, air.cash];
  const transitionUsd = brandCostsUsd(state, air)[brand];
  const signing = { buyerCashUsd, targetCashUsd, transitionUsd, cashUsd: combinedCashUsd({ buyerCashUsd, targetCashUsd, priceUsd: deal.terms.priceUsd, transitionUsd }) };
  const next: Deal = { ...deal, status: "accepted", brand, closingDay: state.world.day + DEAL_PARAMS.closingDays, signing };
  const text = `Agreed: ${deal.direction === "inbound" ? `${deal.rivalName} buys ${state.airlineName}` : `you buy ${deal.rivalName}`} for ${dealUsd(deal.terms.priceUsd)}. Closing in ${DEAL_PARAMS.closingDays} days; you run the airline as usual until closing day.`;
  return { state: withActive(state, next, text), outcome: { ok: true, deal: next, reply: text } };
}

/** Decline the offer on the table (or walk away from an outbound ask). */
export function declineDeal(state: SimState): { state: SimState; outcome: DealOutcome } {
  const deal = activeDeal(state);
  if (!deal || deal.status !== "offered") return { state, outcome: { ok: false, code: "no_deal", message: "There is no offer to decline." } };
  const text = deal.direction === "inbound" ? `You declined ${deal.rivalName}'s offer.` : `You walked away from ${deal.rivalName}.`;
  return { state: endDeal(state, { ...deal, status: "declined" }, "declined", text), outcome: { ok: true, deal: { ...deal, status: "declined" }, reply: text } };
}

// ---------------------------------------------------------------------------
// Daily step
// ---------------------------------------------------------------------------

/** Why the deal can no longer close, or null. Checked on the closing day before anything moves. */
export function closingFailure(state: SimState, deal: Deal): string | null {
  const air = state.rivals?.airlines.find((a) => a.id === deal.rivalId);
  if (!air || air.status !== "active") return `${deal.rivalName} no longer flies; the deal is off.`;
  if (deal.direction === "inbound" && air.cash < deal.terms.priceUsd) {
    return `${air.name} can no longer pay ${dealUsd(deal.terms.priceUsd)} (cash ${dealUsd(air.cash)}); the deal is off.`;
  }
  // Outbound: the target's cash arrives at closing, as at Accept; the deal fails only if the two together no longer cover price and rebrand.
  if (deal.direction === "outbound" && deal.brand && combinedCashUsd({ buyerCashUsd: state.world.cash, targetCashUsd: air.cash, priceUsd: deal.terms.priceUsd, transitionUsd: brandCostsUsd(state, air)[deal.brand] }) < 0) {
    return `Your cash (${dealUsd(state.world.cash)}) and ${air.name}'s (${dealUsd(air.cash)}) no longer cover the ${dealUsd(deal.terms.priceUsd)} price and the rebrand; the deal is off.`;
  }
  return null;
}

/** On the closing day: merge, or fail with the reason and move nothing. Before the rivals step, so an acquired airline never acts. */
export function closeDueDeal(state: SimState): SimState {
  const deal = activeDeal(state);
  if (!deal || deal.status !== "accepted" || deal.closingDay === undefined || state.world.day < deal.closingDay) return state;
  const why = closingFailure(state, deal);
  if (why) return endDeal(state, { ...deal, status: "failed", failure: why }, "failed", why);
  return mergeRival(state, deal);
}

/** Days before a takeover commitment ends that the player is told (deep dive #32: contracts that expire say so). */
export const COMMITMENT_WARN_DAYS = 14;

/** Notices for takeover commitments ending in COMMITMENT_WARN_DAYS days and today. Keyed on the exact day, so each is said once. */
function commitmentNotices(state: SimState): SimState {
  const integ = state.deals?.integration;
  const floors = integ?.floors;
  if (!integ || !floors) return state;
  const day = state.world.day;
  const texts: string[] = [];
  for (const [id, f] of Object.entries(floors)) {
    const r = state.world.routes.find((x) => x.id === id);
    if (!r) continue;
    const name = `${r.origin}-${r.destination}`;
    // Not on the closing day itself: a two-week commitment would warn beside the merger notice that set it.
    if (f.untilDay - day === COMMITMENT_WARN_DAYS && day > integ.day) texts.push(`The takeover commitment on ${name} (at least ${f.min} round trips a week) ends in ${COMMITMENT_WARN_DAYS} days, on ${dayLabel(f.untilDay)}.`);
    else if (f.untilDay === day) texts.push(`The takeover commitment on ${name} has ended. You can set its frequency freely again.`);
  }
  if (!texts.length) return state;
  const events = texts.map((text) => ({ kind: "notice", day, text }) as SimEvent);
  return { ...state, pendingEvents: [...state.pendingEvents, ...events].slice(-state.params.eventQueueLimit) };
}

/** Lapse unanswered offers; on its monthly review day a qualifying rival may bid. After the rivals step. */
export function reviewDeals(input: SimState): SimState {
  const state = commitmentNotices(input);
  const deal = activeDeal(state);
  const day = state.world.day;
  if (deal && deal.status === "offered" && day > deal.replyBy) {
    const text = deal.direction === "inbound" ? `${deal.rivalName}'s offer has lapsed.` : `Talks with ${deal.rivalName} have lapsed.`;
    return endDeal(state, { ...deal, status: "lapsed" }, "lapsed", text);
  }
  if (deal || !state.rivals || state.campaign?.reviewDay != null) return state;
  const scripted = dealsOf(state).scriptedBidDay;
  if (scripted !== undefined && day >= scripted) {
    // Until a buyer can price the player (its first full valuation, about 90 days in) the script waits and tries again daily.
    const { scriptedBidDay: _fired, ...rest } = dealsOf(state);
    const bid = forceInboundBid({ ...state, deals: rest });
    if (bid) return bid;
    return state;
  }
  if (day < dealsOf(state).nextInboundDay) return state;
  for (const air of state.rivals.airlines) {
    if (air.status !== "active" || (day + hash32(air.id)) % 28 !== 0) continue;
    const bid = inboundBid(state, air);
    if (bid) return { ...bid, speed: 0 };
  }
  return state;
}

/** Test and demo hook: the first rival (or `rivalId`) able to bid does so now, ignoring the chance roll and the waiting period. */
export function forceInboundBid(state: SimState, rivalId?: Id): SimState | null {
  for (const air of state.rivals?.airlines ?? []) {
    if (rivalId && air.id !== rivalId) continue;
    const bid = inboundBid(state, air, true);
    if (bid) return { ...bid, speed: 0 };
  }
  return null;
}

/** Tick or untick an integration checklist item. */
export function setIntegrationItem(state: SimState, item: string, done: boolean): SimState | null {
  const integ = state.deals?.integration;
  if (!integ) return null;
  const set = new Set(integ.done);
  if (done) set.add(item);
  else set.delete(item);
  return { ...state, deals: { ...state.deals!, integration: { ...integ, done: [...set].sort() } } };
}
