// What the deal review and the integration checklist show. Pure: reads SimState, never changes it.
// In a deal the rival opens its books (due diligence), so the review shows its true cash and fleet; the Competitors list stays fogged.
import type { Id } from "@arg/contracts";
import {
  acceptRefusal, brandCostsUsd, combinedCashUsd, counterRisk, monthlyOwnershipUsd, playerDealValueUsd, playerReserveUsd, proposeRefusal, routeFloor,
  type CounterRisk, type Deal, type DealBrand, type DealTerms, type SimState,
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
    combinedCash: { player: combined("player"), rival: combined("rival") },
    brandCost,
    brandRefusal: { player: offered ? acceptRefusal(sim, "player") : null, rival: offered ? acceptRefusal(sim, "rival") : null },
    inherit: {
      routes: rival.routes.length,
      sharedRoutes: rival.routes.filter((r) => mine.has(pairKey(r.origin, r.destination))).map((r) => ({ origin: r.origin, destination: r.destination })),
      aircraft: [...byType].map(([typeId, count]) => ({ typeId, name: types.get(typeId)?.name ?? typeId, count })).sort((a, b) => b.count - a.count || a.typeId.localeCompare(b.typeId)),
      aircraftCount: rival.fleet.length,
      onOrder: (rival.orders ?? []).reduce((n, o) => n + o.count, 0),
      leaseMonthlyUsd: rival.fleet.reduce((s, f) => s + (types.has(f.typeId) ? monthlyOwnershipUsd(types.get(f.typeId)!) : 0), 0),
      hub: rival.bases[0] ?? null,
      outstations: [...(rival.outstations ?? [])],
    },
  };
}

/** Plain words for the counter preview. */
export const RISK_TEXT: Record<CounterRisk, string> = {
  safe: "Safe: no more than the terms on the table.",
  may_revise: "They may come back with less, but the offer stands.",
  may_lose: "Risky: an ask this far above the offer may end the talks.",
};

export function previewRisk(deal: Deal, ask: DealTerms): CounterRisk {
  return counterRisk(deal.terms, ask, deal.direction);
}

/** Why "Make an offer" is unavailable for this rival now, or null. */
export function offerBlock(sim: SimState, rivalId: Id, priceUsd?: number): string | null {
  return proposeRefusal(sim, rivalId, priceUsd);
}

export interface IntegrationView {
  rivalName: string;
  day: number;
  duplicates: { routeId: Id; origin: Id; destination: Id; playerFrequency: number; rivalFrequency: number; frequency: number; floor: number | null }[];
  commitments: { routeId: Id; origin: Id; destination: Id; min: number; untilDay: number; frequency: number; met: boolean }[];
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
      return r ? [{ routeId: id, origin: r.origin, destination: r.destination, min: f.min, untilDay: f.untilDay, frequency: r.weeklyFrequency, met: r.weeklyFrequency >= f.min }] : [];
    }),
    leases: leaseRows,
    leaseMonthlyUsd: leaseRows.reduce((s, r) => s + r.monthlyUsd, 0),
    cashUsd: sim.world.cash,
    reserveUsd: playerReserveUsd(sim),
    done: new Set(integ.done),
  };
}

/** The checklist is finished when every item is ticked. */
export const integrationFinished = (v: IntegrationView) => INTEGRATION_ITEMS.every((i) => v.done.has(i));
