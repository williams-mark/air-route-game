// What the deal review and the integration checklist show. Pure: reads SimState, never changes it.
// In a deal the rival opens its books (due diligence), so the review shows its true cash and fleet; the Competitors list stays fogged.
import type { Id } from "@arg/contracts";
import {
  acceptRefusal, brandCostsUsd, combinedCashUsd, counterRisk, monthlyOwnershipUsd, playerDealValueUsd, playerReserveUsd, proposeRefusal, routeFloor, scheduledBalances,
  type CounterRisk, type Deal, type DealBrand, type DealTerms, type SimState,
  DISPOSAL_PARAMS, obsolescenceMultiplier,
} from "@arg/sim";

const pairKey = (a: Id, b: Id) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export interface DealView {
  deal: Deal;
  /** The two names: the player's airline and the rival. */
  playerName: string;
  rivalName: string;
  /** Equity value of the airline being sold (player: monthly estimate; rival: the price basis), and the premium of the terms over it. */
  targetValueUsd: number;
  premium: number;
  /** Player's value now (latest monthly estimate), for the inbound comparison. */
  playerValueUsd: number | null;
  reserveUsd: number;
  /** The buyer's and the target's cash today (the rival's books are open in a deal). */
  buyerCashUsd: number;
  targetCashUsd: number;
  /** Cash of the combined airline at closing, per brand choice, and the brand costs behind it. */
  combinedCash: Record<DealBrand, number>;
  brandCost: Record<DealBrand, number>;
  /** Why each brand cannot be chosen now, or null. */
  brandRefusal: Record<DealBrand, string | null>;
  /** The rival's network as it would arrive. */
  inherit: {
    routes: number;
    sharedRoutes: { origin: Id; destination: Id }[];
    aircraft: { typeId: Id; name: string; count: number }[];
    aircraftCount: number;
    onOrder: number;
    /** Inherited orders arrive as leases: their monthly lease once all are delivered, and the first delivery day. */
    orderLeaseMonthlyUsd: number;
    firstDeliveryDay: number | null;
    /** Early-return fee for one aircraft of each inherited type, largest first. */
    returnFees: { name: string; feeUsd: number }[];
    leaseMonthlyUsd: number;
    hub: Id | null;
    outstations: Id[];
  };
}

export function dealView(sim: SimState): DealView | null {
  const deal = sim.deals?.active;
  if (!deal) return null;
  const rival = sim.rivals?.airlines.find((a) => a.id === deal.rivalId);
  if (!rival) return null;
  const types = new Map(sim.aircraftTypes.map((t) => [t.id, t] as const));
  const brandCost = brandCostsUsd(sim, rival);
  const [buyer, target] = deal.direction === "inbound" ? [rival.cash, sim.world.cash] : [sim.world.cash, rival.cash];
  const combined = (b: DealBrand) => combinedCashUsd({ buyerCashUsd: buyer, targetCashUsd: target, priceUsd: deal.terms.priceUsd, transitionUsd: brandCost[b] });
  const byType = new Map<Id, number>();
  for (const f of rival.fleet) byType.set(f.typeId, (byType.get(f.typeId) ?? 0) + 1);
  const mine = new Set(sim.world.routes.map((r) => pairKey(r.origin, r.destination)));
  const offered = deal.status === "offered";
  return {
    deal,
    playerName: sim.airlineName,
    rivalName: rival.name,
    targetValueUsd: deal.targetValueUsd,
    premium: deal.targetValueUsd > 0 ? deal.terms.priceUsd / deal.targetValueUsd - 1 : 0,
    playerValueUsd: playerDealValueUsd(sim),
    reserveUsd: playerReserveUsd(sim),
    buyerCashUsd: buyer,
    targetCashUsd: target,
    combinedCash: { player: combined("player"), rival: combined("rival") },
    brandCost,
    brandRefusal: { player: offered ? acceptRefusal(sim, "player") : null, rival: offered ? acceptRefusal(sim, "rival") : null },
    inherit: {
      routes: rival.routes.length,
      sharedRoutes: rival.routes.filter((r) => mine.has(pairKey(r.origin, r.destination))).map((r) => ({ origin: r.origin, destination: r.destination })),
      aircraft: [...byType].map(([typeId, count]) => ({ typeId, name: types.get(typeId)?.name ?? typeId, count })).sort((a, b) => b.count - a.count || a.typeId.localeCompare(b.typeId)),
      aircraftCount: rival.fleet.length,
      onOrder: (rival.orders ?? []).reduce((n, o) => n + o.count, 0),
      orderLeaseMonthlyUsd: (rival.orders ?? []).reduce((s, o) => s + (types.has(o.typeId) ? o.count * monthlyOwnershipUsd(types.get(o.typeId)!) * obsolescenceMultiplier(types.get(o.typeId)!, o.deliveryDay) : 0), 0),
      firstDeliveryDay: (rival.orders ?? []).length ? Math.min(...rival.orders!.map((o) => o.deliveryDay)) : null,
      returnFees: [...byType.keys()].flatMap((id) => {
        const t = types.get(id);
        return t ? [{ name: t.name, feeUsd: DISPOSAL_PARAMS.leaseTerminationMonths * monthlyOwnershipUsd(t) * obsolescenceMultiplier(t, sim.world.day) }] : [];
      }).sort((a, b) => b.feeUsd - a.feeUsd),
      leaseMonthlyUsd: rival.fleet.reduce((s, f) => s + (types.has(f.typeId) ? monthlyOwnershipUsd(types.get(f.typeId)!) : 0), 0),
      hub: rival.bases[0] ?? null,
      outstations: [...(rival.outstations ?? [])],
    },
  };
}

