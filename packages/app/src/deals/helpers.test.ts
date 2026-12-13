import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { applyCommand, brandCostsUsd, combinedCashUsd, DEAL_PARAMS, forceInboundBid, runDays, startingScenario, stepDay, type SimState } from "@arg/sim";
import { dealView, integrationFinished, integrationView, offerBlock, previewRisk } from "./helpers";

describe("deal helpers", () => {
  const s0: SimState = runDays(startingScenario(airports, aircraftTypes, 2015, { rivalField: "world" }), 125);
  const bid = forceInboundBid(s0)!;
  const deal = bid.deals!.active!;
  const rival = bid.rivals!.airlines.find((a) => a.id === deal.rivalId)!;

  it("shows the terms, the combined cash per brand and what the rival brings", () => {
    const v = dealView(bid)!;
    expect(v.rivalName).toBe(rival.name);
    expect(v.premium).toBeCloseTo(deal.terms.priceUsd / deal.targetValueUsd - 1, 9);
    const costs = brandCostsUsd(bid, rival);
    expect(v.brandCost).toEqual(costs);
    expect(v.combinedCash.rival).toBe(combinedCashUsd({ buyerCashUsd: rival.cash, targetCashUsd: bid.world.cash, priceUsd: deal.terms.priceUsd, transitionUsd: costs.rival }));
    expect(v.inherit.aircraftCount).toBe(rival.fleet.length);
    expect(v.inherit.aircraft.reduce((n, a) => n + a.count, 0)).toBe(rival.fleet.length);
    expect(v.inherit.routes).toBe(rival.routes.length);
    // The opening offer funds the rival's brand, so that one can be accepted as is.
    expect(v.brandRefusal.rival).toBeNull();
    expect(dealView(s0)).toBeNull();
  });

  it("the risk preview: the terms on the table are safe; a much higher price risks the offer", () => {
    expect(previewRisk(deal, deal.terms)).toBe("safe");
    expect(previewRisk(deal, { ...deal.terms, priceUsd: deal.terms.priceUsd * 1.3 })).toBe("may_lose");
  });

  it("Make an offer is blocked while a deal is open", () => {
    const other = bid.rivals!.airlines.find((a) => a.id !== deal.rivalId && a.status === "active" && a.routes.length > 0)!;
    expect(offerBlock(bid, other.id)).toContain(deal.rivalName);
  });

  it("after closing, the checklist lists the inherited leases and finishes when every item is ticked", () => {
    let s = applyCommand(bid, { kind: "acceptDeal", brand: "rival" }).state;
    for (let i = 0; i <= DEAL_PARAMS.closingDays; i++) s = stepDay(s);
    const v = integrationView(s)!;
    expect(v.rivalName).toBe(rival.name);
    expect(v.leases.reduce((n, l) => n + l.count, 0)).toBe(rival.fleet.length);
    expect(integrationFinished(v)).toBe(false);
    for (const item of ["duplicates", "commitments", "leases", "cash"]) s = applyCommand(s, { kind: "setIntegrationItem", item, done: true }).state;
    expect(integrationFinished(integrationView(s)!)).toBe(true);
  });
});