/** Plain words for the counter preview, by who is asking: the player as seller (inbound) or as buyer (outbound). */
export const RISK_TEXT: Record<"inbound" | "outbound", Record<CounterRisk, string>> = {
  inbound: {
    safe: "Safe: you ask no more than the terms on the table.",
    may_revise: "They may come back lower or fund less, but their offer stands.",
    may_lose: "Risky: an ask this far above their offer may end the talks.",
  },
  outbound: {
    safe: "Safe: you offer at least their asking price.",
    may_revise: "They may repeat their ask, but the talks stay open.",
    may_lose: "Risky: an offer this far below their ask may end the talks.",
  },
};

/** One step of the cash-at-closing waterfall. */
export interface CashStep { label: string; usd: number; from: number; to: number; tone: "pos" | "neg" | "total" }

/**
 * Cash at closing as a waterfall, the same sum as the merge: your cash, plus theirs, less the price (which leaves the game: it goes to
 * the selling airline's shareholders), less the chosen name's rebrand cost. The last step is the total.
 */
export function closingSteps(v: DealView, brand: DealBrand): CashStep[] {
  const inbound = v.deal.direction === "inbound";
  const sim = v;
  const [mine, theirs] = inbound ? [sim.targetCashUsd, sim.buyerCashUsd] : [sim.buyerCashUsd, sim.targetCashUsd];
  const raw: { label: string; usd: number }[] = [
    { label: "Your cash", usd: mine },
    { label: `${v.rivalName} cash`, usd: theirs },
    { label: inbound ? "Price, to your shareholders" : `Price, to ${v.rivalName}'s shareholders`, usd: -v.deal.terms.priceUsd },
    { label: `Rebrand as ${brand === "player" ? v.playerName : v.rivalName}`, usd: -v.brandCost[brand] },
  ];
  let run = 0;
  const steps: CashStep[] = raw.map((r) => { const from = run; run += r.usd; return { ...r, from, to: run, tone: r.usd >= 0 ? "pos" : "neg" }; });
  steps.push({ label: "Cash at closing", usd: run, from: 0, to: run, tone: "total" });
  return steps;
}

export function previewRisk(deal: Deal, ask: DealTerms): CounterRisk {
  return counterRisk(deal.terms, ask, deal.direction);
}

/**
 * What the player can know before a first bid, from the outside estimate only (never the board's hidden floor). Boards sell at 15-30%
 * over value and end the talks below about 80% of it; the estimate is a band, so the bands here are wider than the rules.
 */
export function offerRisk(priceUsd: number, estimateUsd: number): CounterRisk | null {
  if (!(priceUsd > 0) || !(estimateUsd > 0)) return null;
  const r = priceUsd / estimateUsd;
  return r >= 1.3 ? "safe" : r >= 0.9 ? "may_revise" : "may_lose";
}
export const OFFER_RISK_TEXT: Record<CounterRisk, string> = {
  safe: "Likely to sell: boards usually take 15–30% over value.",
  may_revise: "It will probably name a higher price; you get one counter.",
  may_lose: "Risky: a bid this far below its value may end the talks for a year.",
};

/** Why "Make an offer" is unavailable for this rival now, or null. */
export function offerBlock(sim: SimState, rivalId: Id, priceUsd?: number): string | null {
  return proposeRefusal(sim, rivalId, priceUsd);
}

export interface IntegrationView {
  rivalName: string;
  day: number;
  duplicates: { routeId: Id; origin: Id; destination: Id; playerFrequency: number; rivalFrequency: number; frequency: number; floor: number | null }[];
  commitments: { routeId: Id; origin: Id; destination: Id; min: number; untilDay: number; frequency: number; met: boolean; weeklyProfitUsd: number | null }[];
  /** Inherited routes cut at closing to fit the inherited aircraft's hours. */
  trimmed: { routeId: Id; origin: Id; destination: Id; from: number; to: number; now: number }[];
  /** Cash at closing as previewed at signing, and as it came out; null in saves from before both were kept. */
  cashMoved: { previewUsd: number; closingUsd: number; yoursUsd: number; theirsUsd: number; nameUsd: number } | null;
  leases: { typeId: Id; count: number; monthlyUsd: number; ids: Id[] }[];
  leaseMonthlyUsd: number;
  cashUsd: number;
  reserveUsd: number;
  done: Set<string>;
}

export const INTEGRATION_ITEMS = ["duplicates", "commitments", "leases", "cash"] as const;

export function integrationView(sim: SimState): IntegrationView | null {
  const integ = sim.deals?.integration;
  if (!integ) return null;
  const routes = new Map(sim.world.routes.map((r) => [r.id, r] as const));
  const types = new Map(sim.aircraftTypes.map((t) => [t.id, t] as const));
  const inherited = new Set(integ.inheritedAircraft);
  const leases = new Map<Id, { typeId: Id; count: number; monthlyUsd: number; ids: Id[] }>();
  for (const ac of sim.world.fleet) {
    if (!inherited.has(ac.id) || ac.status === "delivery") continue;
    const t = types.get(ac.typeId);
    const row = leases.get(ac.typeId) ?? { typeId: ac.typeId, count: 0, monthlyUsd: 0, ids: [] };
    row.count++;
    row.monthlyUsd += t ? monthlyOwnershipUsd(t) : 0;
    row.ids.push(ac.id);
    leases.set(ac.typeId, row);
  }
  const leaseRows = [...leases.values()].sort((a, b) => b.monthlyUsd - a.monthlyUsd);
  return {
    rivalName: integ.rivalName,
    day: integ.day,
    duplicates: integ.duplicates.flatMap((d) => {
      const r = routes.get(d.routeId);
      return r ? [{ ...d, origin: r.origin, destination: r.destination, frequency: r.weeklyFrequency, floor: routeFloor(sim, r.id)?.min ?? null }] : [];
    }),
    commitments: Object.entries(integ.floors).flatMap(([id, f]) => {
      const r = routes.get(id);
      return r ? [{ routeId: id, origin: r.origin, destination: r.destination, min: f.min, untilDay: f.untilDay, frequency: r.weeklyFrequency, met: r.weeklyFrequency >= f.min, weeklyProfitUsd: sim.routeReports[id]?.evaluation.profit ?? null }] : [];
    }),
    trimmed: (integ.trimmed ?? []).flatMap((t) => {
      const r = routes.get(t.routeId);
      return r ? [{ routeId: t.routeId, origin: r.origin, destination: r.destination, from: t.from, to: t.to, now: r.weeklyFrequency }] : [];
    }),
    cashMoved: integ.signing && integ.closing ? (() => {
      // "Yours" and "theirs" from the player's side: inbound, the player is the target.
      const out = sim.deals!.log.find((l) => l.id === integ.dealId)?.direction !== "inbound";
      const [a, b] = [integ.signing!, integ.closing!];
      const buyer = b.buyerCashUsd - a.buyerCashUsd, target = b.targetCashUsd - a.targetCashUsd;
      return { previewUsd: a.cashUsd, closingUsd: b.cashUsd, yoursUsd: out ? buyer : target, theirsUsd: out ? target : buyer, nameUsd: a.transitionUsd - b.transitionUsd };
    })() : null,
    leases: leaseRows,
    leaseMonthlyUsd: leaseRows.reduce((s, r) => s + r.monthlyUsd, 0),
    cashUsd: sim.world.cash,
    reserveUsd: playerReserveUsd(sim),
    done: new Set(integ.done),
  };
}

/** The checklist is finished when every item is ticked. */
export const integrationFinished = (v: IntegrationView) => INTEGRATION_ITEMS.every((i) => v.done.has(i));

/** The checklist's cash outlook from a forward run (#47, #50): cash in 30 days, the low point, and 13 week-end points against the reserve. */
export interface CashOutlook {
  cash30Usd: number; day30: number;
  lowUsd: number; lowDay: number;
  weekly: { day: number; cashUsd: number; below: boolean }[];
  weeksBelow: number;
}

export function cashOutlook(path: readonly { day: number; cashUsd: number }[], reserveUsd: number): CashOutlook | null {
  if (path.length < 30) return null;
  const first30 = path.slice(0, 30);
  const low = first30.reduce((m, p) => (p.cashUsd < m.cashUsd ? p : m), first30[0]!);
  const weekly = path.filter((_, i) => i % 7 === 6).slice(0, 13).map((p) => ({ day: p.day, cashUsd: p.cashUsd, below: p.cashUsd < reserveUsd }));
  return { cash30Usd: path[29]!.cashUsd, day30: path[29]!.day, lowUsd: low.cashUsd, lowDay: low.day, weekly, weeksBelow: weekly.filter((w) => w.below).length };
}

/** Known payments in the next 30 days: purchase balances on deliveries, and a month of the inherited leases (#47). */
export function payments30(sim: SimState, leaseMonthlyUsd: number): { balancesUsd: number; deliveries: number; leaseUsd: number } {
  const due = scheduledBalances(sim).filter((b) => b.day <= sim.world.day + 30);
  return { balancesUsd: due.reduce((n, b) => n + b.amountUsd, 0), deliveries: due.length, leaseUsd: leaseMonthlyUsd };
}

/** The review 30 days after closing (#51): what the inherited network flew, the commitments, profit since closing, and cash. */
export interface IntegrationReview {
  dueDay: number;
  inherited: { routes: number; planned: number; flown: number };
  commitments: { met: number; total: number };
  profitUsd: number;
  cashUsd: number;
  reserveUsd: number;
  nameUsd: number | null;
  read: boolean;
}

export const REVIEW_DAYS = 30;

export function integrationReview(sim: SimState): IntegrationReview | null {
  const integ = sim.deals?.integration;
  if (!integ || sim.world.day < integ.day + REVIEW_DAYS) return null;
  const acquired = sim.deals?.acquiredRoutes ?? {};
  const inherited = sim.world.routes.filter((r) => acquired[r.id] === integ.day);
  const floors = Object.entries(integ.floors).flatMap(([id, f]) => { const r = sim.world.routes.find((x) => x.id === id); return r ? [r.weeklyFrequency >= f.min] : []; });
  const end = integ.day + REVIEW_DAYS;
  return {
    dueDay: end,
    inherited: {
      routes: inherited.length,
      planned: inherited.reduce((n, r) => n + r.weeklyFrequency, 0),
      flown: inherited.reduce((n, r) => n + (sim.routeReports[r.id]?.scheduling?.scheduledFrequency ?? 0), 0),
    },
    commitments: { met: floors.filter(Boolean).length, total: floors.length },
    profitUsd: sim.snapshots.filter((s) => s.day > integ.day && s.day <= end).reduce((n, s) => n + s.profit, 0),
    cashUsd: sim.world.cash,
    reserveUsd: playerReserveUsd(sim),
    nameUsd: integ.closing?.transitionUsd ?? null,
    read: integ.done.includes("review"),
  };
}

/** Week-end cash against the reserve, as SVG points for the reserve chart: x, y and tone per week, and the reserve line's y. */
export function reserveChart(weekly: readonly { cashUsd: number; below: boolean }[], reserveUsd: number, width: number, height: number) {
  const vals = [...weekly.map((w) => w.cashUsd), reserveUsd];
  const min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  const y = (v: number) => height - 3 - ((v - min) / span) * (height - 6);
  const step = weekly.length > 1 ? (width - 6) / (weekly.length - 1) : 0;
  return {
    points: weekly.map((w, i) => ({ x: 3 + i * step, y: y(w.cashUsd), tone: w.below ? "neg" as const : "pos" as const })),
    reserveY: y(reserveUsd),
  };
}
